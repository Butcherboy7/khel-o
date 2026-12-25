"""Admin: fix a café's details and prices, before or after approving it, and the Updates list
("have your prices changed?") that keeps live cafés' normal and GTA 6 prices right.

Asking an owner is always a message the admin sends; nothing here messages anyone on its own.
"""
from __future__ import annotations

from datetime import datetime, time, timedelta
from typing import Any, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.api.v1.owner_intros import normalise_phone
from app.constants import validate_city, validate_state
from app.core.demo import not_demo_cafe
from app.core.exceptions import BadRequestException, NotFoundException
from app.core.game_platforms import rule_for, tier_runs_gta6
from app.core.time import IST
from app.database import get_db
from app.models.acquisition import AcquisitionRecord
from app.models.booking import SEAT_HOLDING_STATUSES, Booking
from app.models.cafe import Cafe, VerificationStatus
from app.models.drop import Drop
from app.models.hardware_tier import HardwareTier
from app.models.lead_request import LeadCallLog
from app.models.user import User
from app.repositories.booking_repository import BookingRepository
from app.repositories.cafe_repository import CafeRepository
from app.repositories.hardware_tier_repository import HardwareTierRepository
from app.repositories.hardware_tier_unit_repository import HardwareTierUnitRepository
from app.repositories.promotion_repository import PromotionRepository
from app.repositories.user_repository import UserRepository
from app.schemas.cafe import to_camel, validate_google_maps_url
from app.schemas.hardware_tier import HardwareTierUpdate
from app.services.admin_service import AdminService
from app.services.hardware_tier_service import HardwareTierService

router = APIRouter(prefix="/admin", tags=["Admin café edit"])

ASKED, SAME, UPDATED = "price_ask", "price_same", "price_updated"
FRESH_DAYS = 30                                     # after this long we ask again
TIMINGS_ASKED_SINCE = datetime(2026, 12, 24, 11, tzinfo=IST)   # checks before this were about prices only, so those owners are asked again


async def _cafe(db: AsyncSession, cafe_id: UUID) -> Cafe:
    cafe = await db.get(Cafe, cafe_id)
    if cafe is None:
        raise NotFoundException(message="Café not found", error_code="CAFE_NOT_FOUND")
    return cafe


async def _audit(db: AsyncSession, admin: User, action: str, cafe: Cafe, reason: str) -> None:
    service = AdminService(db=db, user_repo=UserRepository(db), cafe_repo=CafeRepository(db), booking_repo=BookingRepository(db), promo_repo=PromotionRepository(db))
    await service.write_audit_log(admin_id=admin.id, admin_email=admin.email, action=action, entity_type="cafe", entity_id=str(cafe.id), entity_name=cafe.name, reason=reason[:2000])


# ------------------------------------------------------------------ details
class DetailsIn(BaseModel):
    """Only what is sent changes. An empty area, description or Maps link clears it; the rest can't be blank."""
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    phone_number: Optional[str] = Field(None, max_length=20)
    address_line1: Optional[str] = Field(None, min_length=1, max_length=255)
    area: Optional[str] = Field(None, max_length=255)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    pincode: Optional[str] = Field(None, pattern=r"^[1-9]\d{5}$")
    google_maps_url: Optional[str] = Field(None, max_length=1000)
    description: Optional[str] = Field(None, max_length=5000)
    opening_time: Optional[time] = None
    closing_time: Optional[time] = None
    # On: players ask, we check with the café, then they pay. Off: they book and pay straight away.
    ask_first: Optional[bool] = None
    # Photos to take off the page (their links). The others keep their order.
    remove_photos: list[str] = Field(default_factory=list, max_length=100)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, str_strip_whitespace=True, extra="forbid")

    @field_validator("city")
    @classmethod
    def _city(cls, v):
        return validate_city(v) if v is not None else v

    @field_validator("state")
    @classmethod
    def _state(cls, v):
        return validate_state(v) if v else None

    @field_validator("phone_number")
    @classmethod
    def _phone(cls, v):
        return normalise_phone(v) if v is not None else v

    @field_validator("google_maps_url")
    @classmethod
    def _maps(cls, v):
        return validate_google_maps_url(v) if v else v


def _url(p: Any) -> Optional[str]:
    return p.get("url") if isinstance(p, dict) else p


@router.patch("/cafes/{cafe_id}/details")
async def edit_details(cafe_id: UUID, payload: DetailsIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(db, cafe_id)
    given = payload.model_dump(exclude_unset=True)
    gone = set(given.pop("remove_photos", None) or [])
    if ("opening_time" in given) != ("closing_time" in given):
        raise BadRequestException(message="Give both the opening and the closing time.", error_code="HOURS_BOTH")
    clearable = {"area": "address_line2", "description": "description", "google_maps_url": "google_maps_url"}
    diff = []
    for k, v in given.items():
        col = clearable.get(k, k)
        if v in (None, "") and k not in clearable:
            continue
        v = v if k == "ask_first" else (v or None)
        if k == "area" and v:
            v = " ".join(v.split())
        was = getattr(cafe, col)
        if was != v:
            setattr(cafe, col, v)
            diff.append(f"{k}: {was or '-'} -> {v or '-'}" if k != "ask_first" else f"ask first: {'on' if v else 'off'}")
    if gone:
        photos = list(cafe.photos or [])
        kept = [p for p in photos if _url(p) not in gone]
        if len(kept) != len(photos):
            cafe.photos = kept
            diff.append(f"photos: {len(photos)} -> {len(kept)}")
    await db.commit()
    if diff:
        await _audit(db, admin, "cafe.edit_details", cafe, "; ".join(diff))
    return {"success": True, "data": {"changed": diff}}


# ------------------------------------------------------------------ setups and prices
def price_words(t: HardwareTier) -> str:
    out = [f"₹{float(t.price_per_hour):g}/hr"]
    out += [f"{m} min ₹{float(v):g}" for m, v in ((15, t.price_15m), (30, t.price_30m)) if v]
    out += [f"{int(m) / 60:g} hr ₹{float(v):g}" for m, v in sorted((t.length_prices or {}).items(), key=lambda x: int(x[0]))]
    for g in (t.game_prices or {}).values():
        extra = ([f"30 min ₹{g['half']:g}"] if g.get("half") else []) + [f"{int(m) / 60:g} hr ₹{v:g}" for m, v in (g.get("lengths") or {}).items()]
        out.append(f"{g['name']} ₹{g['hour']:g}/hr" + (f" ({', '.join(extra)})" if extra else ""))
    return ", ".join(out)


@router.patch("/cafes/{cafe_id}/tiers/{tier_id}")
async def edit_setup(cafe_id: UUID, tier_id: UUID, payload: HardwareTierUpdate, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """The same edit the owner can make, with the same checks. isActive=false takes the setup off the café."""
    cafe = await _cafe(db, cafe_id)
    tier = await db.get(HardwareTier, tier_id)
    if tier is None or tier.cafe_id != cafe.id:
        raise NotFoundException(message="Setup not found", error_code="TIER_NOT_FOUND")
    if payload.is_active is False:
        ahead = (await db.execute(select(func.count()).select_from(Booking).where(
            Booking.hardware_tier_id == tier.id, Booking.session_date >= datetime.now(IST).date(), Booking.status.in_(SEAT_HOLDING_STATUSES)))).scalar_one()
        if ahead:
            raise BadRequestException(message=f"{ahead} upcoming booking{'s' if ahead != 1 else ''} on this setup. Finish or cancel them first.", error_code="SETUP_HAS_BOOKINGS")
    before, count, name, was_on = price_words(tier), tier.total_seats, tier.name, tier.is_active
    service = HardwareTierService(HardwareTierRepository(db), CafeRepository(db), booking_repo=BookingRepository(db), unit_repo=HardwareTierUnitRepository(db))
    result = await service.update_hardware_tier(tier_id, cafe.owner_id, payload)
    await db.refresh(tier)
    after = price_words(tier)
    bits = [f"{name}: {before} -> {after}"] if after != before else []
    if tier.total_seats != count:
        bits.append(f"{name}: {count} -> {tier.total_seats} setups")
    if tier.is_active != was_on:
        bits.append(f"{name}: {'back on' if tier.is_active else 'removed'}")
    if tier.name != name:
        bits.append(f"renamed {name} -> {tier.name}")
    if bits:
        if after != before:
            db.add(LeadCallLog(cafe_id=cafe.id, admin_id=admin.id, kind=UPDATED, note="; ".join(bits)[:1000]))
            await db.commit()
        await _audit(db, admin, "cafe.edit_setup", cafe, "; ".join(bits))
    return {"success": True, "data": {"tier": result, "changed": bits}}


# ------------------------------------------------------------------ Updates
class CheckIn(BaseModel):
    outcome: Literal["asked", "same"]


@router.post("/cafes/{cafe_id}/price-check")
async def price_check(cafe_id: UUID, payload: CheckIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Note that the owner was asked, or that they said nothing changed."""
    cafe = await _cafe(db, cafe_id)
    db.add(LeadCallLog(cafe_id=cafe.id, admin_id=admin.id, kind=ASKED if payload.outcome == "asked" else SAME,
                       note="Asked the owner if timings or prices changed" if payload.outcome == "asked" else "Owner says the timings and prices are still right"))
    await db.commit()
    return {"success": True, "data": {"ok": True}}


def _aware(d: datetime) -> datetime:
    from datetime import timezone
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _phones(cafe: Cafe, owner: Optional[User], rec: Optional[AcquisitionRecord]) -> list[dict]:
    from app.services.owner_form import _good_phone
    contact = ((rec.draft if rec else None) or {}).get("ownerContact") or {}
    out: dict[str, dict] = {}
    for label, raw in (("Owner WhatsApp", contact.get("whatsapp")), ("Owner", cafe.lead_owner_phone), ("Owner", contact.get("phone")),
                       ("Owner's account", owner.phone_number if owner else None), ("Café", cafe.phone_number)):
        n = _good_phone(raw)
        if n and n not in out:
            out[n] = {"label": label, "number": n}
    return list(out.values())


@router.get("/price-updates")
async def price_updates(_a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Every café players can book now: its prices, its GTA 6 price (or the one that ended), and when we last asked."""
    cafes = (await db.execute(select(Cafe).where(
        Cafe.verification_status == VerificationStatus.VERIFIED, Cafe.is_active == True, Cafe.is_lead_listing == False, not_demo_cafe())  # noqa: E712
        .order_by(Cafe.name))).scalars().all()
    ids = [c.id for c in cafes]
    owners = {u.id: u for u in (await db.execute(select(User).where(User.id.in_([c.owner_id for c in cafes if c.owner_id])))).scalars()}
    recs = {r.cafe_id: r for r in (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id.in_(ids)))).scalars()}
    tiers: dict[UUID, list[HardwareTier]] = {}
    for t in (await db.execute(select(HardwareTier).where(HardwareTier.cafe_id.in_(ids), HardwareTier.is_active == True).order_by(HardwareTier.created_at))).scalars():  # noqa: E712
        tiers.setdefault(t.cafe_id, []).append(t)
    drops: dict[UUID, Drop] = {}                                          # the newest GTA 6 listing of each café
    for d in (await db.execute(select(Drop).where(Drop.cafe_id.in_(ids), Drop.status == "live").order_by(Drop.ends_on))).scalars():
        if (rule_for(d.game) or {}).get("key") == "gta6":
            drops[d.cafe_id] = d
    logs: dict[UUID, dict[str, LeadCallLog]] = {}
    for x in (await db.execute(select(LeadCallLog).where(LeadCallLog.cafe_id.in_(ids), LeadCallLog.kind.in_((ASKED, SAME, UPDATED))).order_by(LeadCallLog.created_at))).scalars():
        logs.setdefault(x.cafe_id, {})[x.kind] = x

    now, today = datetime.now(IST), datetime.now(IST).date()
    since = max(now - timedelta(days=FRESH_DAYS), TIMINGS_ASKED_SINCE)
    items = []
    for c in cafes:
        mine, log, owner = tiers.get(c.id, []), logs.get(c.id, {}), owners.get(c.owner_id)
        runs = [t for t in mine if tier_runs_gta6(t)]
        priced = [t for t in runs if (t.game_prices or {}).get("gta6")]
        d = drops.get(c.id)
        listing = None
        if d is not None:
            listing = {"price": float(d.price_per_hour), "endsOn": d.ends_on.isoformat() if d.ends_on else None, "live": d.ends_on is None or d.ends_on >= today,
                       "packages": [{"hours": p["hours"], "price": p["price"]} for p in d.length_prices or []]}
        gta = "na" if not runs else "set" if len(priced) == len(runs) else "live" if listing and listing["live"] else "ended" if listing and not priced else "part" if priced else "none"
        asked = _aware(log[ASKED].created_at) if ASKED in log else None
        checked = max((_aware(log[k].created_at) for k in (SAME, UPDATED) if k in log), default=None)
        fresh = checked is not None and checked > since
        waiting = asked is not None and asked > since and (checked is None or asked > checked)
        rec = recs.get(c.id)
        contact = ((rec.draft if rec else None) or {}).get("ownerContact") or {}
        items.append({
            "cafeId": str(c.id), "name": c.name, "area": c.address_line2 if c.address_line2 and len(c.address_line2) <= 40 else None, "city": c.city, "slug": c.slug,
            "ownerName": contact.get("name") or c.lead_owner_name or (owner.full_name if owner else None), "phones": _phones(c, owner, rec),
            "group": "waiting" if waiting else "done" if fresh else "ask", "gta6": gta, "gta6Listing": listing,
            "setups": [{"id": str(t.id), "name": t.name, "prices": price_words(t), "runsGta6": t in runs} for t in mine],
            "openingTime": c.opening_time.isoformat() if c.opening_time else None, "closingTime": c.closing_time.isoformat() if c.closing_time else None,
            "askedAt": asked.isoformat() if asked else None, "checkedAt": checked.isoformat() if checked else None,
            "lastChange": log[UPDATED].note if UPDATED in log else None,
        })
    return {"success": True, "data": {"items": items, "freshDays": FRESH_DAYS}}
