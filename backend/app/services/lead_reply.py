"""The WhatsApp reply to a player who asked for a café that isn't on KHEL-O yet.

Says so plainly, names up to two cafés they can book right now with the setup they asked for (nearest first when
we know where both are), and asks which area they're in. Free times are not promised: the café page shows those.
"""
import re
from datetime import date, time
from typing import Optional
from urllib.parse import quote

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.demo import DEMO_SLUG_PREFIX
from app.core.localities import LOCALITIES, km_between
from app.models.cafe import Cafe, VerificationStatus
from app.models.hardware_tier import HardwareTier

MAX_OPTIONS = 2
WHAT = {"pc": "a gaming PC", "ps5": "a PS5", "xbox": "an Xbox", "vr": "VR"}
# Spellings on live cafés that aren't an area name we already have a centre for.
ALSO = {"Hyderabad": [("Chikadpally", 17.4025, 78.4970), ("Chikkadpally", 17.4025, 78.4970), ("KPHB", 17.4938, 78.4018)]}


def place(cafe: Cafe) -> Optional[tuple[float, float]]:
    """The café's pin, else the middle of the area its address names."""
    if cafe.latitude is not None and cafe.longitude is not None:
        return float(cafe.latitude), float(cafe.longitude)
    city = (cafe.city or "").strip().title()
    names = [(n.split(" / ")[0], la, lo) for n, la, lo in LOCALITIES.get(city, [])] + ALSO.get(city, [])
    for text in (cafe.address_line2, cafe.address_line1):
        for name, la, lo in names:
            if text and re.search(rf"\b{re.escape(name)}\b", text, re.I):
                return la, lo
    return None


def _kind(t: HardwareTier) -> str:
    plat = t.platform.value if t.platform else ""
    if plat != "playstation":
        return plat
    words = " ".join(str(x) for x in (t.name, t.model, (t.specs or {}).get("console")) if x).lower()
    return "ps4" if re.search(r"ps-?4|playstation 4", words) else "ps5"


def _open_at(cafe: Cafe, start: time) -> bool:
    o, c = cafe.opening_time, cafe.closing_time
    if o is None or c is None or o == c:
        return True
    return o <= start < c if o < c else (start >= o or start < c)


async def bookable(db: AsyncSession, cities: set) -> list[tuple[Cafe, set]]:
    """Live cafés in these cities that take bookings today, each with the kinds of setup it has. No demo cafés."""
    if not cities:
        return []
    rows = (await db.execute(select(Cafe, HardwareTier).join(HardwareTier, HardwareTier.cafe_id == Cafe.id).where(
        Cafe.is_active.is_(True), Cafe.is_lead_listing.is_(False), Cafe.verification_status == VerificationStatus.VERIFIED,
        Cafe.bookings_paused.is_(False), Cafe.is_emergency_mode.is_(False),
        HardwareTier.is_active.is_(True), HardwareTier.tier_type == "gaming", HardwareTier.app_bookable_seats > 0))).all()
    want = {(c or "").strip().lower() for c in cities}
    out: dict = {}
    for cafe, tier in rows:
        if (cafe.city or "").strip().lower() in want and not (cafe.slug or "").startswith(DEMO_SLUG_PREFIX):
            out.setdefault(cafe.id, (cafe, set()))[1].add(_kind(tier))
    return list(out.values())


def options(asked: Cafe, pref: str, start: time, live: list[tuple[Cafe, set]]) -> list[dict]:
    here = place(asked)
    found = []
    for cafe, kinds in live:
        if (cafe.city or "").strip().lower() != (asked.city or "").strip().lower() or not _open_at(cafe, start):
            continue
        if pref in ("pc", "ps5", "xbox") and pref not in kinds or pref == "vr":
            continue
        there = place(cafe)
        found.append((km_between(*here, *there) if here and there else 9999.0, cafe.name, cafe))
    found.sort(key=lambda x: x[:2])
    return [{"id": str(c.id), "name": c.name, "area": c.address_line2, "path": f"/cafe/{c.slug or c.id}"} for _, _, c in found[:MAX_OPTIONS]]


def _clock(t: time) -> str:
    return f"{t.hour % 12 or 12}{f':{t.minute:02d}' if t.minute else ''} {'AM' if t.hour < 12 else 'PM'}"


def message(first_name: str, cafe: Cafe, pref: str, day: date, start: time, picks: list[dict], opens_soon: bool = False) -> str:
    what = WHAT.get(pref, "a slot")
    why = "Booking isn't open there yet" if opens_soon else "That café hasn't joined KHEL-O yet"
    lines = [f"Hi{f' {first_name}' if first_name else ''}, this is Abdullah from KHEL-O. You asked for {what} at {cafe.name} "
             f"for {day:%a} {day.day} {day:%b}, {_clock(start)}.", "", f"{why}, so I can't book it for you."]
    if picks:
        base = settings.FRONTEND_URL.rstrip("/")
        lines += ["", f"You can book {what if pref != 'any' else 'online'} here instead:"]
        for p in picks:
            area = f", {p['area']}" if p["area"] and p["area"].lower() not in p["name"].lower() else ""
            lines.append(f"• {p['name']}{area}: {base}{p['path']}")
    lines += ["", "Which area are you in? I'll look for the closest one for you."]
    return "\n".join(lines)


def whatsapp_url(phone: Optional[str], text: str) -> Optional[str]:
    d = re.sub(r"\D", "", phone or "")
    return f"https://wa.me/91{d[-10:]}?text={quote(text)}" if len(d) >= 10 else None
