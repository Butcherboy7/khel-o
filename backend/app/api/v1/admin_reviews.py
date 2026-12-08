"""Admin: how a café's (or an event's) reviews read, and the list of past customers to ask for one on WhatsApp."""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.core.exceptions import BadRequestException, NotFoundException
from app.database import get_db
from app.core.demo import not_demo_booking
from app.models.booking import REDEEMED_STATUSES, Booking, BookingStatus
from app.models.cafe import Cafe
from app.models.challenge import Challenge, ChallengePlayer
from app.models.review import Review
from app.models.review_extras import ReviewAsk, ReviewBlockedAttempt
from app.models.user import User
from app.services.review_service import SUBJECT_CAFES

router = APIRouter(prefix="/admin", tags=["Admin reviews"])


def e164(raw: Optional[str]) -> Optional[str]:
    """+91XXXXXXXXXX for a normal Indian mobile, or the number as given when it already has a country code. None if it cannot be a phone."""
    if not raw:
        return None
    s = raw.strip()
    plus = s.startswith("+")
    d = re.sub(r"\D", "", s)
    if plus and 11 <= len(d) <= 15:
        return f"+{d}"
    if len(d) == 10 and d[0] in "6789":
        return f"+91{d}"
    if len(d) == 11 and d[0] == "0" and d[1] in "6789":
        return f"+91{d[1:]}"
    if len(d) == 12 and d.startswith("91") and d[2] in "6789":
        return f"+{d}"
    return None


async def _target(db: AsyncSession, cafe_id: Optional[UUID], subject: Optional[str]) -> tuple[Cafe, Optional[str]]:
    if subject:
        slug = SUBJECT_CAFES.get(subject)
        if not slug:
            raise NotFoundException(message="Unknown event", error_code="SUBJECT_NOT_FOUND")
        cafe = (await db.execute(select(Cafe).where(Cafe.slug == slug))).scalars().first()
    elif cafe_id:
        cafe = await db.get(Cafe, cafe_id)
    else:
        raise BadRequestException(message="Pick a café or an event.", error_code="TARGET_REQUIRED")
    if cafe is None:
        raise NotFoundException(message="Café not found", error_code="CAFE_NOT_FOUND")
    return cafe, subject or None


def _subject_filter(subject: Optional[str]):
    return Review.subject == subject if subject else Review.subject.is_(None)


@router.get("/review-insights")
async def review_insights(
    cafe_id: Optional[UUID] = Query(None, alias="cafeId"), subject: Optional[str] = None,
    sentiment: Optional[str] = Query(None, pattern="^(positive|neutral|negative)$"),
    db: AsyncSession = Depends(get_db), _admin=Depends(require_admin),
):
    cafe, subject = await _target(db, cafe_id, subject)
    base = (Review.cafe_id == cafe.id, _subject_filter(subject))
    counts = dict((await db.execute(select(Review.sentiment, func.count()).where(*base).group_by(Review.sentiment))).all())
    avg = await db.scalar(select(func.avg(Review.rating)).where(*base))
    blocked = await db.scalar(select(func.count()).select_from(ReviewBlockedAttempt).where(
        ReviewBlockedAttempt.cafe_id == cafe.id,
        ReviewBlockedAttempt.subject == subject if subject else ReviewBlockedAttempt.subject.is_(None))) or 0
    q = select(Review, User.full_name).join(User, User.id == Review.gamer_id).where(*base)
    if sentiment:
        q = q.where(Review.sentiment == sentiment)
    rows = (await db.execute(q.order_by(Review.created_at.desc()).limit(100))).all()
    slug = subject or cafe.slug or str(cafe.id)
    return {"success": True, "data": {
        "cafe": {"id": str(cafe.id), "name": cafe.name, "slug": cafe.slug},
        "subject": subject,
        "shareSlug": slug,
        "counts": {k: counts.get(k, 0) for k in ("positive", "neutral", "negative")},
        "unlabelled": counts.get(None, 0),
        "average": round(float(avg), 1) if avg else None,
        "blockedAttempts": int(blocked),
        "items": [{
            "id": str(r.id), "name": name, "rating": r.rating, "comment": r.comment, "sentiment": r.sentiment,
            "isVisible": r.is_visible, "photos": r.photos or [], "createdAt": r.created_at.isoformat(),
        } for r, name in rows],
    }}


@router.get("/review-asks/all")
async def review_asks_all(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    """Everyone who has played at any café through KHEL-O (a paid booking whose day has passed), one row per person per café."""
    today = datetime.now(timezone.utc).astimezone(timezone(timedelta(hours=5, minutes=30))).date()
    rows = (await db.execute(
        select(Booking.gamer_id, User.full_name, User.phone_number, Cafe.id, Cafe.name, Cafe.slug, func.max(Booking.session_date))
        .join(User, User.id == Booking.gamer_id)
        .join(Cafe, Cafe.id == Booking.cafe_id)
        .where(not_demo_booking(), Booking.status.in_(REDEEMED_STATUSES), Booking.session_date < today)
        .group_by(Booking.gamer_id, User.full_name, User.phone_number, Cafe.id, Cafe.name, Cafe.slug)
    )).all()
    reviewed = {(str(g), str(c)) for g, c in (await db.execute(select(Review.gamer_id, Review.cafe_id).where(Review.subject.is_(None)))).all()}
    asked_rows = (await db.execute(select(ReviewAsk).where(ReviewAsk.subject.is_(None)))).scalars().all()
    asked = {(str(a.cafe_id), a.phone): a.asked_at for a in asked_rows}
    out = []
    for uid, name, raw, cid, cname, cslug, last in rows:
        phone = e164(raw)
        first = (name or "").split()[0] if name else ""
        when = asked.get((str(cid), phone)) if phone else None
        status = "reviewed" if (str(uid), str(cid)) in reviewed else "asked" if when else "new"
        out.append({
            "userId": str(uid), "name": first or "there", "phone": phone, "status": status,
            "askedAt": when.isoformat() if when else None, "lastVisit": last.isoformat() if hasattr(last, "isoformat") else None,
            "cafeId": str(cid), "cafeName": cname, "cafeSlug": cslug or str(cid),
        })
    order = {"new": 0, "asked": 1, "reviewed": 2}
    out.sort(key=lambda x: (order[x["status"]], x["lastVisit"] or "", x["name"].lower()), reverse=False)
    return {"success": True, "data": {"items": out, "withoutPhone": sum(1 for x in out if not x["phone"])}}


@router.get("/review-asks")
async def review_asks(
    cafe_id: Optional[UUID] = Query(None, alias="cafeId"), subject: Optional[str] = None,
    db: AsyncSession = Depends(get_db), _admin=Depends(require_admin),
):
    """People to ask: customers with a finished booking at the café, or players who took part in the event. Status: new | asked | reviewed."""
    cafe, subject = await _target(db, cafe_id, subject)
    people: dict[str, dict] = {}
    if subject:
        rows = (await db.execute(
            select(ChallengePlayer.user_id, ChallengePlayer.full_name, ChallengePlayer.phone, ChallengePlayer.created_at)
            .join(Challenge, Challenge.id == ChallengePlayer.challenge_id)
            .where(Challenge.slug == subject, ChallengePlayer.status == "active", ChallengePlayer.is_test.is_(False))
        )).all()
        for uid, name, phone, when in rows:
            key = str(uid) if uid else f"p:{phone}"
            people.setdefault(key, {"userId": str(uid) if uid else None, "name": name, "rawPhone": phone, "lastVisit": when})
    else:
        rows = (await db.execute(
            select(Booking.gamer_id, User.full_name, User.phone_number, func.max(Booking.session_date))
            .join(User, User.id == Booking.gamer_id)
            .where(Booking.cafe_id == cafe.id, Booking.status == BookingStatus.COMPLETED)
            .group_by(Booking.gamer_id, User.full_name, User.phone_number)
        )).all()
        for uid, name, phone, when in rows:
            people[str(uid)] = {"userId": str(uid), "name": name, "rawPhone": phone, "lastVisit": when}
    reviewed = {str(u) for (u,) in (await db.execute(select(Review.gamer_id).where(Review.cafe_id == cafe.id, _subject_filter(subject)))).all()}
    asked_rows = (await db.execute(select(ReviewAsk).where(
        ReviewAsk.cafe_id == cafe.id, ReviewAsk.subject == subject if subject else ReviewAsk.subject.is_(None)))).scalars().all()
    asked = {(str(a.user_id) if a.user_id else None, a.phone): a.asked_at for a in asked_rows}
    out = []
    for p in people.values():
        phone = e164(p["rawPhone"])
        first = (p["name"] or "").split()[0] if p["name"] else ""
        when = asked.get((p["userId"], phone)) if phone else None
        status = "reviewed" if p["userId"] in reviewed else "asked" if when else "new"
        last = p["lastVisit"]
        out.append({
            "userId": p["userId"], "name": first or "there", "phone": phone, "status": status,
            "askedAt": when.isoformat() if when else None,
            "lastVisit": last.isoformat() if hasattr(last, "isoformat") else None,
        })
    order = {"new": 0, "asked": 1, "reviewed": 2}
    out.sort(key=lambda x: (order[x["status"]], x["name"].lower()))
    return {"success": True, "data": {"cafe": {"id": str(cafe.id), "name": cafe.name, "slug": cafe.slug}, "subject": subject, "items": out,
                                      "withoutPhone": sum(1 for x in out if not x["phone"])}}


class AskIn(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)
    cafe_id: Optional[UUID] = None
    subject: Optional[str] = Field(default=None, max_length=60)
    user_id: Optional[UUID] = None
    phone: str = Field(max_length=20)


@router.post("/review-asks")
async def mark_asked(payload: AskIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    """Called when an admin taps the WhatsApp button, so the same person is not asked twice."""
    cafe, subject = await _target(db, payload.cafe_id, payload.subject)
    phone = e164(payload.phone)
    if not phone:
        raise BadRequestException(message="That number does not look right.", error_code="BAD_PHONE")
    existing = (await db.execute(select(ReviewAsk).where(
        ReviewAsk.cafe_id == cafe.id, ReviewAsk.phone == phone,
        ReviewAsk.subject == subject if subject else ReviewAsk.subject.is_(None)))).scalars().first()
    if existing is None:
        db.add(ReviewAsk(cafe_id=cafe.id, subject=subject, user_id=payload.user_id, phone=phone, asked_by=admin.id))
        await db.commit()
    return {"success": True, "data": {"asked": True, "at": datetime.now(timezone.utc).isoformat()}}


class ReplyIn(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)
    cafe_id: Optional[UUID] = None
    subject: Optional[str] = Field(default=None, max_length=60)
    phone: str = Field(max_length=20)
    note: str = Field(default="", max_length=2000)


@router.patch("/review-asks/reply")
async def save_reply(payload: ReplyIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    """WhatsApp replies never reach the app, so the admin pastes what the person wrote back and it is kept beside their name."""
    cafe, subject = await _target(db, payload.cafe_id, payload.subject)
    phone = e164(payload.phone)
    if not phone:
        raise BadRequestException(message="That number does not look right.", error_code="BAD_PHONE")
    row = (await db.execute(select(ReviewAsk).where(
        ReviewAsk.cafe_id == cafe.id, ReviewAsk.phone == phone,
        ReviewAsk.subject == subject if subject else ReviewAsk.subject.is_(None)))).scalars().first()
    if row is None:
        raise NotFoundException(message="Send them the message first, then save their reply.", error_code="ASK_NOT_FOUND")
    note = payload.note.strip()
    row.reply_note = note or None
    row.replied_at = datetime.now(timezone.utc) if note else None
    await db.commit()
    return {"success": True, "data": {"replyNote": row.reply_note}}
