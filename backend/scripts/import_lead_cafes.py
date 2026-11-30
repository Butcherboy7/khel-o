"""
Import researched gaming cafés (backend/data/lead_cafes/*.json, see SCHEMA.md there) as "Booking soon" lead listings.

Safe by default: a DRY RUN that prints what would be created and what is skipped. Nothing is written without --apply.
  python -m scripts.import_lead_cafes                       # dry run, all regions
  python -m scripts.import_lead_cafes --apply               # write them
  python -m scripts.import_lead_cafes --region mumbai --apply
  python -m scripts.import_lead_cafes --include-unclear     # also import status=unclear (default skips them)

Rules:
  * status closed / unclear are skipped. open_verified and open_unverified are imported.
  * A café already listed (same name in the same city, case-insensitive, or same Instagram handle) is skipped,
    never changed, so re-running is safe and the existing Booking soon cafés are left alone.
  * No rigs are created: web research is not "confirmed by phone". The researched rigs/prices go into the
    admin-only notes; the founder confirms them on the call and then adds the setups.
  * Each café gets a placeholder owner login (@khel-o.com) like the other lead listings. No password is printed;
    use the admin Booking soon page "owner login" when a café says yes.
"""
import argparse
import asyncio
import json
import re
import secrets
import string
import sys
import uuid
from datetime import time
from pathlib import Path
from urllib.parse import quote_plus

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import func, select  # noqa: E402

from app.core.security import get_password_hash  # noqa: E402
from app.database import AsyncSessionLocal  # noqa: E402
from app.models.cafe import Cafe, VerificationStatus  # noqa: E402
from app.models.user import User, UserRole  # noqa: E402
from app.models.user_role import UserRoleMapping  # noqa: E402

DATA_DIR = BACKEND_DIR / "data" / "lead_cafes"
PLACEHOLDER_PHONE = "0000000000"
IMPORT_STATUSES = {"open_verified", "open_unverified"}


def _slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", ".", s.lower()).strip(".")[:60]


def _phone(raw):
    d = re.sub(r"\D", "", raw or "")
    if len(d) == 12 and d.startswith("91"):
        d = d[2:]
    if len(d) == 11 and d.startswith("0"):
        d = d[1:]
    return "+91" + d if len(d) == 10 and d[0] in "6789" else None


def _hhmm(v):
    try:
        h, m = str(v).split(":")[:2]
        return time(int(h) % 24, int(m))
    except (ValueError, TypeError):
        return None


def _notes(e: dict) -> str:
    bits = []
    r = e.get("rigs") or {}
    pcs = ", ".join(f"{p.get('count') or '?'}x {p.get('gpu') or 'PC'}" for p in (r.get("pcs") or []))
    consoles = ", ".join(f"{r[k]} {k.upper()}" for k in ("ps5", "ps4", "xbox") if r.get(k))
    if pcs or consoles:
        bits.append("Researched rigs (NOT confirmed): " + "; ".join(x for x in (pcs, consoles) if x))
    lo, hi = e.get("price_per_hour_min"), e.get("price_per_hour_max")
    if lo or hi:
        bits.append(f"Researched price: Rs {lo or '?'}-{hi or '?'}/hr")
    g = e.get("games") or {}
    seen = [f"{k}: {v}" for k, v in g.items() if v and v != "no_info"]
    if seen:
        bits.append("Games per web sources: " + ", ".join(seen))
    bits.append(f"Status: {e.get('status')} ({e.get('status_evidence') or 'no evidence noted'})")
    if e.get("phone_source"):
        bits.append(f"Phone from: {e['phone_source']}")
    if e.get("notes"):
        bits.append(str(e["notes"]))
    return "\n".join(bits)[:3900]


def _load(region: str | None, include_unclear: bool):
    allowed = IMPORT_STATUSES | ({"unclear"} if include_unclear else set())
    out, skipped = [], []
    for f in sorted(DATA_DIR.glob("*.json")):
        if region and f.stem != region:
            continue
        for e in json.loads(f.read_text(encoding="utf-8")):
            (out if e.get("status") in allowed else skipped).append((f.stem, e))
    return out, skipped


async def run(apply: bool, region: str | None, include_unclear: bool) -> None:
    entries, skipped = _load(region, include_unclear)
    print(f"{len(entries)} importable, {len(skipped)} skipped for status (closed/unclear).")
    created = dup = 0
    async with AsyncSessionLocal() as db:
        for reg, e in entries:
            name, city = e["name"].strip(), (e.get("city") or "").strip()
            ig = (e.get("instagram") or "").lstrip("@").strip().lower() or None
            same = (await db.execute(select(Cafe.id).where(func.lower(Cafe.name) == name.lower(), func.lower(Cafe.city) == city.lower()))).first()
            if not same and ig:
                same = (await db.execute(select(Cafe.id).where(func.lower(Cafe.lead_instagram) == ig))).first()
            if same:
                dup += 1
                print(f"  skip (already listed): {name}, {city}")
                continue
            phone = _phone(e.get("phone"))
            maps = e.get("maps_url") or "https://www.google.com/maps/search/?api=1&query=" + quote_plus(f"{name} {e.get('area') or ''} {city}")
            created += 1
            print(f"  {'CREATE' if apply else 'would create'}: {name}, {e.get('area') or ''}, {city}  phone={'yes' if phone else 'no'} ig={ig or '-'}")
            if not apply:
                continue
            email = f"{_slugify(name)}.{_slugify(city)}@khel-o.com"
            if (await db.execute(select(User.id).where(User.email == email))).first():
                email = f"{_slugify(name)}.{_slugify(city)}.{secrets.token_hex(2)}@khel-o.com"
            owner = User(id=uuid.uuid4(), email=email, phone_number=phone or PLACEHOLDER_PHONE,
                         password_hash=get_password_hash("Khelo@" + "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(12))),
                         full_name=name, role=UserRole.CAFE_OWNER, is_active=True)
            db.add(owner)
            db.add(UserRoleMapping(id=uuid.uuid4(), user_id=owner.id, role=UserRole.CAFE_OWNER, cafe_id=None))
            await db.flush()
            db.add(Cafe(
                id=uuid.uuid4(), owner_id=owner.id, name=name,
                address_line1=(e.get("address") or f"{e.get('area') or city}")[:255], address_line2=(e.get("area") or None),
                city=city, state=e.get("state") or "", pincode=(e.get("pincode") or "000000")[:10],
                latitude=e.get("lat"), longitude=e.get("lng"), google_maps_url=maps[:500],
                phone_number=phone or PLACEHOLDER_PHONE, email=email,
                opening_time=_hhmm(e.get("opens")), closing_time=_hhmm(e.get("closes")),
                verification_status=VerificationStatus.VERIFIED, is_active=True, is_lead_listing=True, waitlist_goal=20,
                amenities=[], photos=[], supported_games={}, menu_photos=[], house_rules=[],
                social_links={"instagram": ig} if ig else {},
                lead_status="new", lead_instagram=ig, lead_ig_followers=e.get("ig_followers"), lead_website=e.get("website"),
                lead_notes=_notes(e), lead_sources=e.get("sources") or [], lead_games={},
            ))
        if apply:
            await db.commit()
    print(f"\n{'Created' if apply else 'Would create'} {created}, skipped {dup} already listed."
          + ("" if apply else "  (dry run; add --apply to write)"))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--region")
    ap.add_argument("--include-unclear", action="store_true")
    a = ap.parse_args()
    asyncio.run(run(a.apply, a.region, a.include_unclear))
