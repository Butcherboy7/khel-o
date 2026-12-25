"""Café details form: a private link an intern sends a café owner on WhatsApp.

The owner fills what they have (nothing is mandatory), adds photos from their phone, and submits.
Answers are kept in record.research["ownerForm"] while they type; on submit they are merged into the
café's DRAFT (never the live page). The intern then checks it and sends it to the founder, who publishes
it as before, so the founder keeps full control.

No migration: the link is an HMAC of the café id plus a per-café nonce kept in research["ownerForm"].
"""
from __future__ import annotations

import copy
import hashlib
import hmac
import secrets
import re
import uuid
from datetime import datetime, timedelta
from typing import Any, Optional

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.exceptions import AuthException, ConflictException, NotFoundException, ValidationException
from app.models.acquisition import AcquisitionRecord, AcquisitionTask
from app.models.cafe import Cafe
from app.models.user import User
from app.services import acquisition_service as svc

# What the owner can say they have. Consoles become setups; the rest become activities.
SETUP_KINDS = {"pc": "pc", "ps5": "ps5", "ps4": "ps4", "xbox": "xbox_series_x", "switch": "nintendo", "other_console": "other_console"}
ACTIVITY_KINDS = {"vr": "vr.station", "racing": "racing-simulator.static", "snooker": "snooker", "pool": "pool",
                  "foosball": "foosball", "air_hockey": "air-hockey", "table_tennis": "table-tennis", "carrom": "carrom", "bowling": "bowling", "custom": "custom"}
LABEL = {"pc": "Gaming PCs", "ps5": "PlayStation 5", "ps4": "PlayStation 4", "xbox": "Xbox", "switch": "Nintendo Switch",
         "other_console": "Other console", "vr": "VR", "racing": "Racing simulator", "snooker": "Snooker", "pool": "Pool",
         "foosball": "Foosball", "air_hockey": "Air hockey", "table_tennis": "Table tennis", "carrom": "Carrom", "bowling": "Bowling", "custom": "Something else"}
# Booked as a whole table or lane: how many people fit is a listing detail, never a price multiplier.
SEATS_KEY = {"snooker": "players_max", "pool": "players_max", "bowling": "players_per_lane"}
BACK = {v: k for k, v in SETUP_KINDS.items()} | {"ps5_slim": "ps5", "ps5_pro": "ps5", "ps4_pro": "ps4", "xbox_series_s": "xbox", "xbox_one": "xbox"}
# The exact console, as the owner picks it: listing kind, platform model, words, and what the listing has no box for.
MODELS: dict[str, dict[str, tuple[str, str, str, Optional[str]]]] = {
    "ps5": {"ps5_disc": ("ps5", "PS5", "PS5", "with disc drive"), "ps5_digital": ("ps5", "PS5", "PS5 Digital", "Digital, no disc drive"),
            "ps5_slim": ("ps5_slim", "PS5 Slim", "PS5 Slim", "with disc drive"), "ps5_slim_digital": ("ps5_slim", "PS5 Slim", "PS5 Slim Digital", "Digital, no disc drive"),
            "ps5_pro": ("ps5_pro", "PS5 Pro", "PS5 Pro", None)},
    "ps4": {"ps4": ("ps4", "PS4", "PS4", None), "ps4_slim": ("ps4", "PS4 Slim", "PS4 Slim", None), "ps4_pro": ("ps4_pro", "PS4 Pro", "PS4 Pro", None)},
    "xbox": {"series_x": ("xbox_series_x", "Series X", "Xbox Series X", None), "series_s": ("xbox_series_s", "Series S", "Xbox Series S", None),
             "one_x": ("xbox_one", "One X", "Xbox One X", None), "one_s": ("xbox_one", "One S", "Xbox One S", None)},
    "switch": {"switch": ("nintendo", "Switch", "Nintendo Switch", None), "switch_oled": ("nintendo", "Switch OLED", "Nintendo Switch OLED", None),
               "switch_lite": ("nintendo", "Switch Lite", "Nintendo Switch Lite", None), "switch_2": ("nintendo", "Switch 2", "Nintendo Switch 2", None)},
}
# Before there was a model question, the model was typed as the "type".
OLD_MODEL_NAMES = {"series x": "series_x", "series s": "series_s", "switch oled": "switch_oled", "switch 2": "switch_2", "ps5 slim": "ps5_slim", "ps5 pro": "ps5_pro", "ps4 pro": "ps4_pro"}


GTA6 = "GTA 6"


def runs_gta6(i: dict) -> bool:
    """PS5 (any) and Xbox Series; an Xbox One can't."""
    return i.get("kind") in ("ps5", "xbox") and i.get("model") not in ("one_x", "one_s")


def priced_games(a: dict) -> list[str]:
    """The games this café charges a different price for: GTA 6 when they said so, then the ones they added."""
    gta = [GTA6] if a.get("gta6Price") == "different" and GTA6 in (a.get("games") or []) else []
    return gta + [g for g in a.get("gamePriceNames") or [] if g != GTA6]


def _game_prices_of(i: dict, a: dict) -> dict[str, dict]:
    """{game: {"price", "price30", "packages"}} the owner typed for this setup, only for games they still charge differently for."""
    gp = i.get("gamePrices") or {}
    return {g: gp[g] for g in priced_games(a) if (gp.get(g) or {}).get("price") and (g != GTA6 or runs_gta6(i))}


def _game_price_text(i: dict, a: dict) -> str:
    out = []
    for g, p in _game_prices_of(i, a).items():
        bits = [f"\u20b9{p['price']:g}/hr"] + ([f"30 min \u20b9{p['price30']:g}"] if p.get("price30") else [])
        bits += [f"{x['hours']:g} hr \u20b9{x['price']:g}" for x in p.get("packages") or [] if x.get("price")]
        out.append(f"{g}: {', '.join(bits)}")
    return " · ".join(out)


def _model(i: dict) -> Optional[tuple]:
    return (MODELS.get(i["kind"]) or {}).get(i.get("model") or "")


def _model_from(k: str, row: dict) -> Optional[str]:
    """The model we already know from the listing. A plain PS5 / Series X is only our default, so the owner is still asked."""
    was, kind = (row.get("specs") or {}).get("consoleModel"), row.get("kind")
    for key, (kd, plat, _w, _n) in (MODELS.get(k) or {}).items():
        if was == key or (not was and kd == kind and kind in ("ps5_slim", "ps5_pro", "ps4_pro", "xbox_series_s")):
            return key
    return None


# Pool table types the owner can pick (name on the form -> taxonomy key on the listing).
POOL_TYPES = {"american pool": "pool.american", "english pool": "pool.english", "french (carom)": "carom", "billiards": "billiards"}
POOL_NAMES = {"pool.american": "American pool", "pool.english": "English pool", "carom": "French (carom)", "billiards": "Billiards"}
AMENITIES = ("Air Conditioning", "High-Speed Wi-Fi", "Snacks & Beverages", "Parking", "Restrooms", "Private Booths", "Ergonomic Chairs", "Tournament Area")
OLD_AMENITY = {"High-speed Wi-Fi": "High-Speed Wi-Fi", "Air Conditioned": "Air Conditioning", "Snacks & Drinks": "Snacks & Beverages"}     # the old sign-up page's words
PROFILE_KEYS = ("mapsUrl", "address", "area", "pincode", "description", "amenities")


def _act_kind(tk: Optional[str]) -> Optional[str]:
    """Which form kind a listing activity belongs to (pool.american, carom and billiards are all 'pool' types)."""
    tk = tk or ""
    if tk == "custom":
        return "custom"
    if tk in ("carom", "billiards") or tk.startswith("pool"):
        return "pool"
    return next((k for k, v in ACTIVITY_KINDS.items() if tk == v or tk.split(".")[0] == v.split(".")[0]), None)


# What a racing rig can be plugged into.
RUNS_ON = ("ps5", "ps4", "xbox", "pc")
PHOTO_CATS = ("exterior", "interior", "pc", "playstation", "xbox", "vr", "racing", "other_activity", "food", "price_menu", "other")


# ------------------------------------------------------------------ link
def _sign(cafe_id: uuid.UUID, nonce: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), f"owner-form:{cafe_id.hex}:{nonce}".encode(), hashlib.sha256).hexdigest()[:20]


def make_token(cafe_id: uuid.UUID, nonce: str) -> str:
    return f"{cafe_id.hex}{nonce}{_sign(cafe_id, nonce)}"


def _parse(token: str) -> Optional[tuple[uuid.UUID, str]]:
    t = (token or "").strip().lower()
    if len(t) != 32 + 8 + 20:
        return None
    try:
        cid = uuid.UUID(t[:32])
    except ValueError:
        return None
    nonce, sig = t[32:40], t[40:]
    return (cid, nonce) if hmac.compare_digest(sig, _sign(cid, nonce)) else None


def _state(rec: AcquisitionRecord) -> dict:
    return dict((rec.research or {}).get("ownerForm") or {})


def _put_state(rec: AcquisitionRecord, st: dict) -> None:
    rec.research = {**(rec.research or {}), "ownerForm": st}   # reassign so the JSON column is saved


def _is_live(cafe: Cafe) -> bool:
    """Taking bookings now. "Published" alone only means the details are on the page; going live is a separate step."""
    return not cafe.is_lead_listing and (cafe.bookable_stations or 0) > 0


async def ask_maps_website(db: AsyncSession, cafe: Cafe) -> bool:
    """The café just went live: ask the owner to put their KHEL-O page on Google Maps, and give the intern a follow-up. Once per café."""
    rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe.id))).scalar_one_or_none()
    if rec is None or rec.is_practice or not _is_live(cafe):
        return False
    await svc.lock_record(db, rec)
    st = _state(rec)
    if st.get("mapsAskedAt") or not st.get("nonce"):
        return False
    st["mapsAskedAt"] = svc.utcnow().isoformat()
    _put_state(rec, st)
    if rec.assigned_to:
        svc.add_task(db, cafe.id, rec.assigned_to, "other", svc.utcnow() + timedelta(days=1), f"{MAPS_TASK}: {public_page(cafe)}", None)
    link = owner_link(cafe, rec)
    await db.commit()
    if rec.claimant_user_id and link:
        from app.services.onboarding_notify import tell_owner
        await tell_owner(db, rec.claimant_user_id, f"{cafe.name} is live on KHEL-O", "Players can book you now. Last step: put your booking link on Google Maps. Tap to copy it.",
                   link, f"own-maps-{rec.id}")
    return True


def public_page(cafe: Cafe) -> str:
    """The café's own page, tagged so visits from its Google Maps listing can be counted."""
    base = (getattr(settings, "FRONTEND_URL", None) or "https://khel-o.com").rstrip("/")
    return f"{base}/cafe/{cafe.slug or cafe.id}?utm_source=google_maps"


def link_url(token: str) -> str:
    base = (getattr(settings, "FRONTEND_URL", None) or "https://khel-o.com").rstrip("/")
    return f"{base}/details/{token}"


async def create_link(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User) -> dict:
    """Same link every time for a café (so a resend never breaks the first one)."""
    if not cafe.is_lead_listing and rec.review_state != "published":     # they could fill it in, but nobody could publish it
        raise ValidationException(message="This owner applied on the old sign-up page. Open Cafés joining and tap Send the new form.", error_code="OLD_APPLICATION")
    await svc.lock_record(db, rec)
    st = _state(rec)
    if not st.get("nonce"):
        st["nonce"] = secrets.token_hex(4)
    st["sentAt"] = svc.utcnow().isoformat()
    st["sentBy"] = user.full_name
    _put_state(rec, st)
    await db.commit()
    token = make_token(cafe.id, st["nonce"])
    name, _ = svc.display(cafe, rec)
    first = (user.full_name or "").split(" ")[0] or "KHEL-O"
    msg = (f"Hi! This is {first} from KHEL-O. Please fill {name}'s details here (takes 3-4 minutes). You only sign in with Google at the very end, to send it: {link_url(token)}\n\n"
           f"Just tap what you have, add prices and a few photos. Skip anything you don't know. We'll check everything before it goes live.")
    if (rec.research or {}).get("legacyApplication") and not st.get("submittedAt"):
        msg = (f"Hi! This is {first} from KHEL-O. Thank you for applying with {name}. We have a new, shorter form, and what you told us before is already in it. "
               f"Please check it, add what is missing and send it: {link_url(token)}\n\n"
               f"It takes 3-4 minutes. Sign in with the same Google account you applied with.")
    fixes = fix_list(rec)
    if fixes:       # the founder asked for changes: the WhatsApp text lists them
        from app.services.owner_gaps import left_to_fix
        a, left = st.get("answers") or {}, await left_to_fix(db, cafe, rec)
        wrong = f" (the form says {_hm12(a['openingTime'])} to {_hm12(a['closingTime'])}, please check)" if same_hours(a) else ""
        lines = "\n".join(f"{n}. {f['message']}{wrong if f['message'] == ASK + 'Opening hours' else ''}" for n, f in enumerate(left, 1))
        who = f" {st['ownerName']}" if st.get("ownerName") else ""
        msg = (f"Hi{who}! This is {first} from KHEL-O. We checked {name}'s details, a few small things to fix:\n{lines}\n\n"
               f"Open the same link, the steps to fix are marked in red: {link_url(token)}")
        if not left:        # they typed it all in but never sent it
            msg = (f"Hi{who}! This is {first} from KHEL-O. You have filled everything for {name}, thank you! Only one tap is left: "
                   f"open the link, go to the end and press Send: {link_url(token)}")
    elif st.get("savedAt") and not st.get("submittedAt") and (st.get("answers") or {}).get("items"):       # started, then stopped
        todo = missing(st["answers"])
        lines = "\n".join(f"{n}. {m}" for n, m in enumerate(todo[:8], 1))
        msg = (f"Hi! This is {first} from KHEL-O. Thank you for starting {name}'s details, your answers are saved."
               + (f" Still to fill:\n{lines}\n\nSkip anything you don't know. " if todo else " ") + f"Open the same link and press Send at the end: {link_url(token)}")
    elif owner_sent_it(rec):
        msg = (f"Hi! This is {first} from KHEL-O. Thank you, we have {name}'s details and we're checking them. "
               f"To change anything, open the same link: {link_url(token)}")
    return {"url": link_url(token), "message": msg, "state": public_state(st), "fixCount": len(fixes)}


OPEN_GAP = timedelta(minutes=30)             # a refresh is not a second visit


def asked_at(rec: AcquisitionRecord) -> Optional[str]:
    """When the founder last asked for something the owner still has to do."""
    return max((f.get("at") or "" for f in fix_list(rec)), default="") or None


def _saw_request(st: dict, rec: AcquisitionRecord) -> bool:
    """Note the first time the owner sees the current request. True if that was now."""
    asked = asked_at(rec)
    if not asked or ((st.get("askSeen") or {}).get("for") == asked and st["askSeen"].get("at")):
        return False
    st["askSeen"] = {"for": asked, "at": svc.utcnow().isoformat()}
    return True


def link_opens(rec: AcquisitionRecord) -> dict:
    """Did the owner open their link, and did they see the current request? `askKnown` is False for a request made before we kept count."""
    st, asked = _state(rec), asked_at(rec)
    seen = st.get("askSeen") or {}
    mine = bool(asked) and seen.get("for") == asked
    return {"sentAt": st.get("sentAt"), "firstAt": st.get("openedAt"), "lastAt": st.get("lastOpenedAt") or st.get("openedAt"),
            "count": st.get("opens") or (1 if st.get("openedAt") else 0),
            "askedAt": asked, "askSeenAt": seen.get("at") if mine else None, "askKnown": mine}


def public_state(st: dict) -> dict:
    return {k: st.get(k) for k in ("sentAt", "openedAt", "lastOpenedAt", "opens", "savedAt", "submittedAt", "submitCount", "ownerName", "skipped", "fixedAt", "installedAt", "alertsOnAt")}


def closed_reason(cafe: Cafe, rec: AcquisitionRecord) -> Optional[tuple[str, str]]:
    """(code, words) when the form can't be changed any more. An old WhatsApp link must never reopen a café that is running."""
    if rec.handed_over_at:
        return "FORM_CLOSED", "Your café is on KHEL-O now. Change prices, photos and setups from your café dashboard."
    if _is_live(cafe) or (not cafe.is_lead_listing and rec.review_state == "published"):
        return "FORM_CLOSED", "This café is already live on KHEL-O. Message us on WhatsApp to change anything."
    if rec.review_state == "rejected":
        return "FORM_REJECTED", "We couldn't list this café. Message us on WhatsApp and we'll look at it again."
    return None


def _must_be_open(cafe: Cafe, rec: AcquisitionRecord) -> None:
    why = closed_reason(cafe, rec)
    if why:
        raise ConflictException(message=why[1], error_code=why[0])


async def _load(db: AsyncSession, token: str, lock: bool = False) -> tuple[Cafe, AcquisitionRecord, dict]:
    """`lock` for anything that writes: the answers and the founder's request share one JSON column."""
    p = _parse(token)
    bad = NotFoundException(message="This link doesn't work any more. Ask KHEL-O on WhatsApp for a new one.", error_code="FORM_LINK_INVALID")
    if not p:
        raise bad
    cafe = await db.get(Cafe, p[0])
    q = select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == p[0])
    rec = (await db.execute(q.with_for_update().execution_options(populate_existing=True) if lock else q)).scalars().first()
    if cafe is None or rec is None:
        raise bad
    st = _state(rec)
    if st.get("nonce") != p[1]:
        raise bad
    return cafe, rec, st


# ------------------------------------------------------------------ what the owner sees first
def _good_phone(v: Optional[str]) -> Optional[str]:
    """Only prefill a number that would pass on submit (never a placeholder or junk)."""
    from app.schemas.acquisition import india_phone
    try:
        return india_phone(v)
    except ValueError:
        return None


def _entry_from(k: str, row: dict) -> dict:
    pr = row.get("price") or {}
    unit = pr.get("unit")
    nm = (row.get("name") or row.get("customName") or POOL_NAMES.get(row.get("taxonomyKey") or "") or "")[:40]
    if nm.strip().lower() in (LABEL[k].lower(), k.replace("_", " "), "ps5", "ps4", "playstation 5", "playstation 4", "gaming pc", "gaming pcs",
                              *(m[2].lower() for m in (MODELS.get(k) or {}).values())):
        nm = ""                       # a default name is not a "type"
    it = {"id": str(row.get("key") or secrets.token_hex(3))[:24], "kind": k, "name": nm or None,
          "qty": int(row.get("quantity") or 0), "price": pr.get("amount"),
          "playerMode": "per_person" if unit in ("per_person_hour", "per_person_session") else "same",
          "packages": [{"hours": round(int(p["minutes"]) / 60, 1), "price": p["amount"]} for p in (row.get("packages") or []) if p.get("minutes")]}
    it["perPerson"] = it["playerMode"] == "per_person"
    if row.get("gamePrices"):
        it["gamePrices"] = {g["name"]: {"price": g["hour"], "price30": g.get("half"),
                                        "packages": [{"hours": int(m) / 60, "price": v} for m, v in (g.get("lengths") or {}).items()]}
                            for g in row["gamePrices"].values()}
    if k == "pc":
        it["gpu"] = (row.get("specs") or {}).get("gpu")
        it["hz"] = row.get("refreshRateHz")
    elif k in SETUP_KINDS:
        it["controllers"] = row.get("controllers")
        it["model"] = _model_from(k, row)
    attrs = row.get("attributes") or {}
    if k in SEATS_KEY:
        it["maxPlayers"] = attrs.get(SEATS_KEY[k])
    if k == "bowling":
        it["gamePrice"] = attrs.get("price_per_person_game")
        it["shoePrice"] = attrs.get("shoe_price")
        inc = attrs.get("shoes_included")
        it["shoes"] = "included" if inc else ("extra" if inc is False else None)
        it["chargeBy"] = "game" if it["gamePrice"] else ("hour" if it["price"] else None)
        if unit in ("per_game", "per_person_session", "per_person_hour", "per_session"):
            # Someone typed the counter price: it is not what a whole lane costs for an hour.
            it.update(gamePrice=it["gamePrice"] or pr.get("amount"), price=None, playerMode="same", perPerson=False, chargeBy="game")
    if row.get("games"):
        it["games"] = list(row["games"])
    return it


def _prefill(cafe: Cafe, rec: AcquisitionRecord, eff: dict) -> dict:
    """Turn what we already know into the form's shape, so the owner only corrects it."""
    items: list[dict] = []
    for s in eff.get("setups") or []:
        items.append(_entry_from(BACK.get(s.get("kind"), "other_console"), s))
    for x in eff.get("activities") or []:
        k = _act_kind(x.get("taxonomyKey"))
        if k:
            items.append(_entry_from(k, x))
    if any(i.get("packages") for i in items):
        specials = ["packages"]
    else:
        specials = []
    prof = eff.get("profile") or {}
    games = sorted({g for s in (eff.get("setups") or []) for g in (s.get("games") or [])})
    own = list(dict.fromkeys(g for i in items for g in i.get("gamePrices") or {}))
    if GTA6 in own and GTA6 not in games:
        games.append(GTA6)
    return {
        "gta6Price": "different" if GTA6 in own else None, "gamePriceNames": [g for g in own if g != GTA6],
        "items": items, "games": games, "specials": specials, "happy": {"days": None, "from": None, "to": None}, "weekendDays": None,
        "groupDeal": None, "memberships": None,
        "openingTime": prof.get("openingTime"), "closingTime": prof.get("closingTime"), "open24h": bool(prof.get("open24h")),
        "weeklyOff": prof.get("weeklyOff"), "whatsapp": _good_phone(prof.get("whatsapp")) or _good_phone(prof.get("phone")),
        "instagram": prof.get("instagram"), "ownerName": cafe.lead_owner_name, "photos": [], "notes": None,
        **_contact_defaults(), **_place_prefill(prof),
    }


def _contact_defaults() -> dict:
    return {"ownerRole": None, "phone": None, "phoneSame": True,
            "timePrices": {"on": False, "weekendDifferent": False, "slots": [], "prices": {}}}


def _place_prefill(prof: dict) -> dict:
    """Where the café is and what it is like: what Google and gamers search by."""
    # Lead listings carry placeholders (pincode 000000, address = the area): don't show those to the owner as if they were answers.
    pin = prof.get("pincode") if re.fullmatch(r"[1-9]\d{5}", str(prof.get("pincode") or "")) else None
    addr = prof.get("addressLine1")
    if addr and (addr or "").strip().lower() == (prof.get("area") or "").strip().lower():
        addr = None
    return {"mapsUrl": prof.get("googleMapsUrl"), "address": addr, "area": prof.get("area"),
            "pincode": pin, "description": prof.get("description"),
            "amenities": [x for x in dict.fromkeys(OLD_AMENITY.get(x, x) for x in prof.get("amenities") or []) if x in AMENITIES]}


FIELD_STEP = {"profile": "place", "inventory": "prices", "pricing": "prices", "photos": "photos", "contact": "contact", "general": "review"}
# Specs, players and prices share one card per setup; games and extras share a screen; timings sit with the address.
WORD_STEP = (("how many", "have"), ("total", "have"), ("racing", "have"), ("happy hour", "prices"), ("offer", "prices"), ("package", "prices"), ("minute", "prices"), ("model", "prices"), ("menu", "photos"), ("rate card", "photos"), ("graphics", "prices"), ("gpu", "prices"), ("refresh", "prices"), ("controller", "prices"), ("lane", "prices"), ("game", "specials"),
             ("opening", "place"), ("closing", "place"), ("timing", "place"), ("price", "prices"), ("rate", "prices"), ("hour", "place"), ("maps", "place"), ("address", "place"), ("area", "place"),
             ("pin", "place"), ("about", "review"), ("describ", "review"), ("amenit", "specials"), ("photo", "photos"),
             ("whatsapp", "contact"), ("phone", "contact"), ("name", "contact"))


def step_for(note: dict) -> str:
    """Which form step a founder's note is about: by the words in it, else by the field it was filed under."""
    msg = (note.get("message") or "").lower()
    if "photo" in msg:
        return "photos"
    for word, step in WORD_STEP:
        if word in msg:
            return step
    return FIELD_STEP.get(note.get("field") or "general", "review")


def asked_list(rec: AcquisitionRecord) -> list[dict]:
    """Everything in the founder's current request, whether or not the owner has sent it back."""
    if rec.review_state != "changes_requested":
        return []
    return [{"id": n.get("id"), "step": step_for(n), "message": n.get("message"), "by": n.get("by"), "at": n.get("at"), "reply": n.get("ownerReply")}
            for n in (rec.review_notes or []) if not n.get("resolved")]


def owner_sent_it(rec: AcquisitionRecord) -> bool:
    return rec.review_state == "submitted" or svc.owner_turn_done(rec) is not None


def fix_list(rec: AcquisitionRecord) -> list[dict]:
    """What the owner still has to do. Empty once they sent it back: it's our turn then."""
    return [] if svc.owner_turn_done(rec) == "fixed" else asked_list(rec)


ASK = "Please add: "
# Which answers belong to which kind of request. Setups, prices and specials share one group: an owner can fix a price on either screen.
_SETUP_ANSWERS = ("items", "games", "specials", "happy", "weekendDays", "groupDeal", "memberships", "gta6Price", "gamePriceNames", "timePrices", "amenities")
_STEP_ANSWERS = {"have": _SETUP_ANSWERS, "prices": _SETUP_ANSWERS, "specials": _SETUP_ANSWERS, "photos": ("photos",),
                 "place": ("openingTime", "closingTime", "open24h", "weeklyOff", "mapsUrl", "address", "area", "pincode"),
                 "contact": ("whatsapp", "phone", "phoneSame", "ownerName", "ownerRole", "instagram")}


def _part(a: dict, step: str) -> Any:
    """The answers a request is about, in a shape that only differs when the owner really changed something."""
    def plain(v: Any) -> Any:
        if isinstance(v, dict):
            return {k: plain(x) for k, x in v.items() if x not in (None, "", [], {})}
        return [plain(x) for x in v] if isinstance(v, list) else v
    keys = _STEP_ANSWERS.get(step) or tuple(k for k in a if k not in ("ownerName",))        # "general": any change counts
    out = {k: plain(a.get(k)) for k in keys if a.get(k) not in (None, "", [], {})}
    if "items" in out:
        out["items"] = [{k: v for k, v in i.items() if k != "id"} for i in out["items"] if i.get("qty")]
    return out


def _same_words(label: str) -> str:
    """'PlayStation 5 (Sofa) price' -> 'PlayStation 5 price': giving a setup a name is not giving it a price."""
    return re.sub(r"\s*\([^)]*\)", "", label).strip().lower()


def not_fixed(rec: AcquisitionRecord, before: Optional[dict], after: dict, was_missing: set, still_missing: set, replies: dict) -> list[dict]:
    """The requests the owner neither did nor answered. "Please add: X" is checked for real; the founder's own words count as
    done when that part of the form changed. A written reply always counts, so nobody can get stuck."""
    left = []
    for n in asked_list(rec):
        if len((replies.get(n["id"]) or "").strip()) >= 3:
            continue
        msg = (n["message"] or "").strip()
        label = msg.removeprefix(ASK) if msg.startswith(ASK) else None
        if label and label in still_missing:
            left.append(n)
        elif label and label in was_missing:
            same = _same_words(label)
            if sum(_same_words(x) == same for x in still_missing) >= sum(_same_words(x) == same for x in was_missing):
                left.append(n)
        elif before is not None and _part(before, n["step"]) == _part(after, n["step"]):
            left.append(n)
    return left


async def open_form(db: AsyncSession, token: str, user: Optional[User] = None) -> dict:
    ours = user is not None and await _is_staff(db, user)        # the founder or an intern having a look is not the owner opening it
    cafe, rec, st = await _load(db, token, lock=not ours)
    eff = svc.effective_listing(cafe, await svc.live_tiers(db, cafe.id), rec.draft or {})
    first = not st.get("openedAt")
    if not ours:
        now, last = svc.utcnow(), st.get("lastOpenedAt") or st.get("openedAt")
        if not last or now - svc.aware(datetime.fromisoformat(last)) > OPEN_GAP:
            st["opens"] = (st.get("opens") or (0 if first else 1)) + 1
        st["openedAt"], st["lastOpenedAt"] = st.get("openedAt") or now.isoformat(), now.isoformat()
        _saw_request(st, rec)
        _put_state(rec, st)
        await db.commit()
    if first and not ours:
        await _tell_intern(db, cafe, rec, f"{svc.display(cafe, rec)[0]} opened the details form", "They're filling it now.", f"form-open-{rec.id}")
    name, area = svc.display(cafe, rec)
    answers = st.get("answers") or _prefill(cafe, rec, eff)
    if any(k not in answers for k in PROFILE_KEYS):        # saved before these questions existed
        place = _place_prefill(eff.get("profile") or {})
        answers = {**answers, **{k: v for k, v in place.items() if answers.get(k) in (None, [])}}
    answers = {**_contact_defaults(), **answers}
    notes = fix_list(rec)
    intern = (await svc.user_names(db, [rec.assigned_to])).get(rec.assigned_to) if rec.assigned_to else None
    return {"cafe": {"name": name, "area": area, "city": cafe.city}, "answers": answers,
            "photosWeHave": len(eff.get("photos") or []), "submittedAt": st.get("submittedAt"), "savedAt": st.get("savedAt"),
            "published": rec.review_state == "published", "reviewState": rec.review_state, "notes": notes,
            "fixSteps": sorted({n["step"] for n in notes}), "source": rec.source, "claimed": bool(rec.claimant_user_id),
            "fixesSent": svc.owner_turn_done(rec) == "fixed", "canClaim": await can_claim(db, cafe, rec),
            "appAdded": bool(st.get("installedAt") or st.get("installSaidAt")),
            "pageUrl": public_page(cafe) if _is_live(cafe) else None, "mapsWebsiteAt": st.get("mapsWebsiteAt"),
            "handedOver": bool(rec.handed_over_at), "internName": (intern or "").split(" ")[0] or None,
            "rejectionReason": rec.rejection_reason if rec.review_state == "rejected" else None}


# ------------------------------------------------------------------ validate what came in
def _num(v: Any, lo: float, hi: float) -> Optional[float]:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if lo <= f <= hi else None


SPECIALS = ("happy", "weekend", "packages", "short", "group", "membership")
HAPPY_DAYS = ("weekdays", "weekends", "all")
PLAYER_MODES = ("same", "per_person", "extra")


def _money(v: Any) -> Optional[float]:
    return _num(v, 1, 100000)


def _clean(raw: dict, cafe: Cafe, strict: bool = False) -> dict:
    if not isinstance(raw, dict):
        raise ValidationException(message="Something went wrong. Please refresh the page.", error_code="FORM_BAD")
    items = []
    ids: set[str] = set()
    per_kind: dict[str, int] = {}
    for it in (raw.get("items") or [])[:30]:
        k = str((it or {}).get("kind") or "")
        if k not in LABEL or per_kind.get(k, 0) >= (8 if k == 'custom' else 4):
            continue
        iid = str(it.get("id") or "")[:24] or secrets.token_hex(3)
        if iid in ids:
            iid = secrets.token_hex(3)
        ids.add(iid)
        per_kind[k] = per_kind.get(k, 0) + 1
        qty = int(_num(it.get("qty"), 0, 200) or 0)
        mode = it.get("playerMode") if it.get("playerMode") in PLAYER_MODES else ("per_person" if it.get("perPerson") else "same")
        out = {"id": iid, "kind": k, "name": (str(it.get("name") or "").strip()[:40]) or None, "qty": qty, "price": _money(it.get("price")),
               "playerMode": mode, "perPerson": mode == "per_person",
               "extraPlayer": _money(it.get("extraPlayer")) if mode == "extra" else None,
               "weekendPrice": _money(it.get("weekendPrice")), "happyPrice": _num(it.get("happyPrice"), 0, 100000),
               "price15": _money(it.get("price15")), "price30": _money(it.get("price30")),
               "coopMax": int(_num(it.get("coopMax"), 2, 4) or 2), "coop30": _money(it.get("coop30")) if mode == "extra" else None}
        if strict and out["price"] and out["price30"] and out["price30"] > out["price"]:
            raise ValidationException(message=f"{_label(out)}: the 30 minute price can't be more than the hourly price.", error_code="FORM_PRICE")
        if strict and out["price15"] and out["price30"] and out["price15"] > out["price30"]:
            raise ValidationException(message=f"{_label(out)}: the 15 minute price can't be more than the 30 minute price.", error_code="FORM_PRICE")
        pk = []
        for p in (it.get("packages") or [])[:6]:
            h = _num((p or {}).get("hours"), 1.5, 12)
            pk.append({"hours": round(h * 2) / 2 if h else None, "price": _money((p or {}).get("price"))})
        out["packages"] = [p for p in pk if p["hours"]]
        if k == "pc":
            out["gpu"] = (str(it.get("gpu") or "").strip()[:60]) or None
            hz = _num(it.get("hz"), 24, 1000)
            out["hz"] = int(hz) if hz else None
        if k in SETUP_KINDS and k != "pc":
            c = _num(it.get("controllers"), 0, 12)
            out["controllers"] = int(c) if c is not None else None
            m = it.get("model")
            old = OLD_MODEL_NAMES.get((out["name"] or "").lower())
            if not m and old in (MODELS.get(k) or {}):
                m, out["name"] = old, None
            out["model"] = m if m in (MODELS.get(k) or {}) or m == "not_sure" else None
        if k == "racing":           # a rig on the café's own PS5 is not one more place to play
            on = it.get("runsOn") if isinstance(it.get("runsOn"), list) else []
            out["runsOn"] = ["own"] if "own" in on else [x for x in RUNS_ON if x in on]
        if k == "custom" and not out["name"]:
            continue                                            # nothing to call it
        if k in SEATS_KEY:
            mp = _num(it.get("maxPlayers"), 1, 20)
            out["maxPlayers"] = int(mp) if mp else None
        if k == "bowling":
            out["chargeBy"] = it.get("chargeBy") if it.get("chargeBy") in ("game", "hour") else None
            out["gamePrice"] = _money(it.get("gamePrice")) if out["chargeBy"] != "hour" else None
            out["shoes"] = it.get("shoes") if it.get("shoes") in ("included", "extra") else None
            out["shoePrice"] = _money(it.get("shoePrice")) if out["shoes"] == "extra" else None
            out["playerMode"], out["perPerson"] = "same", False      # a lane is booked whole
        if k in SETUP_KINDS:
            out["gamePrices"] = {}
            for g, p in list((it.get("gamePrices") if isinstance(it.get("gamePrices"), dict) else {}).items())[:6]:
                g, p = " ".join(str(g).split())[:40], p if isinstance(p, dict) else {}
                row = {"price": _money(p.get("price")), "price30": _money(p.get("price30")), "packages": []}
                for x in (p.get("packages") or [])[:6]:
                    h = _num((x or {}).get("hours"), 1.5, 12)
                    if h:
                        row["packages"].append({"hours": round(h * 2) / 2, "price": _money((x or {}).get("price"))})
                if strict and row["price"] and row["price30"] and row["price30"] > row["price"]:
                    raise ValidationException(message=f"{_label(out)}, {g}: 30 minutes can't cost more than 1 hour.", error_code="FORM_PRICE")
                if g:
                    out["gamePrices"][g] = row
        out["games"] = [str(g).strip()[:40] for g in (it.get("games") or []) if str(g).strip()][:30]
        items.append(out)
    specials = [x for x in dict.fromkeys(raw.get("specials") or []) if x in SPECIALS]
    # "Also sell for" chips: any short price or bundle switches the matching special on.
    for flag, hit in (("short", any(i["price15"] or i["price30"] for i in items)), ("packages", any(i["packages"] for i in items))):
        if hit and flag not in specials:
            specials.append(flag)
    t = lambda v: v if isinstance(v, str) and len(v) == 5 and v[2] == ":" and v.replace(":", "").isdigit() else None  # noqa: E731
    photos = []
    from app.services.storage_service import key_from_url
    for p in (raw.get("photos") or [])[:20]:
        url = str((p or {}).get("url") or "")
        key = key_from_url(url) or ""
        if not key.startswith(f"cafes/{cafe.id}/"):
            continue
        cat = (p or {}).get("category")
        photos.append({"url": url, "category": cat if cat in PHOTO_CATS else "other"})
    from app.schemas.acquisition import ig_handle, india_phone
    # While typing (strict=False) a half-typed number is kept as typed so saving never fails; Submit checks it.
    try:
        wa = india_phone(raw.get("whatsapp"))
    except ValueError as e:
        if strict:
            raise ValidationException(message=f"WhatsApp number: {e}", error_code="FORM_PHONE")
        wa = str(raw.get("whatsapp") or "").strip()[:20] or None
    try:
        ig = ig_handle(raw.get("instagram"))
    except ValueError as e:
        if strict:
            raise ValidationException(message=f"Instagram: {e}", error_code="FORM_IG")
        ig = str(raw.get("instagram") or "").strip()[:80] or None
    games = [str(g).strip()[:40] for g in (raw.get("games") or []) if str(g).strip()][:40]
    maps = (str(raw.get("mapsUrl") or "").strip()[:500]) or None
    if maps:
        from app.schemas.acquisition import _MAPS_HOSTS, clean_url
        try:
            maps = clean_url(maps)
            if not any(x in maps.lower() for x in _MAPS_HOSTS):
                raise ValueError("That isn't a Google Maps link. On Google Maps: open your café, tap Share, then Copy link.")
        except ValueError as e:
            if strict:
                raise ValidationException(message=f"Google Maps link: {e}", error_code="FORM_MAPS")
    pin = re.sub(r"\D", "", str(raw.get("pincode") or ""))[:6] or None
    if pin and strict and not re.fullmatch(r"[1-9]\d{5}", pin):
        raise ValidationException(message="PIN code: type all 6 digits, like 500081.", error_code="FORM_PIN")
    h = raw.get("happy") if isinstance(raw.get("happy"), dict) else {}
    try:
        call = india_phone(raw.get("phone"))
    except ValueError as e:
        if strict and not raw.get("phoneSame"):
            raise ValidationException(message=f"Calling number: {e}", error_code="FORM_PHONE")
        call = str(raw.get("phone") or "").strip()[:20] or None
    same = bool(raw.get("phoneSame", True))
    owner_name = (str(raw.get("ownerName") or "").strip()[:120]) or None
    if strict and not owner_name:
        raise ValidationException(message="Your name: tell us who we should ask for.", error_code="FORM_NAME")
    if strict and not wa:
        raise ValidationException(message="WhatsApp number: we need a number to reach you on.", error_code="FORM_PHONE")
    if strict and not same and not call:
        raise ValidationException(message="Calling number: type it, or tick 'same as WhatsApp'.", error_code="FORM_PHONE")
    return {
        "items": items, "games": list(dict.fromkeys(games)),
        "gta6Price": raw.get("gta6Price") if raw.get("gta6Price") in ("same", "different") else None,
        "gamePriceNames": list(dict.fromkeys(n for g in (raw.get("gamePriceNames") or [])[:5] if (n := " ".join(str(g).split())[:40]) and n != GTA6)),
        "openingTime": t(raw.get("openingTime")), "closingTime": t(raw.get("closingTime")), "open24h": bool(raw.get("open24h")),
        "weeklyOff": (str(raw.get("weeklyOff") or "").strip()[:60]) or None, "whatsapp": wa, "instagram": ig,
        "ownerName": owner_name, "ownerRole": raw.get("ownerRole") if raw.get("ownerRole") in ("owner", "manager", "partner") else None,
        "phone": call, "phoneSame": same, "timePrices": _clean_time_prices(raw.get("timePrices"), {i["id"] for i in items}, t, strict), "photos": photos,
        "notes": (str(raw.get("notes") or "").strip()[:600]) or None,
        "specials": specials,
        "happy": {"days": h.get("days") if h.get("days") in HAPPY_DAYS else None, "from": t(h.get("from")), "to": t(h.get("to"))},
        "weekendDays": raw.get("weekendDays") if raw.get("weekendDays") in ("sat_sun", "fri_sun") else None,
        "groupDeal": (str(raw.get("groupDeal") or "").strip()[:200]) or None,
        "memberships": (str(raw.get("memberships") or "").strip()[:200]) or None,
        "mapsUrl": maps, "address": (str(raw.get("address") or "").strip()[:255]) or None,
        "area": (str(raw.get("area") or "").strip()[:120]) or None, "pincode": pin,
        "description": (str(raw.get("description") or "").strip()[:600]) or None,
        "amenities": [x for x in dict.fromkeys(raw.get("amenities") or []) if x in AMENITIES],
    }


def _minutes(v: str) -> int:
    h, m = (int(x) for x in v.split(":"))
    return h * 60 + m


def _ranges(a: str, b: str) -> list[tuple[int, int]]:
    s, e = _minutes(a), _minutes(b)
    return [(s, e)] if e > s else [(s, 1440), (0, e)]       # 6 PM to 2 AM crosses midnight


def _clean_time_prices(raw: Any, item_ids: set, t, strict: bool) -> dict:
    """Prices that change by time of day / weekday vs weekend. Stored as the owner typed them; shown on the café page."""
    tp = raw if isinstance(raw, dict) else {}
    slots = []
    for sl in (tp.get("slots") or [])[:4]:
        a, b = t((sl or {}).get("start")), t((sl or {}).get("end"))
        if a and b:
            slots.append({"start": a, "end": b})
    if strict and tp.get("on"):
        taken: list[tuple[int, int]] = []
        for n, sl in enumerate(slots, 1):
            if sl["start"] == sl["end"]:
                raise ValidationException(message=f"Time slot {n}: the start and the end are the same time.", error_code="FORM_SLOT")
            mine = _ranges(sl["start"], sl["end"])
            if any(x < y2 and x2 < y for (x, y) in mine for (x2, y2) in taken):
                raise ValidationException(message=f"Time slot {n} overlaps an earlier slot. Make the times not touch.", error_code="FORM_SLOT")
            taken += mine
    prices: dict[str, list] = {}
    for iid, rows in (tp.get("prices") or {}).items() if isinstance(tp.get("prices"), dict) else []:
        if iid not in item_ids or not isinstance(rows, list):
            continue
        prices[iid] = [{"weekday": _money((r or {}).get("weekday")), "weekend": _money((r or {}).get("weekend"))} for r in rows[:4]]
    return {"on": bool(tp.get("on")), "weekendDifferent": bool(tp.get("weekendDifferent")), "slots": slots, "prices": prices}


def _time_prices_draft(a: dict) -> Optional[dict]:
    """The cleaned answers in the draft's shape (one block per type that has at least one price)."""
    tp = a.get("timePrices") or {}
    if not tp.get("on") or not tp.get("slots"):
        return None
    types = []
    for i in a.get("items") or []:
        if not i.get("qty"):
            continue
        rows = [{"slot": n, "weekday": r.get("weekday"), "weekend": r.get("weekend") if tp.get("weekendDifferent") else None}
                for n, r in enumerate((tp.get("prices") or {}).get(i["id"]) or []) if n < len(tp["slots"]) and (r.get("weekday") or r.get("weekend"))]
        if rows:
            types.append({"key": i["id"], "name": _label(i), "base": i.get("price"), "rows": rows})
    return {"weekendDifferent": bool(tp.get("weekendDifferent")), "slots": tp["slots"], "types": types} if types else None


def _label(i: dict) -> str:
    if i["kind"] == "custom":
        return i.get("name") or LABEL["custom"]
    return f"{LABEL[i['kind']]} ({i['name']})" if i.get("name") else LABEL[i["kind"]]


def _hm12(v: Optional[str]) -> str:
    if not v:
        return "?"
    h, m = (int(x) for x in v.split(":"))
    return f"{h % 12 or 12}{f':{m:02d}' if m else ''} {'PM' if h >= 12 else 'AM'}"


def same_hours(a: dict) -> bool:
    """'1 AM to 1 AM' is a slip of the finger, not opening hours. Open day and night has its own tick."""
    return not a.get("open24h") and bool(a.get("openingTime")) and a.get("openingTime") == a.get("closingTime")


def shares(i: dict) -> bool:
    """These seats use consoles or PCs that are already counted."""
    return bool(i.get("runsOn")) and i["runsOn"] != ["own"]


def _racing_unsure(have: list[dict]) -> bool:
    return any(i["kind"] == "racing" and not i.get("runsOn") for i in have) and any(i["kind"] in RUNS_ON for i in have)


def _short(i: dict) -> str:
    """'PS5 Slim Digital (Sofa / recliner)': what it is first, how you sit second."""
    base = i.get("name") if i["kind"] == "custom" else (_model(i)[2] if _model(i) else LABEL[i["kind"]])
    return f"{base} ({i['name']})" if i.get("name") and i["kind"] != "custom" else base or LABEL[i["kind"]]


def setups_summary(a: dict) -> dict:
    """Everything they say they have, and how many people-places that really is."""
    have = [i for i in a.get("items") or [] if i.get("qty")]
    lines = [f"{i['qty']} {_short(i)}" + (f", on the {' / '.join(LABEL[x] for x in i['runsOn'])} counted above" if shares(i) else "") for i in have]
    return {"total": sum(i["qty"] for i in have if not shares(i)), "lines": lines, "unsure": _racing_unsure(have)}


PHOTO_WORDS = {"price_menu": "Price menu photos", "exterior": "Outside photos", "interior": "Inside photos", "pc": "PC photos", "playstation": "PlayStation photos",
               "xbox": "Xbox photos", "racing": "Racing simulator photos", "vr": "VR photos"}


def changes(before: dict, after: dict) -> list[dict]:
    """What the owner changed, line by line: {what, before, after}."""
    def item(i: dict, a: dict) -> str:
        bits = [f"{i['qty']} {_short(i)}", f"₹{i['price']:g}/hr" if i.get("price") else "no price"]
        bits += [i["gpu"]] if i.get("gpu") else []
        extra = _extras_text(i, set(SPECIALS))
        return ", ".join(b for b in [*bits, extra, _game_price_text(i, a)] if b)

    def facts(a: dict) -> dict:
        have = [i for i in a.get("items") or [] if i.get("qty")]
        out = {f"i{i['id']}": (LABEL[i["kind"]] if i["kind"] != "custom" else i.get("name") or "Other", item(i, a)) for i in have}
        photos: dict[str, int] = {}
        for p in a.get("photos") or []:
            w = PHOTO_WORDS.get(p.get("category"), "Other photos")
            photos[w] = photos.get(w, 0) + 1
        out |= {f"p{w}": (w, str(n)) for w, n in photos.items()}
        hours = "Open 24 hours" if a.get("open24h") else f"{_hm12(a['openingTime'])} to {_hm12(a['closingTime'])}" if a.get("openingTime") and a.get("closingTime") else None
        for key, val in (("Opening hours", hours), ("Closed on", a.get("weeklyOff")), ("Google Maps link", a.get("mapsUrl")), ("Address", a.get("address")), ("Area", a.get("area")),
                         ("Games", ", ".join(a.get("games") or [])), ("Group deal", a.get("groupDeal")), ("Membership", a.get("memberships")), ("WhatsApp number", a.get("whatsapp")),
                         ("Calling number", a.get("phone")), ("Owner name", a.get("ownerName")), ("About", a.get("description")), ("Note", a.get("notes"))):
            if val:
                out[key] = (key, str(val))
        return out
    b, c = facts(before), facts(after)
    return [{"what": (c.get(k) or b[k])[0], "before": b[k][1] if k in b else None, "after": c[k][1] if k in c else None}
            for k in dict.fromkeys([*c, *b]) if b.get(k, (0, None))[1] != c.get(k, (0, None))[1]]


def missing(a: dict) -> list[str]:
    """What the owner skipped, in plain words (shown to them before submit and to the intern after)."""
    out = []
    have = [i for i in a.get("items") or [] if i.get("qty")]
    if not have:
        out.append("What you have (PCs, consoles…)")
    for i in have:
        if not i.get("price"):
            out.append(f"{_label(i)}: price of one lane for an hour" if i["kind"] == "bowling" else f"{_label(i)} price")
        if i["kind"] in SEATS_KEY and not i.get("maxPlayers"):
            out.append(f"{_label(i)}: most players on one {'lane' if i['kind'] == 'bowling' else 'table'}")
        if i["kind"] in MODELS and not i.get("model"):
            out.append(f"{_label(i)}: which model")
        if i["kind"] == "pc" and not i.get("gpu"):
            out.append(f"{_label(i)} graphics card")
        if i.get("playerMode") == "extra" and not i.get("extraPlayer"):
            out.append(f"{_label(i)}: extra player price")
    if _racing_unsure(have):
        out.append("Racing simulators: separate, or running on your own consoles?")
    sp = set(a.get("specials") or [])
    if "happy" in sp:
        h = a.get("happy") or {}
        if not (h.get("days") and h.get("from") and h.get("to")):
            out.append("Happy hours: days and time")
        if not any(i.get("happyPrice") is not None for i in have):
            out.append("Happy hours prices")
    if "weekend" in sp and not any(i.get("weekendPrice") for i in have):
        out.append("Weekend prices")
    if "packages" in sp and not any(p.get("price") for i in have for p in i.get("packages") or []):
        out.append("Package prices")
    can = [i for i in have if runs_gta6(i)]
    if GTA6 in (a.get("games") or []) and can:
        if not a.get("gta6Price"):
            out.append("GTA 6: same price as other games, or different?")
        elif a["gta6Price"] == "different":
            out += [f"{_label(i)}: GTA 6 price" for i in can if not ((i.get("gamePrices") or {}).get(GTA6) or {}).get("price")]
    for g in a.get("gamePriceNames") or []:
        if not any(g in _game_prices_of(i, a) for i in have):
            out.append(f"{g} price")
    if "short" in sp and not any(i.get("price15") or i.get("price30") for i in have):
        out.append("15 / 30 minute prices")
    if "group" in sp and not a.get("groupDeal"):
        out.append("Group deal")
    if "membership" in sp and not a.get("memberships"):
        out.append("Membership / pass details")
    if not (a.get("open24h") or (a.get("openingTime") and a.get("closingTime"))) or same_hours(a):
        out.append("Opening hours")
    if not a.get("mapsUrl"):
        out.append("Google Maps link")
    if not a.get("area"):
        out.append("Area")
    if not a.get("description"):
        out.append("About your café")
    kinds = [p.get("category") for p in a.get("photos") or []]
    if "price_menu" not in kinds:
        out.append("Price menu photo")
    if not any(k != "price_menu" for k in kinds):
        out.append("Photos")
    else:                       # some photos came, but players also need to see each kind they can book
        kinds_have = [i["kind"] for i in have]
        ps = [w for k, w in (("ps5", "PS5"), ("ps4", "PS4")) if k in kinds_have]
        for cat, on, words in (("pc", "pc" in kinds_have, "PC photos"), ("playstation", bool(ps), f"{' and '.join(ps)} photos"), ("xbox", "xbox" in kinds_have, "Xbox photos"),
                               ("racing", "racing" in kinds_have, "Racing simulator photos"), ("vr", "vr" in kinds_have, "VR photos")):
            if on and cat not in kinds:
                out.append(words)
    if not a.get("whatsapp"):
        out.append("WhatsApp number")
    if not a.get("ownerName"):
        out.append("Your name")
    if not a.get("phoneSame") and not a.get("phone"):
        out.append("Calling number")
    tp = a.get("timePrices") or {}
    if tp.get("on") and not tp.get("slots"):
        out.append("Time slots for your changing prices")
    if tp.get("on") and tp.get("slots") and not any(r.get("weekday") or r.get("weekend") for rows in (tp.get("prices") or {}).values() for r in rows):
        out.append("Prices for your time slots")
    return out


async def save(db: AsyncSession, token: str, raw: dict) -> dict:
    cafe, rec, st = await _load(db, token, lock=True)
    _must_be_open(cafe, rec)
    st["answers"] = _clean(raw, cafe)
    st["savedAt"] = svc.utcnow().isoformat()
    _put_state(rec, st)
    await db.commit()
    return {"savedAt": st["savedAt"], "missing": missing(st["answers"])}


MAPS_TASK = "Ask the owner to add their KHEL-O link as the website on Google Maps"


async def locate(db: AsyncSession, token: str, maps_url: Optional[str], lat: Optional[float], lng: Optional[float]) -> dict:
    """The form's own link is enough to look the café up on the map (no sign-in while filling)."""
    await _load(db, token)
    from app.services import owner_locate
    return await owner_locate.locate(maps_url, lat, lng)


async def device(db: AsyncSession, token: str, installed: Optional[bool], alerts: Optional[bool], maps_website: Optional[bool] = None, install_said: Optional[bool] = None) -> dict:
    """The owner's phone tells us whether the app is installed and alerts are on, so the intern knows if a push will land."""
    cafe, rec, st = await _load(db, token, lock=True)
    now = svc.utcnow().isoformat()
    if maps_website and _is_live(cafe):
        st["mapsWebsiteAt"] = st.get("mapsWebsiteAt") or now
        for t in await svc.open_tasks(db, cafe.id):
            if (t.note or "").startswith(MAPS_TASK):
                t.status, t.completed_at = "done", svc.utcnow()
    if installed:
        st["installedAt"] = st.get("installedAt") or now
    if install_said:                                         # "I've added it": phones that never tell the website
        st["installSaidAt"] = st.get("installSaidAt") or now
    if alerts is not None:
        st["alertsOnAt"] = (st.get("alertsOnAt") or now) if alerts else None
    _put_state(rec, st)
    await db.commit()
    return {"installedAt": st.get("installedAt"), "alertsOnAt": st.get("alertsOnAt")}


async def presign(db: AsyncSession, token: str, content_type: str) -> dict:
    cafe, rec, _st = await _load(db, token)
    _must_be_open(cafe, rec)
    from app.services.storage_service import create_presigned_upload_at
    return create_presigned_upload_at(f"cafes/{cafe.id}/pending", content_type)


# ------------------------------------------------------------------ submit -> draft
HAPPY_WORDS = {"weekdays": "Mon–Fri", "weekends": "Sat–Sun", "all": "Every day"}


def _extras_text(i: dict, sp: set) -> str:
    """The prices the draft has no box for, in one line the founder can read (setup notes)."""
    bits = []
    if _model(i) and _model(i)[3]:
        bits.append(f"{_model(i)[2]}, {_model(i)[3]}" if "Digital" not in _model(i)[2] else f"{_model(i)[2]} (no disc drive)")
    if i.get("runsOn"):
        bits.append("separate from the consoles" if not shares(i) else f"runs on the {' / '.join(LABEL[x] for x in i['runsOn'])} already counted, don't sell both at once")
    if i.get("playerMode") == "extra" and i.get("extraPlayer"):
        bits.append(f"2nd player +₹{i['extraPlayer']:g}/hr")
    if "short" in sp:
        if i.get("price15"):
            bits.append(f"15 min ₹{i['price15']:g}")
        if i.get("price30"):
            bits.append(f"30 min ₹{i['price30']:g}")
    if "weekend" in sp and i.get("weekendPrice"):
        bits.append(f"weekend ₹{i['weekendPrice']:g}/hr")
    if "happy" in sp and i.get("happyPrice") is not None:
        bits.append(f"happy hours ₹{i['happyPrice']:g}/hr")
    return " · ".join(bits)


def _packages(i: dict, sp: set) -> list[dict]:
    if "packages" not in sp:
        return []
    out = []
    for p in i.get("packages") or []:
        m = int(round(float(p["hours"]) * 60 / 30) * 30)
        if p.get("price") and 90 <= m <= 720 and m not in {x["minutes"] for x in out}:
            out.append({"minutes": m, "amount": p["price"]})
    return sorted(out, key=lambda x: x["minutes"])[:10]


def _pricing_extras(a: dict, current: dict) -> Optional[dict]:
    sp = set(a.get("specials") or [])
    have = [i for i in a.get("items") or [] if i.get("qty")]
    pe = dict(current or {})
    changed = False

    def line(key: str) -> str:
        return ", ".join(f"{_label(i)} ₹{i[key]:g}/hr" for i in have if i.get(key) is not None and (key != "weekendPrice" or i[key]))
    if "happy" in sp:
        h = a.get("happy") or {}
        when = f"{HAPPY_WORDS.get(h.get('days') or '', 'days?')} {_hm12(h.get('from'))}–{_hm12(h.get('to'))}"
        pe["offPeak"] = f"Happy hours {when}: {line('happyPrice') or 'prices not given'}"[:300]
        changed = True
    if "weekend" in sp and line("weekendPrice"):
        days = "Fri–Sun" if a.get("weekendDays") == "fri_sun" else "Sat–Sun"
        pe["weekend"] = f"{days}: {line('weekendPrice')}"[:300]
        changed = True
    if "packages" in sp:
        txt = "; ".join(f"{_label(i)}: " + ", ".join(f"{p['hours']:g} hr ₹{p['price']:g}" for p in i.get("packages") or [] if p.get("price"))
                        for i in have if any(p.get("price") for p in i.get("packages") or []))
        if txt:
            pe["dayPass"] = txt[:300]
            changed = True
    group = [a["groupDeal"]] if "group" in sp and a.get("groupDeal") else []
    group += [f"{_label(i)}: 2nd player +₹{i['extraPlayer']:g}/hr" for i in have if i.get("playerMode") == "extra" and i.get("extraPlayer")]
    if group:
        pe["groupOffers"] = "; ".join(group)[:300]
        changed = True
    if "membership" in sp and a.get("memberships"):
        pe["memberships"] = a["memberships"][:300]
        changed = True
    return pe if changed else None


def _fill_row(row: dict, i: dict, a: dict, sp: set, is_setup: bool) -> None:
    row["quantity"] = i["qty"]
    pool = POOL_TYPES.get((i.get("name") or "").strip().lower()) if i["kind"] == "pool" else None
    if pool:
        row["taxonomyKey"] = pool               # "American pool" is a real type on the listing, not just a name
        row.pop("customName", None)
    elif i.get("name"):
        row["name" if is_setup else "customName"] = i["name"]
    if i.get("price"):
        if is_setup:
            unit = "per_person_hour" if i.get("playerMode") == "per_person" else "per_setup_hour"
        else:
            unit = "per_person_hour" if i.get("playerMode") == "per_person" else "per_hour"
        row["price"] = {**(row.get("price") or {}), "amount": i["price"], "unit": unit, "confirmed": True}
    pk = _packages(i, sp)
    if pk:
        row["packages"] = pk
    short = {k: i[f"price{k}"] for k in ("15", "30") if "short" in sp and i.get(f"price{k}")}
    if short:
        row["shortPrices"] = short
    extra = _extras_text(i, sp)
    if extra:
        row["notes"] = f"Owner form: {extra}"[:500]
    row.setdefault("fieldStatus", {})["owner"] = "owner_form"
    if not is_setup:
        at = dict(row.get("attributes") or {})
        if i["kind"] in SEATS_KEY and i.get("maxPlayers"):
            at[SEATS_KEY[i["kind"]]] = i["maxPlayers"]
        if i["kind"] == "bowling":
            if i.get("gamePrice"):
                at["price_per_person_game"] = int(round(i["gamePrice"]))
            elif i.get("chargeBy") == "hour":
                at.pop("price_per_person_game", None)
            if i.get("shoes"):
                at["shoes_included"] = i["shoes"] == "included"
                at.pop("shoe_price", None)
                if i.get("shoePrice"):
                    at["shoe_price"] = int(round(i["shoePrice"]))
            if not i.get("price") and (row.get("price") or {}).get("unit") not in (None, "per_hour"):
                row["price"] = {"amount": None, "unit": "per_hour", "confirmed": False}   # a counter price must never become the lane price
        row["attributes"] = at
        return
    m = _model(i)
    if m:
        row["kind"] = m[0]
        row["specs"] = {**(row.get("specs") or {}), "consoleModel": i["model"]}
        if not i.get("name") and (row.get("name") or "").strip().lower() in ("", LABEL[i["kind"]].lower(), i["kind"], *(v[2].lower() for v in MODELS[i["kind"]].values())):
            row["name"] = m[2]
    if i.get("gpu"):
        row["specs"] = {**(row.get("specs") or {}), "gpu": i["gpu"]}
    if i.get("hz"):
        row["refreshRateHz"] = i["hz"]
    if i.get("controllers") is not None:
        row["controllers"] = i["controllers"]
    if i["kind"] != "pc" and i.get("controllers") == 1:
        row["coop"], row["playersPerSetup"] = None, 1               # one player only: nothing to share
    elif i["kind"] != "pc":
        # Friends sharing one console: same price / each pays / an extra per player, up to coopMax players.
        mode = i.get("playerMode") or "same"
        row["coop"] = {"mode": "each" if mode == "per_person" else mode, "maxPlayers": int(i.get("coopMax") or 2),
                       "extra": i.get("extraPlayer") if mode == "extra" else None, "price30": i.get("coop30") if mode == "extra" else None}
        row["playersPerSetup"] = max(2, int(i.get("coopMax") or 2))
    # Only once they were asked: "same" clears a game price we had, silence leaves it alone.
    if a.get("gta6Price") or priced_games(a):
        keep = {k: v for k, v in (row.get("gamePrices") or {}).items() if k == "gta6" and not a.get("gta6Price")}
        row["gamePrices"] = {**keep, **{("gta6" if g == GTA6 else g): {"name": g, "hour": p["price"], "half": p.get("price30"),
                             "lengths": {str(int(round(x["hours"] * 60))): x["price"] for x in p.get("packages") or [] if x.get("price")}}
                             for g, p in _game_prices_of(i, a).items()}}
    games = i.get("games") or []
    if not games:
        # Café-wide games go to the setups they fit (PC games on PCs, console games on consoles).
        pc_only = {"Valorant", "CS2", "Counter-Strike 2", "Dota 2", "League of Legends", "PUBG PC", "Apex Legends", "Minecraft", "Roblox"}
        is_pc = row.get("kind") == "pc"
        games = [g for g in a.get("games") or [] if (g in pc_only) == is_pc or g in ("GTA V", "Fortnite", "Call of Duty")]
        if row.get("kind") not in ("ps5", "ps5_slim", "ps5_pro", "xbox_series_x", "xbox_series_s"):
            games = [g for g in games if g != "GTA 6"]          # only runs on PS5 and Xbox Series
    if games:
        row["games"] = list(dict.fromkeys((row.get("games") or []) + games))[:40]


def _merge_rows(existing: list[dict], given: list[dict], kinds: dict, kind_of, a: dict, sp: set, is_setup: bool) -> list[dict]:
    """The owner's list of a kind replaces ours for that kind (variants in order); kinds they didn't touch stay."""
    by_kind: dict[str, list[dict]] = {}
    for i in given:
        by_kind.setdefault(i["kind"], []).append(i)
    out: list[dict] = []
    used: dict[str, int] = {}
    for row in existing:
        k = kind_of(row)
        if k not in by_kind:
            out.append(row)
            continue
        n = used.get(k, 0)
        live = [i for i in by_kind[k] if i["qty"]]
        used[k] = n + 1
        if n < len(live):
            _fill_row(row, live[n], a, sp, is_setup)
            out.append(row)
    for k, lst in by_kind.items():
        for i in [i for i in lst if i["qty"]][used.get(k, 0):]:
            if is_setup:
                row = {"key": f"of-{k}-{secrets.token_hex(3)}", "kind": kinds[k], "name": i.get("name") or LABEL[k], "quantity": i["qty"], "specs": {},
                       "games": [], "price": {"amount": None, "unit": "per_setup_hour", "confirmed": False}, "packages": [], "fieldStatus": {}}
            else:
                row = {"key": f"of-{k}-{secrets.token_hex(3)}", "taxonomyKey": kinds[k], "quantity": i["qty"], "attributes": {},
                       "price": {"amount": None, "unit": "per_hour", "confirmed": False}, "packages": [], "fieldStatus": {}}
            _fill_row(row, i, a, sp, is_setup)
            out.append(row)
    return out


def to_draft_patch(a: dict, current: dict, eff: dict, owner: Optional[str]) -> dict:
    """Owner answers win where given; blanks never erase what the intern already typed."""
    patch: dict[str, Any] = {}
    prof: dict[str, Any] = {}
    for src, dst in (("openingTime", "openingTime"), ("closingTime", "closingTime"), ("weeklyOff", "weeklyOff"), ("whatsapp", "whatsapp"), ("instagram", "instagram")):
        if a.get(src):
            prof[dst] = a[src]
    if a.get("open24h"):
        prof["open24h"] = True
    elif a.get("openingTime") and a.get("closingTime"):
        prof["open24h"] = False
    calling = a.get("whatsapp") if a.get("phoneSame") else a.get("phone")
    if calling:
        prof["phone"] = calling
    for src, dst in (("mapsUrl", "googleMapsUrl"), ("address", "addressLine1"), ("area", "area"), ("pincode", "pincode"), ("description", "description")):
        if a.get(src):
            prof[dst] = a[src]
    if a.get("amenities"):
        prof["amenities"] = list(dict.fromkeys((eff.get("profile") or {}).get("amenities") or []) | dict.fromkeys(a["amenities"]))[:20]
    if prof:
        patch["profile"] = prof
    sp = set(a.get("specials") or [])
    items = a.get("items") or []
    setups_in = [i for i in items if i["kind"] in SETUP_KINDS]
    acts_in = [i for i in items if i["kind"] in ACTIVITY_KINDS]
    if setups_in:
        patch["setups"] = _merge_rows(copy.deepcopy(eff.get("setups") or []), setups_in, SETUP_KINDS,
                                      lambda r: BACK.get(r.get("kind"), "other_console"), a, sp, True)
    if acts_in:
        patch["activities"] = _merge_rows(copy.deepcopy(eff.get("activities") or []), acts_in, ACTIVITY_KINDS,
                                          lambda r: _act_kind(r.get("taxonomyKey")), a, sp, False)
    contact = {k: v for k, v in (("name", a.get("ownerName")), ("role", a.get("ownerRole")), ("whatsapp", a.get("whatsapp")), ("phone", calling)) if v}
    if contact:
        patch["ownerContact"] = contact
    tpd = _time_prices_draft(a)
    if tpd:
        patch["timePrices"] = tpd
    pe = _pricing_extras(a, eff.get("pricingExtras") or current.get("pricingExtras") or {})
    if pe:
        patch["pricingExtras"] = pe
    if a.get("photos"):
        have = list(eff.get("photos") or [])
        known = {p.get("url") for p in have}
        n = len(have)
        for p in a["photos"]:
            if p["url"] in known:
                continue
            n += 1
            have.append({"url": p["url"], "category": p["category"], "source": "owner_provided", "cover": False, "order": n})
        first = next((p for p in have if p.get("category") != "price_menu"), None)       # the menu is never the cover
        if first and not any(p.get("cover") for p in have):
            first["cover"] = True
        patch["photos"] = have[:30]
    what = ["inventory"] if any(i.get("qty") for i in items) else []
    if any(i.get("price") for i in items):
        what.append("pricing")
    if a.get("open24h") or a.get("openingTime"):
        what.append("hours")
    if a.get("photos"):
        what.append("photos")
    if a.get("mapsUrl") or a.get("address"):
        what.append("location")
    patch["ownerConfirmed"] = {"at": svc.utcnow().isoformat(), "by": owner or "Owner (details form)", "what": what}
    return patch


async def _is_staff(db: AsyncSession, user: User) -> bool:
    from app.models.user import UserRole
    from app.models.user_role import UserRoleMapping
    roles = (await db.execute(select(UserRoleMapping.role).where(UserRoleMapping.user_id == user.id))).scalars().all()
    return any(r in (UserRole.ADMIN, UserRole.INTERN) for r in roles)


async def _no_real_owner(db: AsyncSession, cafe: Cafe) -> bool:
    """The café still sits on KHEL-O's own placeholder login, so nobody would lose it."""
    owner = await db.get(User, cafe.owner_id) if cafe.owner_id else None
    return owner is None or (owner.email or "").endswith("@khel-o.com")


async def can_claim(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord) -> bool:
    """Published but not handed over: nobody has the dashboard, so the owner can still ask for it from their link."""
    return rec.review_state == "published" and not rec.handed_over_at and not rec.is_practice and await _no_real_owner(db, cafe)


def note_person(st: dict, user: User) -> None:
    """Someone else who says this café is theirs. The founder can pick them as the owner."""
    st["otherSubmitters"] = list(dict.fromkeys([*(st.get("otherSubmitters") or []), user.email]))[-10:]


async def _apply_as_owner(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, st: dict, user: User) -> bool:
    """The first signed-in person applies for the café; anyone after is noted for the founder. True if somebody else was first."""
    if rec.claimant_user_id is None:
        rec.claimant_user_id, rec.claimed_at = user.id, svc.utcnow()
    elif rec.claimant_user_id != user.id:
        note_person(st, user)
        return True
    return False


async def claim(db: AsyncSession, token: str, user: User) -> dict:
    """"This is my café": ask for the dashboard of a café that was published before its owner ever signed in. The founder decides."""
    cafe, rec, st = await _load(db, token, lock=True)
    if await _is_staff(db, user):
        raise ValidationException(message="You're signed in as KHEL-O team. The owner has to do this from their own account.", error_code="STAFF_CANT_CLAIM")
    if not await can_claim(db, cafe, rec):
        raise ConflictException(message="This café already has an owner on KHEL-O. If that's wrong, message us on WhatsApp.", error_code="ALREADY_CLAIMED")
    await _apply_as_owner(db, cafe, rec, st, user)
    st["claimAskedAt"] = st.get("claimAskedAt") or svc.utcnow().isoformat()
    _put_state(rec, st)
    await db.commit()
    from app.services.admin_alerts import alert_admins
    await alert_admins(db, f"{cafe.name}: owner wants their dashboard", f"{user.full_name or 'Someone'} ({user.email}) says this is their café. Check it's really them, then give them the dashboard.",
                       f"/admin/acquisition/cafes/{cafe.id}", dedupe=f"claim-{rec.id}-{user.id}")
    return {"claimed": True}


async def submit(db: AsyncSession, token: str, raw: dict, consent: bool, user: Optional[User] = None, replies: Optional[dict] = None) -> dict:
    if not consent:
        raise ValidationException(message="Please tick the box to say the details are correct.", error_code="FORM_CONSENT")
    cafe, rec, st = await _load(db, token, lock=True)
    _must_be_open(cafe, rec)
    replies = {str(k): str(v).strip()[:300] for k, v in list((replies or {}).items())[:20] if str(v or "").strip()}
    tiers = await svc.live_tiers(db, cafe.id)
    eff = svc.effective_listing(cafe, tiers, rec.draft or {})
    was_changes = rec.review_state == "changes_requested"
    if was_changes and svc.owner_turn_done(rec) != "fixed":
        # "Fixed" has to mean fixed: check each thing we asked for before it goes back to the founder.
        now_a, before = _clean(raw, cafe), st.get("before")
        before = _clean(before, cafe) if before else None
        after_eff = svc.effective_listing(cafe, tiers, svc.merge_draft(rec.draft or {}, to_draft_patch(now_a, rec.draft or {}, eff, now_a.get("ownerName"))))
        left = not_fixed(rec, before, now_a, {*missing(before or {}), *_gaps(eff, rec)}, {*missing(now_a), *_gaps(after_eff, rec)}, replies)
        if left:
            st.update({"answers": now_a, "savedAt": svc.utcnow().isoformat()})
            _put_state(rec, st)
            await db.commit()
            raise ValidationException(message="Not done yet: " + "; ".join((n["message"] or "").removeprefix(ASK).rstrip(".") for n in left) + ". Change it, or tell us why you can't.",
                                      error_code="FIXES_LEFT", details=[{"id": n["id"], "step": n["step"], "message": n["message"]} for n in left])
    if user is None:
        # Keep what they typed, then ask them to sign in: nothing is lost and the café gets a real owner to lock in.
        st["answers"] = _clean(raw, cafe)
        st["savedAt"] = svc.utcnow().isoformat()
        _put_state(rec, st)
        await db.commit()
        raise AuthException(message="Sign in to send this to KHEL-O. Your answers are saved.", error_code="SIGN_IN_TO_SUBMIT")
    a = _clean(raw, cafe, strict=True)
    name = svc.display(cafe, rec)[0]
    second: Optional[str] = None
    if not await _is_staff(db, user):          # an intern or admin filling it for the owner is not the owner
        if await _apply_as_owner(db, cafe, rec, st, user):
            second = user.email
    patch = to_draft_patch(a, rec.draft or {}, eff, a.get("ownerName"))
    rec.draft = svc.merge_draft(rec.draft or {}, patch)
    rec.draft_version += 1
    if a.get("ownerName") and not cafe.lead_owner_name:
        cafe.lead_owner_name = a["ownerName"]
    if a.get("whatsapp") and not cafe.lead_owner_phone:
        cafe.lead_owner_phone = a["whatsapp"]
    if a.get("instagram") and not cafe.lead_instagram:
        cafe.lead_instagram = a["instagram"]
    if a.get("notes"):
        note_line = "Owner (details form): " + a["notes"]
        cafe.lead_notes = "\n".join(x for x in (cafe.lead_notes, note_line) if x)[:4000]
    now = svc.utcnow()
    skipped = missing(a)
    # "sent" is what the founder looks at; "answers" keeps moving while the owner types.
    st.update({"answers": a, "sent": a, "savedAt": now.isoformat(), "submittedAt": now.isoformat(), "submitCount": int(st.get("submitCount") or 0) + 1,
               "ownerName": a.get("ownerName"), "skipped": skipped})
    if was_changes:
        st["fixedAt"] = now.isoformat()
        rec.review_notes = [{**n, "ownerReply": replies[n["id"]]} if not n.get("resolved") and replies.get(n.get("id")) else n for n in (rec.review_notes or [])]
    _put_state(rec, st)
    if rec.review_state in ("published", "approved"):
        rec.review_state = "none"
    # A task in the intern's Follow-ups: check and send to the founder.
    note = ("The owner fixed what the founder asked. Your founder can see it now. Check it too." if was_changes
            else "The owner filled the details form. Your founder can see it now. Check it and fill anything missing.") + (f" They skipped: {', '.join(skipped)}." if skipped else "")
    open_same = (await db.execute(select(AcquisitionTask).where(AcquisitionTask.cafe_id == cafe.id, AcquisitionTask.status == "open",
                                                                 or_(AcquisitionTask.kind.in_(("promised_info", "nudge_owner", "fix_changes")), AcquisitionTask.note.like("The owner filled the details form.%"))))).scalars().all()
    for t in open_same:
        t.status, t.completed_at = "done", now
    if not was_changes:                 # a fix goes back to the founder: nothing left for the intern to do
        db.add(AcquisitionTask(cafe_id=cafe.id, assigned_to=rec.assigned_to, kind="other", due_at=now, note=note[:500]))
    await svc.recompute(db, cafe, rec, tiers)
    await db.commit()
    key = f"form-sub-{rec.id}-{st['submitCount']}"
    title = f"{name} fixed it" if was_changes else f"{name} filled the details form"
    await _tell_intern(db, cafe, rec, title, note, key, gaps=bool(skipped))
    from app.services.admin_alerts import alert_admins
    # The founder hears about it straight away; checking it no longer waits for the intern.
    await alert_admins(db, title if was_changes else f"{name} sent their café details",
                       ("Check the change and publish." if was_changes else "Check it, ask for changes, or publish.") + (f" They skipped: {', '.join(skipped)}." if skipped else "")
                       + ("" if rec.assigned_to else " No intern yet."), f"/admin/acquisition/cafes/{cafe.id}", dedupe=f"{key}-admin")
    if second:
        await alert_admins(db, f"Two people applied for {name}", f"{second} also sent the form. Check who runs the café before approving.",
                           f"/admin/acquisition/cafes/{cafe.id}", dedupe=f"form-2nd-{rec.id}-{second}")
    return {"submittedAt": st["submittedAt"], "skipped": skipped, "claimed": rec.claimant_user_id == user.id, "secondPerson": bool(second)}


async def _tell_intern(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, title: str, body: str, key: str, gaps: bool = False) -> None:
    """Bell + push to the intern who owns the café. Never raises."""
    if rec.assigned_to:
        from app.services.onboarding_notify import tell
        await tell(db, [rec.assigned_to], title, body, f"/intern/owners#{cafe.id}" if gaps else f"/intern/cafes/{cafe.id}", key)


def _gaps(eff: dict, rec: AcquisitionRecord) -> set:
    """What the listing itself still lacks, in the same words the founder's checklist uses."""
    from app.services import acquisition_readiness as rd
    return {m["label"] for m in rd.evaluate(eff, set(), {"research": rec.research, "interest": rec.interest})["missing"]}


def owner_link(cafe: Cafe, rec: AcquisitionRecord) -> Optional[str]:
    """The café's details link (path only), or None if no link was ever made."""
    st = _state(rec)
    return f"/details/{make_token(cafe.id, st['nonce'])}" if st.get("nonce") else None
