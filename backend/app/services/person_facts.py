"""What an admin needs to know about a person (and the café they asked for) before picking up the phone.

One place for it, so the bookings list, the two slot-request desks and the person page all say the same thing.
Read-only: nothing here records anything new.
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Any, Iterable

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.demo import not_demo_booking
from app.models.analytics_event import AnalyticsEvent
from app.models.booking import Booking
from app.models.cafe import Cafe
from app.models.cafe_waitlist import CafeWaitlistEntry
from app.models.challenge import Challenge, ChallengeEntry, ChallengePlayer
from app.models.drop import Drop, DropReservation
from app.models.gta6_request import Gta6SlotRequest
from app.models.hardware_tier import HardwareTier
from app.models.lead_request import LeadSlotRequest
from app.models.owner_intro import OwnerIntro
from app.models.payment import Payment
from app.models.user import User
from app.services.conversion_report import PAID_BOOKING

RELATION = {"regular": "plays there a lot", "friend_family": "friend or family", "work_there": "works there", "other": "knows them"}


def _iso(dt: datetime | None) -> str | None:
    return None if dt is None else (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).isoformat()


def _val(x: Any) -> Any:
    return getattr(x, "value", x)


def real_phone(raw: str | None) -> str | None:
    """A number someone can ring, or None for blanks and 0000000000 placeholders."""
    d = re.sub(r"\D", "", raw or "")
    return raw if len(d) >= 10 and set(d) != {"0"} else None


async def player_facts(db: AsyncSession, user_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, dict[str, Any]]:
    """Who is asking: how long they've been here, what they paid for, how often they asked, where they came from."""
    ids = list(set(user_ids))
    if not ids:
        return {}
    users = (await db.execute(select(User).where(User.id.in_(ids)))).scalars().all()
    paid = {r[0]: (int(r[1]), float(r[2] or 0)) for r in (await db.execute(
        select(Booking.gamer_id, func.count(), func.sum(Booking.total_amount))
        .where(Booking.gamer_id.in_(ids), Booking.status.in_(PAID_BOOKING), not_demo_booking()).group_by(Booking.gamer_id))).all()}
    asks: dict[uuid.UUID, int] = {}
    for model in (LeadSlotRequest, Gta6SlotRequest):
        for uid, n in (await db.execute(select(model.user_id, func.count()).where(model.user_id.in_(ids)).group_by(model.user_id))).all():
            asks[uid] = asks.get(uid, 0) + int(n)
    seen = dict((await db.execute(
        select(AnalyticsEvent.user_id, func.max(AnalyticsEvent.created_at)).where(AnalyticsEvent.user_id.in_(ids)).group_by(AnalyticsEvent.user_id))).all())
    return {u.id: {
        "joinedAt": _iso(u.created_at), "city": u.city, "source": u.acquisition_source,
        "paidBookings": paid.get(u.id, (0, 0.0))[0], "spent": paid.get(u.id, (0, 0.0))[1],
        "requests": asks.get(u.id, 0), "lastSeenAt": _iso(seen.get(u.id)),
    } for u in users}


async def intros_by_cafe(db: AsyncSession, cafe_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, list[dict[str, Any]]]:
    """Owner names and numbers that players gave us through "Know the owner?"."""
    out: dict[uuid.UUID, list[dict[str, Any]]] = {}
    ids = list(set(cafe_ids))
    if not ids:
        return out
    for i, by in (await db.execute(
        select(OwnerIntro, User.full_name).join(User, User.id == OwnerIntro.submitted_by_user_id)
        .where(OwnerIntro.cafe_id.in_(ids)).order_by(OwnerIntro.created_at.desc()))).all():
        out.setdefault(i.cafe_id, []).append({
            "ownerName": i.owner_name, "ownerPhone": i.owner_phone, "by": by, "relation": RELATION.get(i.relation, i.relation),
            "consent": bool(i.owner_consent), "note": i.note})
    return out


async def cafe_contacts(db: AsyncSession, cafe_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, dict[str, Any]]:
    """How to reach each café and its owner. A café that hasn't joined has an automatic account, so its owner
    is whatever the sales desk learnt; a joined café's owner is the real account."""
    ids = list(set(cafe_ids))
    if not ids:
        return {}
    intros = await intros_by_cafe(db, ids)
    out = {}
    for c, owner in (await db.execute(select(Cafe, User).outerjoin(User, User.id == Cafe.owner_id).where(Cafe.id.in_(ids)))).all():
        joined = not c.is_lead_listing
        out[c.id] = {
            "id": str(c.id), "name": c.name, "slug": c.slug, "city": c.city, "area": c.address_line2, "joined": joined,
            "phone": real_phone(c.phone_number), "mapsUrl": c.google_maps_url, "instagram": c.lead_instagram, "website": c.lead_website,
            "ownerName": c.lead_owner_name or (owner.full_name if joined and owner else None),
            "ownerPhone": real_phone(c.lead_owner_phone) or (real_phone(owner.phone_number) if joined and owner else None),
            "intros": intros.get(c.id, []),
        }
    return out


async def requests_of(db: AsyncSession, user_id: uuid.UUID) -> list[dict[str, Any]]:
    """Every slot they asked for, at joined cafés and at ones we don't have yet, with how to reach that café."""
    lead = (await db.execute(select(LeadSlotRequest).where(LeadSlotRequest.user_id == user_id).order_by(LeadSlotRequest.created_at.desc()).limit(50))).scalars().all()
    gta = (await db.execute(select(Gta6SlotRequest).where(Gta6SlotRequest.user_id == user_id).order_by(Gta6SlotRequest.created_at.desc()).limit(50))).scalars().all()
    rows = [*lead, *gta]
    contacts = await cafe_contacts(db, [r.cafe_id for r in rows])
    tiers = dict((await db.execute(select(HardwareTier.id, HardwareTier.name).where(HardwareTier.id.in_([r.tier_id for r in rows if r.tier_id])))).all()) if rows else {}
    out = []
    for r in rows:
        is_lead = isinstance(r, LeadSlotRequest)
        out.append({
            "id": str(r.id), "reference": r.reference, "kind": "not_joined" if is_lead else "live", "status": r.status,
            "date": r.session_date.isoformat(), "time": r.start_time.strftime("%H:%M"), "hours": float(r.hours), "seats": r.seats,
            "players": r.seats if is_lead else (r.players or r.seats), "setup": tiers.get(r.tier_id),
            "platform": r.platform_pref if is_lead else None,
            "game": r.game if is_lead else ("GTA 6" if r.game == "gta6" else None),
            "phone": r.phone, "note": r.admin_note, "suggestion": r.suggestion, "createdAt": _iso(r.created_at), "cafe": contacts.get(r.cafe_id)})
    return sorted(out, key=lambda x: x["createdAt"], reverse=True)


async def bookings_of(db: AsyncSession, user_id: uuid.UUID) -> list[dict[str, Any]]:
    rows = (await db.execute(
        select(Booking, Cafe.name, HardwareTier.name, HardwareTier.is_room, Payment.status, Payment.failure_reason)
        .join(Cafe, Cafe.id == Booking.cafe_id).join(HardwareTier, HardwareTier.id == Booking.hardware_tier_id)
        .outerjoin(Payment, Payment.booking_id == Booking.id)
        .where(Booking.gamer_id == user_id).order_by(Booking.created_at.desc()).limit(50))).all()
    return [{
        "reference": b.booking_reference, "status": _val(b.status), "cafe": cafe, "setup": tier, "isRoom": bool(room),
        "date": b.session_date.isoformat(), "time": b.start_time.strftime("%H:%M"), "hours": float(b.duration_hours),
        "seats": b.seats_count, "players": b.players_count or b.seats_count, "game": b.game, "notes": b.notes,
        "amount": float(b.total_amount or 0), "createdAt": _iso(b.created_at),
        "payment": _val(pay) if pay else None, "paymentError": err, "cancelReason": b.cancellation_reason,
    } for b, cafe, tier, room, pay, err in rows]


async def also_did(db: AsyncSession, user_id: uuid.UUID) -> list[dict[str, Any]]:
    """Challenges, launch nights and café votes: real things they did that are not bookings."""
    out: list[dict[str, Any]] = []
    for title, st, at in (await db.execute(
        select(Challenge.title, ChallengeEntry.status, ChallengeEntry.created_at).join(Challenge, Challenge.id == ChallengeEntry.challenge_id)
        .where(ChallengeEntry.user_id == user_id))).all():
        out.append({"what": "Challenge", "title": title, "status": st, "at": _iso(at)})
    named = {x["title"] for x in out}
    for title, st, at in (await db.execute(
        select(Challenge.title, ChallengePlayer.status, ChallengePlayer.created_at).join(Challenge, Challenge.id == ChallengePlayer.challenge_id)
        .where(ChallengePlayer.user_id == user_id))).all():
        if title not in named:
            out.append({"what": "Challenge", "title": title, "status": st, "at": _iso(at)})
    # 'offline' seats carry the staff member who typed them in, not the guest.
    for title, r in (await db.execute(
        select(Drop.title, DropReservation).join(Drop, Drop.id == DropReservation.drop_id)
        .where(DropReservation.user_id == user_id, DropReservation.source == "online"))).all():
        out.append({"what": "Launch night", "title": f"{title} · {r.seats} seat{'s' if r.seats != 1 else ''}", "status": r.status, "at": _iso(r.created_at)})
    for name, at in (await db.execute(
        select(Cafe.name, CafeWaitlistEntry.created_at).join(Cafe, Cafe.id == CafeWaitlistEntry.cafe_id).where(CafeWaitlistEntry.user_id == user_id))).all():
        out.append({"what": "Voted for a café", "title": name, "status": None, "at": _iso(at)})
    return sorted(out, key=lambda x: x["at"] or "", reverse=True)
