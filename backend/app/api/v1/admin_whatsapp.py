"""Admin WhatsApp tab: lists of people to message by hand (one tap opens WhatsApp with the note ready),
and the XQZ thank-you for tournament players, which applies on its own when they book."""
from __future__ import annotations

from datetime import datetime, time, timedelta, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.api.v1.admin_reviews import e164
from app.core.demo import not_demo_booking, not_demo_user
from app.core.exceptions import BadRequestException, NotFoundException
from app.core.time import IST
from app.database import get_db
from app.models.booking import REDEEMED_STATUSES, Booking
from app.models.cafe import Cafe
from app.models.challenge import Challenge, ChallengeEntry, ChallengePlayer
from app.models.promotion import OfferCampaign, Promotion, PromotionType
from app.models.user import User
from app.models.whatsapp_send import WhatsappSend
from app.services.challenge_rewards import ALL_DAYS

router = APIRouter(prefix="/admin/whatsapp", tags=["Admin WhatsApp"])

# The XQZ thank-you for everyone who played in (or waited for) a tournament.
OFFER_CODE = "KHELO10"
OFFER_PERCENT = 10
OFFER_DAYS = 30
OFFER_CAFE_SLUG = "xqz-hyderabad-gachibowli"
OFFER_KIND = "member"  # applies on its own at checkout (PromotionService.automatic_reward)

SEGMENTS: dict[str, dict[str, Any]] = {
    "tournament": {
        "label": "Tournament players",
        "description": "Everyone who signed up for a KHELO tournament, waitlist included. Gets 10% off their next XQZ booking.",
        "message": (
            "Hey {name}! Thanks for playing in the KHEL-O {tournament}. Your next booking at XQZ Gaming Cafe is 10% off, "
            "any setup, one time, valid till {date}. Book on KHEL-O with the same number you signed up with and it applies "
            "on its own (or use code KHELO10): {link} See you at XQZ 🎮"
        ),
        "noAccountMessage": (
            "Hey {name}! Thanks for playing in the KHEL-O {tournament}. XQZ Gaming Cafe is giving you 10% off your next booking, "
            "valid till {date}. Sign up on KHEL-O with this WhatsApp number ({link}) and reply here once you're in, "
            "and we'll switch it on for you 🎮"
        ),
    },
    "unpaid": {
        "label": "Didn't finish paying",
        "description": "Players who opened payment (or whose payment failed) in the last 7 days and have not paid since. Newest first.",
        "message": (
            "Hi {name}, this is KHEL-O. You were booking {cafe} for {when} ({amount}) but the payment didn't go through. "
            "Did something go wrong, or can we help? Your slot may still be free: {link}"
        ),
        "noAccountMessage": None,
    },
}


def _first(name: Optional[str]) -> str:
    parts = (name or "").split()
    return parts[0] if parts else "there"


def _short_title(title: str) -> str:
    return title.removeprefix("KHELO ").removeprefix("KHEL-O ").strip()


class SentIn(BaseModel):
    segment: str = Field(..., max_length=40)
    phone: str = Field(..., max_length=30)
    user_id: Optional[UUID] = Field(None, alias="userId")

    model_config = {"populate_by_name": True}


# ---- who is in each list ----

async def _tournament_people(db: AsyncSession) -> list[dict]:
    """One row per person across every tournament (draft and cancelled ones left out, our own tests left out).
    Solo challenges count their sign-ups; team challenges count each player. Withdrawn, removed and refunded people are out."""
    chs = {c.id: c for c in (await db.execute(
        select(Challenge).where(Challenge.status.notin_(("draft", "cancelled")))
    )).scalars().all()}
    if not chs:
        return []
    entries = (await db.execute(
        select(ChallengeEntry).where(
            ChallengeEntry.challenge_id.in_(list(chs)), ChallengeEntry.is_test.is_(False),
            ChallengeEntry.status != "withdrawn", ChallengeEntry.kind.is_(None),
        )
    )).scalars().all()
    players = (await db.execute(
        select(ChallengePlayer).where(
            ChallengePlayer.challenge_id.in_(list(chs)), ChallengePlayer.is_test.is_(False),
            ChallengePlayer.status.in_(("active", "waitlist")),
        )
    )).scalars().all()

    users = {u.id: u for u in (await db.execute(
        select(User).where(User.deleted_at.is_(None))
    )).scalars().all()}
    # A teammate the captain typed in has no account yet: match them by phone if they signed up since.
    by_phone: dict[str, UUID] = {}
    for u in users.values():
        p = e164(u.phone_number)
        if p and p not in by_phone:
            by_phone[p] = u.id

    people: dict[str, dict] = {}

    def add(ch: Challenge, user_id: Optional[UUID], name: str, raw_phone: str, waitlist: bool) -> None:
        phone = e164(raw_phone)
        if user_id is not None and user_id not in users:
            user_id = None  # deleted account
        if user_id is None and phone and phone in by_phone:
            user_id = by_phone[phone]
        acct = users.get(user_id) if user_id else None
        if phone is None and acct is not None:
            phone = e164(acct.phone_number)
        key = str(user_id) if user_id else (phone or f"x-{name}")
        row = people.setdefault(key, {
            "key": key, "userId": str(user_id) if user_id else None, "name": _first(acct.full_name if acct else name),
            "phone": phone, "hasAccount": user_id is not None, "events": {}, "waitlistOnly": True,
        })
        if row["phone"] is None:
            row["phone"] = phone
        row["events"][ch.id] = _short_title(ch.title)
        if not waitlist:
            row["waitlistOnly"] = False

    for e in entries:
        add(chs[e.challenge_id], e.user_id, e.display_name or e.name, e.phone, e.status == "waitlist")
    for p in players:
        add(chs[p.challenge_id], p.user_id, p.full_name, p.phone, p.status == "waitlist")

    out = []
    for row in people.values():
        titles = list(dict.fromkeys(row.pop("events").values()))
        row["tournament"] = " and ".join(titles)
        row["detail"] = ("Waitlist · " if row.pop("waitlistOnly") else "") + row["tournament"]
        row["cafe"] = "XQZ Gaming Cafe"
        out.append(row)
    return out


async def _visited_people(db: AsyncSession) -> list[dict]:
    today = datetime.now(timezone.utc).astimezone(IST).date()
    rows = (await db.execute(
        select(Booking.gamer_id, User.full_name, User.phone_number, Cafe.name, func.max(Booking.session_date), func.count(Booking.id))
        .join(User, User.id == Booking.gamer_id)
        .join(Cafe, Cafe.id == Booking.cafe_id)
        .where(not_demo_booking(), not_demo_user(), User.deleted_at.is_(None),
               Booking.status.in_(REDEEMED_STATUSES), Booking.session_date < today)
        .group_by(Booking.gamer_id, User.full_name, User.phone_number, Cafe.name)
    )).all()
    people: dict[str, dict] = {}
    for uid, name, raw, cafe, last, n in rows:
        phone = e164(raw)
        key = phone or str(uid)
        row = people.setdefault(key, {
            "key": key, "userId": str(uid), "name": _first(name), "phone": phone, "hasAccount": True,
            "cafes": {}, "last": None, "visits": 0,
        })
        row["cafes"][cafe] = max(row["cafes"].get(cafe) or last, last)
        row["visits"] += int(n)
        if row["last"] is None or last > row["last"]:
            row["last"], row["cafe"] = last, cafe
    out = []
    for row in people.values():
        cafes = list(row.pop("cafes"))
        last = row.pop("last")
        row["detail"] = f"{', '.join(cafes[:3])}" + (f" +{len(cafes) - 3}" if len(cafes) > 3 else "") + (f" · last played {last.isoformat()[:10]}" if last else "")
        row["tournament"] = ""
        out.append(row)
    return out


async def _unpaid_people(db: AsyncSession) -> list[dict]:
    """The newest payment each player started and never finished (left on the payment screen over 3 minutes, or failed),
    unless they have paid for something since."""
    from app.models.booking import BookingStatus
    from app.models.hardware_tier import HardwareTier
    from sqlalchemy import and_, or_
    now = datetime.now(timezone.utc)
    rows = (await db.execute(
        select(Booking, User.full_name, User.phone_number, Cafe.name, Cafe.slug, HardwareTier.name)
        .join(User, User.id == Booking.gamer_id).join(Cafe, Cafe.id == Booking.cafe_id)
        .join(HardwareTier, HardwareTier.id == Booking.hardware_tier_id)
        .where(not_demo_booking(), not_demo_user(), User.deleted_at.is_(None), Booking.created_at >= now - timedelta(days=7),
               or_(and_(Booking.status == BookingStatus.PENDING_PAYMENT, Booking.created_at <= now - timedelta(minutes=3)),
                   Booking.status == BookingStatus.FAILED))
        .order_by(Booking.created_at.desc())
    )).all()
    paid = dict((await db.execute(
        select(Booking.gamer_id, func.max(Booking.created_at)).where(Booking.status.in_(REDEEMED_STATUSES) | (Booking.status == BookingStatus.CONFIRMED))
        .group_by(Booking.gamer_id))).all())
    seen: set = set()
    out = []
    for b, name, raw, cafe, slug, tier in rows:
        if b.gamer_id in seen:
            continue
        seen.add(b.gamer_id)
        if paid.get(b.gamer_id) and paid[b.gamer_id] >= b.created_at:
            continue    # they paid for something since
        phone = e164(raw)
        made = b.created_at if b.created_at.tzinfo else b.created_at.replace(tzinfo=timezone.utc)
        mins = int((now - made).total_seconds() // 60)
        ago = f"{mins} min ago" if mins < 90 else f"{mins // 60} hr ago" if mins < 2880 else f"{mins // 1440} days ago"
        day = datetime.combine(b.session_date, b.start_time)
        when = f"{day:%a} {day.day} {day:%b}, {day.hour % 12 or 12}:{day:%M} {'AM' if day.hour < 12 else 'PM'}"
        state = "payment failed" if b.status == BookingStatus.FAILED else "left at payment"
        out.append({
            "key": phone or str(b.gamer_id), "userId": str(b.gamer_id), "name": _first(name), "phone": phone, "hasAccount": True,
            "cafe": cafe, "when": when, "amount": f"Rs {int(b.total_amount)}", "link": f"/cafe/{slug}", "tournament": "",
            "at": made.isoformat(), "detail": f"{cafe} · {tier} · {when} · Rs {int(b.total_amount)} · {state} {ago}",
        })
    return out


async def _people(db: AsyncSession, segment: str) -> list[dict]:
    if segment == "unpaid":
        return await _unpaid_people(db)
    if segment == "tournament":
        return await _tournament_people(db)
    return await _visited_people(db)


# ---- the XQZ thank-you ----

async def _offer_state(db: AsyncSession, people: list[dict]) -> dict:
    camp = (await db.execute(select(OfferCampaign).where(OfferCampaign.access_code == OFFER_CODE))).scalars().first()
    wanted = {p["userId"] for p in people if p["userId"]}
    if camp is None:
        return {"live": False, "code": OFFER_CODE, "percent": OFFER_PERCENT, "days": OFFER_DAYS, "covered": 0,
                "needed": len(wanted), "endsAt": None, "expired": False}
    have = {str(u) for u in (camp.allowed_user_ids or [])}
    ends = camp.ends_at if camp.ends_at.tzinfo else camp.ends_at.replace(tzinfo=timezone.utc)
    return {"live": bool(camp.is_active), "code": OFFER_CODE, "percent": OFFER_PERCENT, "days": OFFER_DAYS,
            "covered": len(wanted & have), "needed": len(wanted), "endsAt": ends.isoformat(),
            "endsText": f"{ends.astimezone(IST).day} {ends.astimezone(IST).strftime('%b')}",
            "expired": ends < datetime.now(timezone.utc)}


async def ensure_offer(db: AsyncSession) -> OfferCampaign:
    """Create the XQZ thank-you, or add anyone who has joined the list since. Dates never move and nobody is taken off."""
    people = await _tournament_people(db)
    ids = sorted({p["userId"] for p in people if p["userId"]})
    camp = (await db.execute(select(OfferCampaign).where(OfferCampaign.access_code == OFFER_CODE))).scalars().first()
    if camp is not None:
        merged = sorted({str(u) for u in (camp.allowed_user_ids or [])} | set(ids))
        camp.allowed_user_ids = merged
        await db.commit()
        return camp
    cafe = (await db.execute(select(Cafe).where(Cafe.slug == OFFER_CAFE_SLUG))).scalars().first()
    if cafe is None:
        raise NotFoundException(message="The XQZ café was not found.", error_code="CAFE_NOT_FOUND")
    if not ids:
        raise BadRequestException(message="Nobody to give it to yet.", error_code="NO_PEOPLE")
    now = datetime.now(timezone.utc)
    ends = datetime.combine((now.astimezone(IST) + timedelta(days=OFFER_DAYS)).date(), time(23, 59, 59), tzinfo=IST)
    camp = OfferCampaign(
        name=f"KHELO tournament thank-you: {OFFER_PERCENT}% off at XQZ", cafe_id=cafe.id, is_public=False,
        access_code=OFFER_CODE, max_uses=None, starts_at=now, ends_at=ends, is_active=True,
        allowed_user_ids=ids, max_uses_per_user=1, max_seats=None, khelo_funded=False,
        challenge_id=None, reward_kind=OFFER_KIND,
    )
    try:
        db.add(camp)
        await db.flush()
        db.add(Promotion(
            cafe_id=cafe.id, title=f"Tournament thank-you: {OFFER_PERCENT}% off", campaign_id=camp.id,
            description="For everyone who played in or waited for a KHELO tournament. One booking each, paid by the café.",
            applicable_tier_id=None, valid_from=camp.starts_at, valid_until=camp.ends_at, days_of_week=ALL_DAYS,
            start_hour=0, end_hour=24, is_active=True, promotion_type=PromotionType.PERCENTAGE,
            discount_percentage=OFFER_PERCENT, play_mode="any", max_uses=None,
        ))
        await db.commit()
    except IntegrityError:
        await db.rollback()
        camp = (await db.execute(select(OfferCampaign).where(OfferCampaign.access_code == OFFER_CODE))).scalars().one()
    return camp


# ---- endpoints ----

async def _sent_map(db: AsyncSession, segment: str) -> dict[str, datetime]:
    rows = (await db.execute(select(WhatsappSend.phone, WhatsappSend.sent_at).where(WhatsappSend.segment == segment))).all()
    return {p: t for p, t in rows}


@router.get("/segments")
async def segments(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    out = []
    for key, seg in SEGMENTS.items():
        people = await _people(db, key)
        sent = await _sent_map(db, key)
        with_phone = [p for p in people if p["phone"]]
        out.append({
            "key": key, "label": seg["label"], "description": seg["description"], "total": len(people),
            "withoutPhone": len(people) - len(with_phone), "sent": sum(1 for p in with_phone if p["phone"] in sent),
        })
    return {"success": True, "data": {"items": out}}


@router.get("/people")
async def people(segment: str, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    if segment not in SEGMENTS:
        raise NotFoundException(message="No such list.", error_code="SEGMENT_NOT_FOUND")
    rows = await _people(db, segment)
    sent = await _sent_map(db, segment)
    for r in rows:
        when = sent.get(r["phone"]) if r["phone"] else None
        if when is not None and r.get("at"):
            # A new failed payment after the last message is a new reason to write.
            at = datetime.fromisoformat(r["at"])
            if (when if when.tzinfo else when.replace(tzinfo=timezone.utc)) < at:
                when = None
        r["status"] = "sent" if when else "new"
        r["sentAt"] = when.isoformat() if when else None
    rows.sort(key=lambda r: (r["status"] != "new", not r["phone"], r["name"].lower()))
    seg = SEGMENTS[segment]
    data: dict[str, Any] = {
        "items": rows, "withoutPhone": sum(1 for r in rows if not r["phone"]),
        "message": seg["message"], "noAccountMessage": seg["noAccountMessage"],
        "link": f"/cafe/{OFFER_CAFE_SLUG}?promoCode={OFFER_CODE}&utm_source=whatsapp&utm_campaign=xqz-thanks" if segment == "tournament"
        else "/",
    }
    if segment == "tournament":
        data["offer"] = await _offer_state(db, rows)
    return {"success": True, "data": data}


@router.post("/tournament-offer")
async def tournament_offer(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    """Turn the XQZ thank-you on, or add people who joined since. Safe to press again."""
    await ensure_offer(db)
    rows = await _tournament_people(db)
    return {"success": True, "data": await _offer_state(db, rows)}


@router.post("/sent")
async def mark_sent(payload: SentIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    if payload.segment not in SEGMENTS:
        raise NotFoundException(message="No such list.", error_code="SEGMENT_NOT_FOUND")
    phone = e164(payload.phone)
    if not phone:
        raise BadRequestException(message="That is not a phone number.", error_code="BAD_PHONE")
    exists = (await db.execute(select(WhatsappSend.id).where(WhatsappSend.segment == payload.segment, WhatsappSend.phone == phone))).first()
    if exists is None:
        try:
            db.add(WhatsappSend(segment=payload.segment, phone=phone, user_id=payload.user_id, sent_by=getattr(admin, "id", None)))
            await db.commit()
        except IntegrityError:
            await db.rollback()
    return {"success": True, "data": {"ok": True}}


@router.delete("/sent")
async def unmark_sent(segment: str, phone: str, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    p = e164(phone)
    if p:
        row = (await db.execute(select(WhatsappSend).where(WhatsappSend.segment == segment, WhatsappSend.phone == p))).scalars().first()
        if row is not None:
            await db.delete(row)
            await db.commit()
    return {"success": True, "data": {"ok": True}}
