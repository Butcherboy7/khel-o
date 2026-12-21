"""Server-side behaviour jobs (hourly, scripts/run_behaviour_jobs.py).

1. derive_booking_events: what happened to a booking (confirmed, visit completed,
   no-show, cancelled with reason) and ratings, written as analytics events from
   the database, the single source of truth, so a timeline needs no guessing.
2. mark_abandoned: a booking started, nothing for 30 minutes, never completed ->
   one `booking_abandoned` with the step where they stopped.
3. purge_old: raw activity older than 12 months is deleted (retention in the
   Privacy Policy). Service events are the business record and stay.

Every job is idempotent: running it twice writes nothing new.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.analytics_event import AnalyticsEvent
from app.models.booking import Booking, BookingStatus
from app.models.review import Review
from app.schemas.analytics import SERVICE_EVENT_TYPES

RETENTION_DAYS = 365
IDLE_MINUTES = 30
PAID = {BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN, BookingStatus.ACTIVE, BookingStatus.COMPLETED, BookingStatus.NO_SHOW}
# Furthest step reached, later beats earlier.
STEP_ORDER = [("booking_flow_started", "started"), ("slot_selected", "slot"), ("checkout_login_shown", "login"),
              ("payment_opened", "payment"), ("payment_failed", "payment"), ("payment_dismissed", "payment")]
FLOW_TYPES = {t for t, _ in STEP_ORDER} | {"booking_completed", "booking_abandoned"}


def server_session(user_id) -> str:
    return f"srv-{user_id.hex}"


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def _already(db: AsyncSession, event_type: str, refs: list[str]) -> set[str]:
    if not refs:
        return set()
    rows = (await db.execute(
        select(AnalyticsEvent.event_metadata["ref"].as_string())
        .where(AnalyticsEvent.event_type == event_type, AnalyticsEvent.event_metadata["ref"].as_string().in_(refs))
    )).scalars().all()
    return set(rows)


def _event(event_type: str, user_id, cafe_id, at: datetime, ref: str, **meta: Any) -> AnalyticsEvent:
    return AnalyticsEvent(
        session_id=server_session(user_id), user_id=user_id, event_type=event_type, cafe_id=cafe_id,
        event_metadata={"ref": ref, "derived": True, **{k: v for k, v in meta.items() if v is not None}},
        created_at=at,
    )


async def derive_booking_events(db: AsyncSession, days: int = 3, now: datetime | None = None) -> int:
    now = now or datetime.now(timezone.utc)
    since = now - timedelta(days=days)
    added: list[AnalyticsEvent] = []

    bookings = (await db.execute(
        select(Booking).where(Booking.updated_at >= since, Booking.status.in_(PAID | {BookingStatus.CANCELLED}))
    )).scalars().all()
    wanted: dict[str, list[tuple[Booking, str, datetime, dict]]] = defaultdict(list)
    for b in bookings:
        ref = str(b.id)
        if b.status in PAID:
            wanted["booking_confirmed"].append((b, ref, _aware(b.created_at), {}))
        if b.status == BookingStatus.COMPLETED:
            wanted["visit_completed"].append((b, ref, _aware(b.checked_in_at or b.actual_end_time or b.updated_at), {}))
        elif b.status == BookingStatus.NO_SHOW:
            wanted["no_show"].append((b, ref, _aware(b.updated_at), {}))
        elif b.status == BookingStatus.CANCELLED:
            wanted["booking_cancelled"].append((b, ref, _aware(b.cancelled_at or b.updated_at), {"reason": (b.cancellation_reason or "")[:120] or None}))
    for event_type, items in wanted.items():
        seen = await _already(db, event_type, [r for _, r, _, _ in items])
        for b, ref, at, meta in items:
            if ref not in seen:
                added.append(_event(event_type, b.gamer_id, b.cafe_id, at, ref, **meta))

    reviews = (await db.execute(select(Review).where(Review.created_at >= since, Review.subject.is_(None)))).scalars().all()
    seen = await _already(db, "rating_submitted", [str(r.id) for r in reviews])
    for r in reviews:
        if str(r.id) not in seen:
            added.append(_event("rating_submitted", r.gamer_id, r.cafe_id, _aware(r.created_at), str(r.id), rating=r.rating))

    db.add_all(added)
    await db.commit()
    return len(added)


async def mark_abandoned(db: AsyncSession, now: datetime | None = None, lookback_hours: int = 48) -> int:
    now = now or datetime.now(timezone.utc)
    since = now - timedelta(hours=lookback_hours)
    rows = (await db.execute(
        select(AnalyticsEvent).where(AnalyticsEvent.created_at >= since, AnalyticsEvent.event_type.in_(FLOW_TYPES))
        .order_by(AnalyticsEvent.created_at)
    )).scalars().all()

    # one attempt = the events of a session at a café from its latest "started" on
    attempts: dict[tuple[str, str | None], list[AnalyticsEvent]] = defaultdict(list)
    for e in rows:
        key = (e.session_id, str(e.cafe_id) if e.cafe_id else None)
        if e.event_type == "booking_flow_started":
            attempts[key] = [e]
        elif key in attempts:
            attempts[key].append(e)

    todo: list[tuple[str, AnalyticsEvent, str, datetime]] = []
    for (session, cafe), evs in attempts.items():
        types = {e.event_type for e in evs}
        last = _aware(evs[-1].created_at)
        if "booking_completed" in types or "booking_abandoned" in types:
            continue
        if now - last < timedelta(minutes=IDLE_MINUTES):
            continue  # still deciding
        step = "started"
        for t, name in STEP_ORDER:
            if t in types:
                step = name
        todo.append((f"{session}:{cafe}:{int(_aware(evs[0].created_at).timestamp())}", evs[0], step, last))

    seen = await _already(db, "booking_abandoned", [r for r, *_ in todo])
    n = 0
    for ref, first, step, last in todo:
        if ref in seen:
            continue
        db.add(AnalyticsEvent(
            session_id=first.session_id, user_id=first.user_id, event_type="booking_abandoned", cafe_id=first.cafe_id,
            device=first.device, city=first.city,
            event_metadata={"ref": ref, "derived": True, "step": step}, created_at=last,
        ))
        n += 1
    await db.commit()
    return n


async def purge_old(db: AsyncSession, now: datetime | None = None) -> int:
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=RETENTION_DAYS)
    res = await db.execute(
        delete(AnalyticsEvent).where(AnalyticsEvent.created_at < cutoff, AnalyticsEvent.event_type.not_in(tuple(SERVICE_EVENT_TYPES)))
    )
    await db.commit()
    return res.rowcount or 0
