"""Private founder feed: platform-wide events + today's counts. Read-only.

Only an admin whose id/email is listed in PULSE_ALLOWED_USER_IDS may read it.
Everyone else (anonymous, customer, owner, other admins, unset env var) gets a
plain 404 so the route's existence is not revealed.
"""
import re
import time
import uuid
from collections import deque
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_optional_user, get_user_roles
from app.config import settings
from app.core.exceptions import BaseAppException
from app.database import get_db
from app.models.booking import Booking, BookingStatus
from app.models.cafe import Cafe
from app.models.payment import Payment, PaymentStatus
from app.models.support_ticket import SupportTicket, SupportTicketStatus
from app.models.user import User

router = APIRouter()

IST = timezone(timedelta(hours=5, minutes=30))
MAX_ITEMS = 50
RATE_MAX, RATE_WINDOW = 30, 60.0  # per user, per minute
_hits: dict[str, deque] = {}
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"\+?\d[\d\s-]{7,}\d")
_HEADERS = {"Cache-Control": "private, no-store", "Pragma": "no-cache"}


def _hidden() -> BaseAppException:
    return BaseAppException(message="Not found", error_code="NOT_FOUND", status_code=404)


def _allowed(user: User) -> bool:
    raw = (settings.PULSE_ALLOWED_USER_IDS or "").strip()
    if not raw:
        return False
    allowed = {x.strip().lower() for x in raw.split(",") if x.strip()}
    return str(user.id).lower() in allowed or (user.email or "").lower() in allowed


async def require_pulse_access(
    user: Optional[User] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    if user is None or not user.is_active or not _allowed(user):
        raise _hidden()
    if "admin" not in await get_user_roles(user.id, db):
        raise _hidden()
    now = time.monotonic()
    q = _hits.setdefault(str(user.id), deque())
    while q and now - q[0] > RATE_WINDOW:
        q.popleft()
    if len(q) >= RATE_MAX:
        raise BaseAppException(message="Slow down", error_code="RATE_LIMITED", status_code=429)
    q.append(now)
    return user


def _first(name: Optional[str]) -> str:
    return ((name or "").strip().split(" ") or ["Someone"])[0] or "Someone"


def _scrub(text: Optional[str], limit: int = 80) -> str:
    t = _PHONE.sub("[phone]", _EMAIL.sub("[email]", text or ""))
    t = " ".join(t.split())
    return t if len(t) <= limit else t[: limit - 1] + "…"


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _item(kind: str, id_: uuid.UUID, title: str, summary: str, at: datetime, link: str) -> dict:
    return {"id": f"{kind}:{id_}", "type": kind, "title": title, "summary": summary,
            "createdAt": _aware(at).isoformat(), "link": link}


@router.get("")
async def pulse(
    response: Response,
    limit: int = Query(20, ge=1, le=MAX_ITEMS),
    since: Optional[datetime] = None,
    _: User = Depends(require_pulse_access),
    db: AsyncSession = Depends(get_db),
):
    response.headers.update(_HEADERS)
    floor = _aware(since) if since else None
    start = datetime.now(IST).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    paid = (BookingStatus.PENDING_PAYMENT, BookingStatus.FAILED, BookingStatus.RELEASED_BY_OWNER)
    items: list[dict] = []

    def gate(col):
        return [col >= floor] if floor else []

    b = (await db.execute(
        select(Booking, User.full_name, Cafe.name, Cafe.city).join(User, User.id == Booking.gamer_id)
        .join(Cafe, Cafe.id == Booking.cafe_id)
        .where(Booking.status.notin_(paid), *gate(Booking.created_at))
        .order_by(Booking.created_at.desc()).limit(limit))).all()
    for bk, who, cafe, city in b:
        items.append(_item("booking", bk.id, "New booking", f"{_first(who)} · {cafe}, {city} · ₹{float(bk.total_amount):.0f}",
                           bk.created_at, f"/admin/bookings"))

    c = (await db.execute(
        select(Booking, User.full_name, Cafe.name, Cafe.city).join(User, User.id == Booking.gamer_id)
        .join(Cafe, Cafe.id == Booking.cafe_id)
        .where(Booking.cancelled_at.is_not(None), *gate(Booking.cancelled_at))
        .order_by(Booking.cancelled_at.desc()).limit(limit))).all()
    for bk, who, cafe, city in c:
        items.append(_item("cancellation", bk.id, "Booking cancelled", f"{_first(who)} · {cafe}, {city}",
                           bk.cancelled_at, "/admin/bookings"))

    p = (await db.execute(
        select(Payment, User.full_name).join(Booking, Booking.id == Payment.booking_id)
        .join(User, User.id == Booking.gamer_id)
        .where(Payment.status.in_((PaymentStatus.CAPTURED, PaymentStatus.FAILED)), *gate(Payment.updated_at))
        .order_by(Payment.updated_at.desc()).limit(limit))).all()
    for pay, who in p:
        ok = pay.status == PaymentStatus.CAPTURED
        items.append(_item("payment_success" if ok else "payment_failed", pay.id,
                           "Payment received" if ok else "Payment failed",
                           f"{_first(who)} · ₹{float(pay.amount):.0f}" + ("" if ok else f" · {_scrub(pay.failure_reason, 40)}"),
                           pay.updated_at, "/admin/payments"))

    v = (await db.execute(
        select(Cafe, User.full_name).join(User, User.id == Cafe.owner_id)
        .where(*gate(Cafe.created_at)).order_by(Cafe.created_at.desc()).limit(limit))).all()
    for cafe, owner in v:
        items.append(_item("venue_signup", cafe.id, "New venue", f"{cafe.name}, {cafe.city} · owner {_first(owner)}",
                           cafe.created_at, "/admin/verification-queue"))

    t = (await db.execute(
        select(SupportTicket, User.full_name).join(User, User.id == SupportTicket.user_id)
        .where(*gate(SupportTicket.created_at)).order_by(SupportTicket.created_at.desc()).limit(limit))).all()
    for tk, who in t:
        items.append(_item("support_ticket", tk.id, "Support ticket", f"{_first(who)} · {_scrub(tk.subject)}",
                           tk.created_at, "/admin/support"))

    u = (await db.execute(
        select(User).where(User.deleted_at.is_(None), *gate(User.created_at))
        .order_by(User.created_at.desc()).limit(limit))).scalars().all()
    for usr in u:
        items.append(_item("new_user", usr.id, "New user", f"{_first(usr.full_name)}" + (f" · {usr.city}" if usr.city else ""),
                           usr.created_at, "/admin/users"))

    items.sort(key=lambda i: i["createdAt"], reverse=True)

    async def count(stmt):
        return int((await db.execute(stmt)).scalar() or 0)

    counts = {
        "bookingsToday": await count(select(func.count(Booking.id)).where(Booking.created_at >= start, Booking.status.notin_(paid))),
        "cancellationsToday": await count(select(func.count(Booking.id)).where(Booking.cancelled_at >= start)),
        "paymentsFailedToday": await count(select(func.count(Payment.id)).where(Payment.status == PaymentStatus.FAILED, Payment.updated_at >= start)),
        "revenueToday": float((await db.execute(select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.status == PaymentStatus.CAPTURED, Payment.updated_at >= start))).scalar() or 0),
        "newUsersToday": await count(select(func.count(User.id)).where(User.created_at >= start, User.deleted_at.is_(None))),
        "openTickets": await count(select(func.count(SupportTicket.id)).where(
            SupportTicket.status.in_((SupportTicketStatus.OPEN, SupportTicketStatus.IN_PROGRESS)))),
    }
    return {"items": items[:limit], "counts": counts}
