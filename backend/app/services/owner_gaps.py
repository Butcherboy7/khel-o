"""What a café's owner has told us and what is still missing, for the intern who asks them and the founder who checks it.

Everything here only reads. `state` says where the owner is in one word, `need` is exactly what to ask for next, and
`rows` is the whole form in plain lines: what they gave, and what is missing in each part.
"""
from __future__ import annotations

from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.acquisition import AcquisitionRecord
from app.models.cafe import Cafe
from app.services import acquisition_readiness as rd
from app.services import acquisition_service as svc
from app.services import owner_form as of

# Checks that are about our own process, not something to ask the owner for.
_NOT_FOR_OWNER = {"spoke", "owner_spoke", "owner_confirmed", "cover"}
_SAME_AS_SKIPPED = {"hours": "Opening hours", "maps": "Google Maps link"}
_ROWS = (("have", "What they have"), ("prices", "Prices"), ("hours", "Opening hours"), ("photos", "Photos"), ("menu", "Price menu photo"),
         ("place", "Location"), ("contact", "Contact"), ("other", "Also asked"))


def split_missing(ready: dict, skipped: list[str]) -> tuple[list[str], list[str]]:
    """(must have before publishing, good to have), without saying the same thing twice."""
    must, nice = [], list(skipped)
    for m in ready["missing"]:
        if m["key"] in _NOT_FOR_OWNER or m["level"] == "full":
            continue
        if m["level"] == "basic":
            twin = _SAME_AS_SKIPPED.get(m["key"])
            if twin in nice:
                nice.remove(twin)
            named = [s for s in nice if s.endswith(" price")] if m["key"] == "prices" else []
            if named:                                       # "PlayStation 5 price" says it better than "a price for everything"
                nice = [s for s in nice if s not in named]
                must += named
                continue
            if m["key"] == "prices":                        # name the setups without a price; the check lists them after "on:"
                names = (m.get("hint") or "").partition(" on: ")[2]
                must += [f"{x} price" for x in names.split(", ")] if names else ["Prices"]
                continue
            must.append(m["label"])
        elif m["key"] == "photos" and "Photos" not in nice:
            nice.append(m["label"])
        elif m["key"] == "gpu" and not any("graphics card" in s for s in nice):
            nice.append(m["label"])
        elif m["key"] == "console_model" and not any("which model" in s for s in nice):
            nice.append(m["label"])
    return must, nice


def row_of(label: str) -> str:
    """Which part of the form something missing belongs to."""
    s = label.lower()
    if "price menu" in s or "rate card" in s:
        return "menu"
    if "photo" in s:
        return "photos"
    if s in ("opening hours", "opening and closing time"):
        return "hours"
    if any(w in s for w in ("what you have", "which model", "console model", "graphics card", "most players", "racing simulators:", "at least one setup")):
        return "have"
    if any(w in s for w in ("price", "happy hours", "group deal", "membership", "time slots")):
        return "prices"
    if any(w in s for w in ("google maps", "address", "about your caf")) or s == "area":
        return "place"
    if s in ("whatsapp number", "your name", "calling number", "working phone number", "café name"):
        return "contact"
    return "other"


def _known(cafe: Cafe, rec: AcquisitionRecord, eff: dict) -> dict:
    """The listing we already hold (live page + what the intern typed), in the form's shape."""
    a = of._prefill(cafe, rec, eff)
    return {**a, "photos": [{"category": p.get("category")} for p in eff.get("photos") or [] if p.get("category")]}


def skipped(cafe: Cafe, rec: AcquisitionRecord, eff: dict) -> list[str]:
    """What the owner left out, minus what somebody has since filled in for them."""
    answers = of._state(rec).get("answers")
    if not answers:
        return []
    ours = set(of.missing(_known(cafe, rec, eff)))
    plain = ("have", "hours", "photos", "menu", "place", "contact")
    return [m for m in of.missing(answers) if m in ours or not (row_of(m) in plain or (row_of(m) == "prices" and m.endswith(" price") and ":" not in m))]


def _hours(a: dict) -> Optional[str]:
    if a.get("open24h"):
        return "Open 24 hours"
    if not (a.get("openingTime") and a.get("closingTime")):
        return None
    text = f"{of._hm12(a['openingTime'])} to {of._hm12(a['closingTime'])}"
    if of.same_hours(a):
        return f"They wrote {text}. That can’t be right."
    off = a.get("weeklyOff")
    return f"{text}, closed {off}" if off and off != "none" else text


def _price(i: dict) -> Optional[str]:
    if not i.get("price"):
        return None
    return f"{of._short(i)} ₹{i['price']:g}/hr" + (" per player" if i.get("playerMode") == "per_person" else "")


def rows(a: dict, missing: list[str]) -> list[dict]:
    """The form, part by part: {key, label, value (what they gave), missing}. Parts with something missing come first."""
    have = [i for i in a.get("items") or [] if i.get("qty")]
    kinds: dict[str, int] = {}
    for p in a.get("photos") or []:
        if p.get("category") != "price_menu":
            w = of.PHOTO_WORDS.get(p.get("category"), "Other photos").removesuffix(" photos")
            kinds[w] = kinds.get(w, 0) + 1
    menus = sum(p.get("category") == "price_menu" for p in a.get("photos") or [])
    gave = {
        "have": ", ".join(of.setups_summary(a)["lines"]) or None,
        "prices": ", ".join(p for p in map(_price, have) if p) or None,
        "hours": _hours(a),
        "photos": f"{sum(kinds.values())} photos: " + ", ".join(f"{w.lower() if w not in ('PC', 'VR', 'PlayStation', 'Xbox') else w} {n}" for w, n in kinds.items()) if kinds else None,
        "menu": f"{menus} photo{'s' if menus != 1 else ''}" if menus else None,
        "place": ", ".join(dict.fromkeys(x for x in (a.get("address"), a.get("area")) if x)) or ("Google Maps link" if a.get("mapsUrl") else None),
        "contact": ", ".join(x for x in (a.get("ownerName"), a.get("whatsapp")) if x) or None,
    }
    out = [{"key": k, "label": label, "value": gave.get(k), "missing": [m for m in missing if row_of(m) == k]} for k, label in _ROWS]
    out = [r for r in out if r["missing"] or r["key"] != "other"]
    return sorted(out, key=lambda r: not (r["missing"] or not r["value"]))


async def left_to_fix(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, eff: Optional[dict] = None) -> list[dict]:
    """The current request, minus what the owner has already typed in (even if they haven't pressed Send)."""
    asked, st = of.fix_list(rec), of._state(rec)
    answers, before = st.get("answers"), st.get("before")
    if not asked or not answers:
        return asked
    if eff is None:
        eff = svc.effective_listing(cafe, await svc.live_tiers(db, cafe.id), rec.draft or {})
    typed = svc.effective_listing(cafe, [], svc.merge_draft(rec.draft or {}, of.to_draft_patch(answers, rec.draft or {}, eff, answers.get("ownerName"))))
    return of.not_fixed(rec, before, answers, {*of.missing(before or {}), *of._gaps(eff, rec)}, {*of.missing(answers), *of._gaps(typed, rec)}, {})


async def look(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, group: str) -> dict:
    """Everything the intern's screen shows about one café: {state, need, done, rows, extra}."""
    from app.services.acquisition_review import plain_ask
    st = of._state(rec)
    eff = svc.effective_listing(cafe, await svc.live_tiers(db, cafe.id), rec.draft or {})
    answers = st.get("answers") or _known(cafe, rec, eff)
    done: list[str] = []
    if group == "check":
        logs = {l.kind for l in await svc.recent_logs(db, cafe.id)}
        must, nice = split_missing(rd.evaluate(eff, logs, {"research": rec.research, "interest": rec.interest}), skipped(cafe, rec, eff))
        told = {plain_ask(n["message"] or "") for n in of.asked_list(rec) if n.get("reply")}        # they said why they can't: don't ask again
        need, state = [m for m in [*must, *nice] if m not in told], "sent_gaps"
        extra: list[str] = []
    elif group == "fixing":
        left = await left_to_fix(db, cafe, rec, eff)
        need = [plain_ask(n["message"]) for n in left if n.get("message")]
        done = [m for n in of.asked_list(rec) if n.get("message") and (m := plain_ask(n["message"])) not in need]
        state = "fix" if need else "press_send"
        extra = [m for m in (skipped(cafe, rec, eff) if st.get("answers") else []) if m not in need and m not in done]
    else:
        need, extra = of.missing(answers), []
        state = "send_form" if group == "send_form" else "started" if st.get("savedAt") else "opened" if st.get("openedAt") else "not_opened"
    return {"state": state, "need": need, "done": done, "extra": extra, "rows": rows(answers, need)}
