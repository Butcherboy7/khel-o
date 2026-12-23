"""Publish an intern's staged draft onto the real café, in one transaction.

Reuses the platform's own rules: console labels come from derive_tier_display, schema checks from HardwareTierCreate
(length/package rules, co-op rules), taxonomy checks from app.core.taxonomy. Nothing is deleted: setups the draft no
longer has are switched off, exactly like the Booking soon setups editor.
"""
import uuid
from datetime import datetime, time, timezone
from typing import Any, Optional

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.owner_intros import normalise_phone
from app.config import settings
from app.core import taxonomy
from app.core.exceptions import BaseAppException, ValidationException
from app.models.cafe import Cafe
from app.models.hardware_tier import HardwareTier, PlatformType
from app.schemas.hardware_tier import HardwareTierCreate
from app.services import acquisition_service as svc
from app.services.acquisition_readiness import TEAM_ONLY_PHOTO, photo_ok
from app.services.platform_derivation import derive_tier_display

PLACEHOLDER_PHONE = "0000000000"
_PLATFORM_FOR = {
    "ps5": (PlatformType.PLAYSTATION, "PS5"), "ps5_slim": (PlatformType.PLAYSTATION, "PS5 Slim"), "ps5_pro": (PlatformType.PLAYSTATION, "PS5 Pro"),
    "ps4": (PlatformType.PLAYSTATION, "PS4"), "ps4_pro": (PlatformType.PLAYSTATION, "PS4 Pro"),
    "xbox_series_x": (PlatformType.XBOX, "Series X"), "xbox_series_s": (PlatformType.XBOX, "Series S"), "xbox_one": (PlatformType.XBOX, "One S"),
    "nintendo": (PlatformType.NINTENDO, "Switch"), "other_console": (PlatformType.OTHER, "Other console"),
}
_PHOTO_CAT = {"exterior": "exterior", "interior": "ambience", "pc": "equipment", "playstation": "equipment", "xbox": "equipment",
              "vr": "equipment", "racing": "equipment", "other_activity": "equipment", "food": "ambience", "other": "seating"}
_PC_SPEC_KEYS = ("cpu", "gpu", "ram", "storage", "monitor", "keyboard", "mouse", "headset", "chair", "peripherals")
_GAME_FLAGS = (("gta6", ("gta 6", "gta6", "gta vi")), ("gta5", ("gta 5", "gta5", "gta v")), ("valorant", ("valorant",)))


def _fail(msg: str) -> None:
    raise ValidationException(message=msg, error_code="PUBLISH_INVALID")


def _hm(s: str) -> time:
    h, m = (int(x) for x in s.split(":"))
    return time(h, m)


def _packages(pkgs: list) -> dict[str, float]:
    return {str(int(p["minutes"])): float(p["amount"]) for p in sorted(pkgs or [], key=lambda x: int(x["minutes"]))}


def _longest(lengths: dict[str, float]) -> Optional[int]:
    """A package longer than the default longest booking (8 h) raises the setup's longest booking to match it."""
    top = max((int(k) for k in lengths), default=0)
    return top if top > 480 else None


def _short_prices(f: dict, short: Optional[dict], coop30: Optional[float]) -> None:
    """15 / 30 minute prices (and the 2-player 30-minute price). Only set when the owner gave one, so a live price is never erased."""
    short = short or {}
    p15, p30 = short.get("15"), short.get("30")
    if p15:
        f["price_15m"] = float(p15)
        f["min_booking_minutes"] = 15
    if p30:
        f["price_30m"] = float(p30)
        f.setdefault("min_booking_minutes", 30)
    if coop30:
        f["coop_price_30m"] = float(coop30)
        f.setdefault("min_booking_minutes", 30)


def gaming_fields(s: dict) -> dict:
    """Draft setup -> HardwareTier column values (also used by the diff and tests)."""
    kind = s["kind"]
    price = s.get("price") or {}
    amount = float(price.get("amount") or 0)
    if amount <= 0 or not price.get("unit"):
        _fail(f"'{s.get('name') or 'A setup'}' needs a price and what it is for (per PC/console or per player).")
    qty = int(s.get("quantity") or 1)
    players = int(s.get("playersPerSetup") or 1)
    coop = kind != "pc" and players > 1
    extra = amount if (coop and price.get("unit") == "per_person_hour") else 0.0
    c = s.get("coop") or {}
    if kind != "pc" and c:
        # The owner said how friends sharing one console are charged: same price, each pays, or an extra per player.
        coop, players = True, int(c.get("maxPlayers") or players or 2)
        extra = amount if c.get("mode") == "each" else (float(c.get("extra") or 0) if c.get("mode") == "extra" else 0.0)
    f: dict[str, Any] = {"total_seats": qty, "app_bookable_seats": qty, "active_seats_count": qty, "reserved_walkin_seats": 0,
                         "price_per_hour": amount, "tier_type": "gaming", "activity_kind": None, "taxonomy_key": None, "attributes": {},
                         "coop_enabled": coop, "coop_max_players": players if coop else 2, "coop_extra_player_price": extra,
                         "is_room": bool(s.get("isRoom")) and kind == "pc", "length_prices": _packages(s.get("packages")),
                         "refresh_rate_hz": s.get("refreshRateHz") if kind == "pc" else None}
    f["max_booking_minutes"] = _longest(f["length_prices"])
    if s.get("gamePrices") is not None:                          # not asked = leave a live game price alone
        from app.services.pricing_service import clean_game_prices
        try:
            f["game_prices"] = clean_game_prices(s["gamePrices"])
        except ValueError as e:
            _fail(str(e))
    _short_prices(f, s.get("shortPrices"), (c or {}).get("price30") if coop else None)
    if kind == "pc":
        specs = {k: str(v) for k, v in (s.get("specs") or {}).items() if k in _PC_SPEC_KEYS and v}
        f.update(platform=PlatformType.PC, model=None, specs=specs, name=(s.get("name") or "").strip() or ((specs.get("gpu") or "Gaming") + " PCs"))
    else:
        plat, model = _PLATFORM_FOR[kind]
        from app.services.owner_form import MODELS
        exact = next((m for g in MODELS.values() for k, m in g.items() if k == (s.get("specs") or {}).get("consoleModel") and m[0] == kind), None)
        model = exact[1] if exact else model                    # the exact console the owner picked (PS4 Slim, One X, Switch OLED…)
        specs, suggested = derive_tier_display(plat, model, False) if plat != PlatformType.OTHER else ({"other": model}, model)
        extra_specs = {k: str(v) for k, v in (s.get("specs") or {}).items() if k in ("controllers",) and v}
        if s.get("controllers") is not None:
            extra_specs["controllers"] = str(s["controllers"])
        if s.get("screen"):
            extra_specs["screen"] = str(s["screen"])
        f.update(platform=plat, model=model, specs={**specs, **extra_specs}, name=(s.get("name") or "").strip() or suggested)
    if f["is_room"]:
        f["coop_enabled"] = True
    return f


WHOLE_UNIT = {"bowling", "snooker", "pool", "billiards", "carom", "air-hockey", "foosball", "table-tennis", "carrom"}


def activity_fields(a: dict) -> dict:
    key = a.get("taxonomyKey")
    tkey = None if key in (None, "", "custom") else taxonomy.validate_key(key)
    node = (taxonomy.node(tkey) or {}).get("activity") if tkey else None
    label = (node or {}).get("label") or (a.get("customName") or "").strip()
    if not label:
        _fail("Give the activity a name.")
    price = a.get("price") or {}
    amount = float(price.get("amount") or 0)
    if amount <= 0 or not price.get("unit"):
        _fail(f"'{label}' needs a price and what it is for.")
    # A table or lane is booked whole, by the hour. A per-person or per-game figure would charge a group for one person.
    if (tkey or "").split(".")[0] in WHOLE_UNIT and price["unit"] not in ("per_hour", "per_setup_hour"):
        _fail(f"{label}: bookings are for the whole {'lane' if tkey == 'bowling' else 'table'} by the hour. Add that price instead of the per-person or per-game one.")
    attrs = taxonomy.validate_attributes(tkey, a.get("attributes") or {}) if tkey else {}
    missing = taxonomy.missing_required(tkey, attrs) if tkey else []
    if missing:
        _fail(f"{label}: please fill in {', '.join(missing)}.")
    qty = int(a.get("quantity") or 1)
    out = {"name": (a.get("customName") or label).strip()[:100], "total_seats": qty, "app_bookable_seats": qty, "active_seats_count": qty,
            "reserved_walkin_seats": 0, "price_per_hour": amount, "tier_type": "activity", "activity_kind": label[:50],
            "taxonomy_key": tkey, "attributes": attrs, "platform": None, "model": None, "specs": {}, "coop_enabled": False,
            "coop_max_players": 2, "coop_extra_player_price": 0.0, "is_room": False, "refresh_rate_hz": None,
            "length_prices": _packages(a.get("packages")), "max_booking_minutes": _longest(_packages(a.get("packages")))}
    _short_prices(out, a.get("shortPrices"), None)
    return out


def validate_with_schema(f: dict) -> None:
    """Run the platform's own HardwareTierCreate validators over the values we are about to write."""
    try:
        HardwareTierCreate(
            name=f["name"], specs=f["specs"], total_seats=f["total_seats"], app_bookable_seats=f["app_bookable_seats"],
            price_per_hour=f["price_per_hour"], platform=f["platform"], model=f["model"], tier_type=f["tier_type"],
            activity_kind=f["activity_kind"], taxonomy_key=f["taxonomy_key"], attributes=f["attributes"], coop_enabled=f["coop_enabled"],
            coop_max_players=f["coop_max_players"], coop_extra_player_price=f["coop_extra_player_price"], is_room=f["is_room"],
            refresh_rate_hz=f["refresh_rate_hz"], is_custom_model=False,
            length_prices={int(k): v for k, v in f["length_prices"].items()}, max_booking_minutes=f.get("max_booking_minutes"),
            min_booking_minutes=f.get("min_booking_minutes", 60), price_15m=f.get("price_15m"), price_30m=f.get("price_30m"),
            coop_price_30m=f.get("coop_price_30m"), game_prices=f.get("game_prices") or {})
    except ValidationError as e:
        err = e.errors()[0]
        _fail(f"'{f['name']}': {err.get('msg', 'something looks wrong')}".replace("Value error, ", ""))


def _apply(t: HardwareTier, f: dict) -> None:
    for k, v in f.items():
        if k == "min_booking_minutes":
            t.min_booking_minutes = min(int(t.min_booking_minutes or 60), int(v))      # never make a shorter booking impossible
            continue
        if k == "max_booking_minutes" and v is None:
            # keep the setup's own longest booking, unless a package is now longer than it
            top = max((int(m) for m in (f.get("length_prices") or {})), default=0)
            if t.max_booking_minutes and top > t.max_booking_minutes:
                t.max_booking_minutes = top
            continue
        if k == "max_booking_minutes" and t.max_booking_minutes and t.max_booking_minutes > v:
            continue  # never shorten a longest booking the café already allows
        setattr(t, k, v)
    t.is_active = True


def _game_flags(games: list[str]) -> dict[str, str]:
    out = {}
    for g in games:
        low = g.lower()
        for flag, needles in _GAME_FLAGS:
            if any(n in low for n in needles):
                out[flag] = "yes"
    return out


async def publish(db: AsyncSession, cafe: Cafe, rec, admin, exclude_photo_urls: list[str]) -> dict:
    """Apply rec.draft to the café. The caller holds the row lock, checks the version, and commits."""
    draft = rec.draft or {}
    now = datetime.now(timezone.utc)
    exclude = set(exclude_photo_urls or [])
    summary: list[str] = []

    # --- profile
    p = draft.get("profile") or {}
    for src, col in (("name", "name"), ("addressLine1", "address_line1"), ("area", "address_line2"), ("city", "city"), ("state", "state"),
                     ("pincode", "pincode"), ("googleMapsUrl", "google_maps_url"), ("description", "description")):
        if p.get(src):
            setattr(cafe, col, p[src])
    if p.get("phone"):
        try:
            cafe.phone_number = normalise_phone(p["phone"])
        except ValueError:
            _fail("The café phone number isn't valid.")
    if p.get("website"):
        cafe.lead_website = p["website"]
    if p.get("instagram"):
        cafe.lead_instagram = p["instagram"]
        cafe.social_links = {**(cafe.social_links or {}), "instagram": p["instagram"]}
    if p.get("amenities") is not None:
        cafe.amenities = list(p["amenities"])
    if p.get("open24h"):
        cafe.opening_time, cafe.closing_time = time(0, 0), time(0, 0)
    elif p.get("openingTime") and p.get("closingTime"):
        cafe.opening_time, cafe.closing_time = _hm(p["openingTime"]), _hm(p["closingTime"])
    elif bool(p.get("openingTime")) != bool(p.get("closingTime")):
        _fail("Give both the opening and the closing time.")
    if p:
        summary.append("profile")
    if draft.get("timePrices") is not None:
        tp = draft["timePrices"] or {}
        cafe.time_prices = tp if (tp.get("types") and tp.get("slots")) else None
        summary.append("time prices")

    live = {t.id: t for t in await svc.live_tiers(db, cafe.id)}
    keep: set = set()
    setup_tier: dict[str, HardwareTier] = {}

    # --- gaming setups
    if draft.get("setups") is not None:
        for s in draft["setups"]:
            f = gaming_fields(s)
            validate_with_schema(f)
            t = live.get(uuid.UUID(s["tierId"])) if s.get("tierId") else None
            if s.get("tierId") and (t is None or t.tier_type != "gaming"):
                _fail("One of the setups no longer exists. Reload the café.")
            if t is None:
                t = HardwareTier(cafe_id=cafe.id, name=f["name"], price_per_hour=f["price_per_hour"])
                db.add(t)
            _apply(t, f)
            await db.flush()
            keep.add(t.id)
            setup_tier[s["key"]] = t
        for tid, t in live.items():
            if t.tier_type == "gaming" and tid not in keep:
                t.is_active = False
        summary.append("setups")

    # --- activities
    if draft.get("activities") is not None:
        akeep: set = set()
        for a in draft["activities"]:
            f = activity_fields(a)
            validate_with_schema(f)
            t = live.get(uuid.UUID(a["tierId"])) if a.get("tierId") else None
            if a.get("tierId") and (t is None or t.tier_type != "activity"):
                _fail("One of the activities no longer exists. Reload the café.")
            if t is None:
                t = HardwareTier(cafe_id=cafe.id, name=f["name"], price_per_hour=f["price_per_hour"])
                db.add(t)
            _apply(t, f)
            await db.flush()
            akeep.add(t.id)
        for tid, t in live.items():
            if t.tier_type == "activity" and tid not in akeep:
                t.is_active = False
        summary.append("activities")

    # --- games
    if draft.get("setups"):
        by_plat: dict[str, list[str]] = {}
        for s in draft["setups"]:
            plat = (_PLATFORM_FOR.get(s["kind"], (PlatformType.PC, ""))[0] if s["kind"] != "pc" else PlatformType.PC).value
            for g in s.get("games") or []:
                if g not in by_plat.setdefault(plat, []):
                    by_plat[plat].append(g)
        if by_plat:
            cafe.supported_games = {**(cafe.supported_games or {}), **by_plat}
            flags = _game_flags([g for gl in by_plat.values() for g in gl])
            cafe.lead_games = {**(cafe.lead_games or {}), **flags}

    # --- photos
    published_photos = 0
    if draft.get("photos") is not None:
        existing = {svc.photo_url(x): x for x in (cafe.photos if isinstance(cafe.photos, list) else []) if svc.photo_url(x)}
        ordered = sorted([x for x in draft["photos"] if photo_ok(x) and x["url"] not in exclude],
                         key=lambda x: (not x.get("cover"), x.get("order", 0)))
        photos = []
        for x in ordered:
            photos.append(existing.get(x["url"]) or {"url": x["url"], "category": _PHOTO_CAT.get(x.get("category"), "seating")})
        cafe.photos = photos[: settings.CAFE_PHOTO_MAX_COUNT]
        published_photos = len(cafe.photos)
        for key, t in setup_tier.items():
            t.photos = [x["url"] for x in ordered if x.get("setupKey") == key][:8]
        added = {x["url"] for x in ordered}
        log = []
        for m in rec.media_log or []:
            log.append({**m, "publishedAt": now.isoformat()} if m.get("url") in added and not m.get("publishedAt") else m)
        rec.media_log = log
        summary.append("photos")

    # --- stamps
    conf = (draft.get("ownerConfirmed") or {}).get("what") or []
    if "inventory" in conf:
        cafe.lead_rigs_confirmed_at = now
    if not cafe.is_active:
        cafe.is_active = True
    rec.review_state = "published"
    rec.published_at = now
    rec.reviewed_at = now
    rec.reviewed_by = admin.id
    rec.review_notes = [{**n, "resolved": True} for n in (rec.review_notes or [])]
    # applied sections are now live: clear them so a later edit starts from what is live
    rec.draft = {k: v for k, v in draft.items() if k in ("pricingExtras", "ownerConfirmed", "timePrices", "ownerContact")}
    rec.draft_version += 1
    return {"sections": summary, "photos": published_photos}


# ------------------------------------------------------------------ the "what will change" list for the admin
def _price_text(price: dict, packages: list) -> str:
    unit = {"per_setup_hour": "per PC/console per hour", "per_person_hour": "per player per hour", "per_hour": "per hour",
            "per_session": "per session", "per_game": "per game", "per_person_session": "per person per session"}.get((price or {}).get("unit"), "unit missing")
    amt = (price or {}).get("amount")
    txt = f"₹{amt:g} {unit}" if amt else "no price"
    for p in packages or []:
        txt += f", {p['minutes'] / 60:g} hr for ₹{p['amount']:g}"
    return txt


def build_diff(cafe: Cafe, tiers: list[HardwareTier], draft: dict) -> list[dict]:
    out: list[dict] = []
    live = svc.live_profile(cafe)
    labels = {"name": "Name", "addressLine1": "Address", "area": "Area", "city": "City", "state": "State", "pincode": "PIN code",
              "googleMapsUrl": "Maps link", "phone": "Phone", "website": "Website", "instagram": "Instagram", "description": "About",
              "openingTime": "Opens", "closingTime": "Closes", "amenities": "Amenities"}
    for k, v in (draft.get("profile") or {}).items():
        if k in ("alt_phone", "altPhone", "whatsapp", "weeklyOff", "email"):
            out.append({"section": "profile", "kind": "note", "text": f"{k}: {v} (saved for the founder, not shown to players)"})
        elif k == "open24h":
            if v:
                out.append({"section": "profile", "kind": "change", "text": "Open 24 hours"})
        elif v not in (None, "") and live.get(k) != v and k in labels:
            out.append({"section": "profile", "kind": "change", "text": f"{labels[k]}: {live.get(k) or '(empty)'} → {v}"})
    by_id = {str(t.id): t for t in tiers}
    if draft.get("setups") is not None:
        seen = set()
        for s in draft["setups"]:
            seen.add(s.get("tierId"))
            t = by_id.get(s.get("tierId") or "")
            line = f"{s['quantity']} × {s.get('name') or s['kind']} @ {_price_text(s.get('price'), s.get('packages'))}"
            if t is None:
                out.append({"section": "inventory", "kind": "add", "text": f"New setup: {line}"})
            else:
                out.append({"section": "inventory", "kind": "change", "text": f"Setup: {line}"})
        for t in tiers:
            if t.tier_type == "gaming" and str(t.id) not in seen:
                out.append({"section": "inventory", "kind": "remove", "text": f"Will be switched off: '{t.name}' ({t.total_seats} seats)"})
    if draft.get("activities") is not None:
        seen = set()
        for a in draft["activities"]:
            seen.add(a.get("tierId"))
            label = ((taxonomy.node(a.get("taxonomyKey")) or {}).get("activity") or {}).get("label") or a.get("customName") or "Activity"
            line = f"{a['quantity']} × {label} @ {_price_text(a.get('price'), a.get('packages'))}"
            out.append({"section": "inventory", "kind": "add" if not a.get("tierId") else "change", "text": ("New activity: " if not a.get("tierId") else "Activity: ") + line})
        for t in tiers:
            if t.tier_type == "activity" and str(t.id) not in seen:
                out.append({"section": "inventory", "kind": "remove", "text": f"Will be switched off: '{t.name}'"})
    if draft.get("photos") is not None:
        ok = [p for p in draft["photos"] if photo_ok(p)]
        menus = sum(p.get("category") == TEAM_ONLY_PHOTO for p in draft["photos"])
        pend = len(draft["photos"]) - len(ok) - menus
        out.append({"section": "photos", "kind": "change", "text": f"{len(ok)} photos will be shown" + (f"; {pend} held back (permission not confirmed or source not chosen)" if pend else "") + ("; price menu kept for the team only" if menus else "")})
    extras = draft.get("pricingExtras") or {}
    words = {"offPeak": "Happy hours", "weekend": "Weekend", "dayPass": "Packages", "groupOffers": "Groups", "memberships": "Memberships",
             "peak": "Peak", "taxesIncluded": "Tax included"}
    for k, v in extras.items():
        if v and v != "unknown":
            out.append({"section": "pricing", "kind": "note", "text": f"{words.get(k, k)}: {v} (make it an offer if you want players to get it)"})
    for row in (draft.get("setups") or []) + (draft.get("activities") or []):
        if (row.get("notes") or "").startswith("Owner form:"):
            out.append({"section": "pricing", "kind": "note", "text": f"{row.get('name') or row.get('customName') or row.get('taxonomyKey')}: {row['notes'][12:]}"})
    return out
