"""The WhatsApp note the founder sends a paying customer from the Bookings page, written for where the booking is:
before it (thank you, see you there), while they play (all good?), and after it (how was it, quick review)."""
import re
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import quote

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.time import IST
from app.models.booking import REDEEMED_STATUSES, Booking, BookingStatus
from app.models.review import Review
from app.models.whatsapp_send import WhatsappSend

KINDS = ("before", "during", "after")
STARTUP = "We're a small startup, so if you like KHEL-O, please tell your friends about us too."


def segment(kind: str, reference: str) -> str:
    return f"{kind}:{reference}"


def stage(b: Booking, now: Optional[datetime] = None) -> str:
    now = now or datetime.now(timezone.utc)
    start = datetime.combine(b.session_date, b.start_time).replace(tzinfo=IST)
    if b.status == BookingStatus.COMPLETED or now >= start + timedelta(hours=float(b.duration_hours)):
        return "after"
    return "during" if now >= start else "before"


def _clock(t) -> str:
    return f"{t.hour % 12 or 12}{f':{t.minute:02d}' if t.minute else ''} {'AM' if t.hour < 12 else 'PM'}"


def message(kind: str, b: Booking, first_name: str, cafe_name: str, cafe_slug: str, tier_name: str, reviewed: bool) -> str:
    base = settings.FRONTEND_URL.rstrip("/")
    hi = f"Hi{f' {first_name}' if first_name else ''}, this is Abdullah from KHEL-O."
    if kind == "before":
        hours = float(b.duration_hours)
        return "\n\n".join([
            f"{hi} Thank you for booking with us!",
            f"You're all set at {cafe_name}: {b.session_date:%a} {b.session_date.day} {b.session_date:%b}, {_clock(b.start_time)}, "
            f"{tier_name}, {hours:g} {'hour' if hours == 1 else 'hours'}. Your booking and QR code: {base}/bookings/{b.id}",
            f"{STARTUP} See you at the café!"])
    if kind == "during":
        return f"{hi} Hope you're having a great time at {cafe_name}! Is everything good there? If anything is off, just reply here and I'll sort it out."
    ask = f"{hi} How was your time at {cafe_name}?"
    if b.status == BookingStatus.NO_SHOW:
        ask += " If you couldn't make it, tell me what happened."
    feedback = "Your honest feedback really helps us: was the café good, and was booking easy? Just reply here."
    if not reviewed:
        feedback += (f" And if you have a minute, leave a quick review: {base}/r/{cafe_slug}"
                     f"?utm_source=whatsapp&utm_medium=review&utm_campaign=review-{cafe_slug}")
    return "\n\n".join([ask, feedback, f"{STARTUP} Thank you!"])


async def for_bookings(db: AsyncSession, rows: list[tuple]) -> dict:
    """rows: (booking, full name, phone, café name, café slug, setup name). Returns booking id -> the ready message.
    Only paid bookings, and only people whose number can be messaged."""
    from app.api.v1.admin_reviews import e164
    paid = [r for r in rows if r[0].status in REDEEMED_STATUSES]
    if not paid:
        return {}
    segs = [segment(k, r[0].booking_reference) for r in paid for k in KINDS]
    sent = dict((await db.execute(select(WhatsappSend.segment, WhatsappSend.sent_at).where(WhatsappSend.segment.in_(segs)))).all())
    reviewed = set((await db.execute(select(Review.gamer_id, Review.cafe_id).where(
        Review.subject.is_(None), Review.gamer_id.in_({r[0].gamer_id for r in paid})))).all())
    out = {}
    for b, name, raw, cafe_name, cafe_slug, tier_name in paid:
        phone = e164(raw)
        if not phone:
            continue
        kind = stage(b)
        first = (name or "").split()
        text = message(kind, b, first[0][:1].upper() + first[0][1:] if first else "", cafe_name, cafe_slug or str(b.cafe_id),
                       tier_name, (b.gamer_id, b.cafe_id) in reviewed)
        at = sent.get(segment(kind, b.booking_reference))
        out[b.id] = {"kind": kind, "url": f"https://wa.me/{re.sub(r'[^0-9]', '', phone)}?text={quote(text)}",
                     "sentAt": (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).isoformat() if at else None}
    return out


async def mark_sent(db: AsyncSession, b: Booking, raw_phone: Optional[str], kind: str, admin_id) -> None:
    """WhatsApp was opened with this note. The one after the session also counts as the review ask on the Reviews page."""
    from app.api.v1.admin_reviews import e164
    from app.models.review_extras import ReviewAsk
    phone = e164(raw_phone)
    if not phone:
        return
    seg = segment(kind, b.booking_reference)
    if (await db.execute(select(WhatsappSend.id).where(WhatsappSend.segment == seg, WhatsappSend.phone == phone))).first() is None:
        db.add(WhatsappSend(segment=seg, phone=phone, user_id=b.gamer_id, sent_by=admin_id))
    if kind == "after" and (await db.execute(select(ReviewAsk.id).where(
            ReviewAsk.cafe_id == b.cafe_id, ReviewAsk.phone == phone, ReviewAsk.subject.is_(None)))).first() is None:
        db.add(ReviewAsk(cafe_id=b.cafe_id, user_id=b.gamer_id, phone=phone, asked_by=admin_id))
    await db.commit()
