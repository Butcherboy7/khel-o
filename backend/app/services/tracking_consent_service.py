"""Who has switched off activity tracking, and what happens when they do.

Rules (agreed 2026-12-21):
- Before sign-up nothing identifies the person: behaviour events carry only a
  random browser id, so there is nothing to consent to or opt out of.
- Signing up under the notice, or tapping "Got it" on the one-time card, is
  recorded here. Existing users keep being tracked meanwhile.
- "Personalised recommendations" in Settings is the opt-out. Off means their
  activity events stop and the ones already stored are deleted.
- Service data (bookings, payments, visits) is never touched: it is the
  business record of what they paid for.
"""
from __future__ import annotations

import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.analytics_event import AnalyticsEvent
from app.models.tracking_consent import CONSENT_VERSION, SOURCES, STATUSES, TrackingConsent
from app.schemas.analytics import SERVICE_EVENT_TYPES


async def latest(db: AsyncSession, user_id: uuid.UUID) -> TrackingConsent | None:
    return (await db.execute(
        select(TrackingConsent)
        .where(TrackingConsent.user_id == user_id)
        .order_by(TrackingConsent.created_at.desc(), TrackingConsent.id)
        .limit(1)
    )).scalars().first()


async def is_opted_out(db: AsyncSession, user_id: uuid.UUID) -> bool:
    row = await latest(db, user_id)
    return row is not None and row.status == "opted_out"


async def record(db: AsyncSession, user_id: uuid.UUID, status: str, source: str, *, commit: bool = True) -> TrackingConsent:
    if status not in STATUSES or source not in SOURCES:
        raise ValueError("unknown consent status/source")
    row = TrackingConsent(user_id=user_id, status=status, source=source, version=CONSENT_VERSION)
    db.add(row)
    if commit:
        await db.commit()
    return row


async def delete_activity(db: AsyncSession, user_id: uuid.UUID) -> int:
    """Remove a person's activity events: theirs by id, plus what their browser
    recorded before they signed in. Service events (a completed booking) stay."""
    sessions = (await db.execute(
        select(AnalyticsEvent.session_id).where(AnalyticsEvent.user_id == user_id).distinct()
    )).scalars().all()
    keep = tuple(SERVICE_EVENT_TYPES)
    n = (await db.execute(
        delete(AnalyticsEvent).where(
            AnalyticsEvent.user_id == user_id,
            AnalyticsEvent.event_type.not_in(keep),
        )
    )).rowcount or 0
    if sessions:
        n += (await db.execute(
            delete(AnalyticsEvent).where(
                AnalyticsEvent.session_id.in_(sessions),
                AnalyticsEvent.user_id.is_(None),
                AnalyticsEvent.event_type.not_in(keep),
            )
        )).rowcount or 0
    return n


async def set_choice(db: AsyncSession, user_id: uuid.UUID, on: bool) -> dict:
    """The Settings toggle. Turning it off deletes the activity stored so far."""
    deleted = 0
    if on:
        await record(db, user_id, "opted_in", "settings", commit=False)
    else:
        await record(db, user_id, "opted_out", "settings", commit=False)
        deleted = await delete_activity(db, user_id)
    await db.commit()
    return {"personalised": on, "deleted": deleted}


async def state(db: AsyncSession, user_id: uuid.UUID) -> dict:
    """What the app needs to know: is tracking on, and has this person been told."""
    row = await latest(db, user_id)
    return {
        "personalised": row is None or row.status != "opted_out",
        "informed": row is not None,
        "version": CONSENT_VERSION,
    }
