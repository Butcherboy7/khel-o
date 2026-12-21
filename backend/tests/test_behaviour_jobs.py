"""Behaviour layer 1b: derived booking events, abandoned sweep, 12-month purge, deletion, export."""
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.models.analytics_event import AnalyticsEvent
from app.models.booking import BookingStatus
from app.models.review import Review
from app.models.user import UserRole
from app.services import behaviour_jobs
from tests.conftest import auth_headers, create_test_user
from tests.test_account_deletion import _booking, _cafe_with_tier

NOW = datetime(2026, 12, 21, 12, tzinfo=timezone.utc)


async def _events(db, **where):
    q = select(AnalyticsEvent)
    for k, v in where.items():
        q = q.where(getattr(AnalyticsEvent, k) == v)
    return (await db.execute(q)).scalars().all()


async def _world(db):
    owner = await create_test_user(db, role=UserRole.CAFE_OWNER)
    gamer = await create_test_user(db)
    cafe, tier = await _cafe_with_tier(db, owner)
    await db.commit()
    return gamer, cafe, tier


@pytest.mark.asyncio
async def test_booking_outcomes_become_events_once(db_session):
    gamer, cafe, tier = await _world(db_session)
    for status, reason in [(BookingStatus.CONFIRMED, None), (BookingStatus.COMPLETED, None),
                           (BookingStatus.NO_SHOW, None), (BookingStatus.CANCELLED, "Plans changed")]:
        b = _booking(gamer, cafe, tier, date(2026, 12, 21), status)
        b.cancellation_reason = reason
        b.updated_at = NOW
        db_session.add(b)
    await db_session.commit()

    assert await behaviour_jobs.derive_booking_events(db_session, now=NOW) > 0
    assert await behaviour_jobs.derive_booking_events(db_session, now=NOW) == 0  # idempotent (shared DB: counts include other tests' rows)
    kinds = sorted(e.event_type for e in await _events(db_session, user_id=gamer.id))
    # confirmed x3 (confirmed, completed, no-show were all paid), plus one each of the outcomes
    assert kinds == ["booking_cancelled", "booking_confirmed", "booking_confirmed", "booking_confirmed", "no_show", "visit_completed"]
    cancelled = [e for e in await _events(db_session, event_type="booking_cancelled", user_id=gamer.id)][0]
    assert cancelled.event_metadata["reason"] == "Plans changed" and cancelled.cafe_id == cafe.id


@pytest.mark.asyncio
async def test_rating_event_from_review(db_session):
    gamer, cafe, tier = await _world(db_session)
    db_session.add(Review(id=uuid4(), cafe_id=cafe.id, gamer_id=gamer.id, booking_id=uuid4(), rating=4, created_at=NOW, updated_at=NOW))
    await db_session.commit()
    await behaviour_jobs.derive_booking_events(db_session, now=NOW)
    mine = await _events(db_session, event_type="rating_submitted", user_id=gamer.id)
    assert len(mine) == 1 and mine[0].event_metadata["rating"] == 4


def _flow(db, session, cafe, minutes_ago, *types, user=None):
    for i, t in enumerate(types):
        db.add(AnalyticsEvent(session_id=session, user_id=user, event_type=t, cafe_id=cafe,
                              event_metadata={}, created_at=NOW - timedelta(minutes=minutes_ago - i)))


@pytest.mark.asyncio
async def test_abandoned_marks_idle_unfinished_with_the_step(db_session):
    gamer, cafe, tier = await _world(db_session)
    _flow(db_session, "s-slot", cafe.id, 120, "booking_flow_started", "slot_selected", user=gamer.id)
    _flow(db_session, "s-pay", cafe.id, 90, "booking_flow_started", "slot_selected", "payment_opened", "payment_dismissed")
    _flow(db_session, "s-done", cafe.id, 90, "booking_flow_started", "payment_opened", "booking_completed")
    _flow(db_session, "s-live", cafe.id, 10, "booking_flow_started", "slot_selected")   # still deciding
    await db_session.commit()

    await behaviour_jobs.mark_abandoned(db_session, now=NOW)
    assert await behaviour_jobs.mark_abandoned(db_session, now=NOW) == 0   # idempotent
    by = {e.session_id: e for e in await _events(db_session, event_type="booking_abandoned")}
    assert {"s-slot", "s-pay"} <= set(by) and not ({"s-done", "s-live"} & set(by))   # shared DB: other tests' sessions may be here too
    assert by["s-slot"].event_metadata["step"] == "slot" and by["s-slot"].user_id == gamer.id
    assert by["s-pay"].event_metadata["step"] == "payment"


@pytest.mark.asyncio
async def test_a_second_attempt_after_an_abandon_counts_separately(db_session):
    gamer, cafe, tier = await _world(db_session)
    _flow(db_session, "s-two", cafe.id, 300, "booking_flow_started")
    await db_session.commit()
    await behaviour_jobs.mark_abandoned(db_session, now=NOW)
    assert len(await _events(db_session, event_type="booking_abandoned", session_id="s-two")) == 1
    _flow(db_session, "s-two", cafe.id, 100, "booking_flow_started", "slot_selected")
    await db_session.commit()
    await behaviour_jobs.mark_abandoned(db_session, now=NOW)
    assert len(await _events(db_session, event_type="booking_abandoned", session_id="s-two")) == 2


@pytest.mark.asyncio
async def test_purge_keeps_service_events_and_recent_activity(db_session):
    old = NOW - timedelta(days=400)
    for t in ("page_view", "booking_confirmed"):
        db_session.add(AnalyticsEvent(session_id="s-purge-old", event_type=t, event_metadata={}, created_at=old))
    db_session.add(AnalyticsEvent(session_id="s-purge-new", event_type="page_view", event_metadata={}, created_at=NOW))
    await db_session.commit()
    assert await behaviour_jobs.purge_old(db_session, now=NOW) >= 1
    left = sorted((e.session_id, e.event_type) for e in await _events(db_session) if e.session_id.startswith("s-purge"))
    assert ("s-purge-old", "booking_confirmed") in left and ("s-purge-new", "page_view") in left and ("s-purge-old", "page_view") not in left


@pytest.mark.asyncio
async def test_browsers_cannot_write_server_events(async_client, db_session):
    for t in ("booking_confirmed", "booking_abandoned", "visit_completed", "no_show", "booking_cancelled", "rating_submitted"):
        r = await async_client.post("/api/v1/analytics/events", json={"sessionId": "s-spoof", "eventType": t})
        assert r.status_code == 204
    assert await _events(db_session, session_id="s-spoof") == []


@pytest.mark.asyncio
async def test_device_and_city_are_stored_as_columns(async_client, db_session):
    await async_client.post("/api/v1/analytics/events", headers={"user-agent": "Mozilla/5.0 (iPhone) Mobile"},
                            json={"sessionId": "s-col", "eventType": "search_performed", "metadata": {"city": "Hyderabad"}})
    e = (await _events(db_session, session_id="s-col"))[0]
    assert e.device == "mobile" and e.city == "Hyderabad"


@pytest.mark.asyncio
async def test_my_data_export_and_account_deletion_erase(async_client, db_session):
    user = await create_test_user(db_session, email="erase@real.com", password="rightpass1")
    await db_session.commit()
    h = auth_headers(user)
    await async_client.post("/api/v1/analytics/events", headers=h, json={"sessionId": "s-er", "eventType": "page_view", "metadata": {"path": "/"}})
    await async_client.post("/api/v1/analytics/events", json={"sessionId": "s-er", "eventType": "search_performed"})  # before sign-in
    db_session.add(AnalyticsEvent(session_id=behaviour_jobs.server_session(user.id), user_id=user.id, event_type="booking_confirmed",
                                  event_metadata={"ref": "x"}, created_at=NOW))
    await db_session.commit()

    r = await async_client.get("/api/v1/analytics/my-data", headers=h)
    d = r.json()["data"]
    assert {a["event"] for a in d["activity"]} == {"page_view", "search_performed", "booking_confirmed"}

    r = await async_client.post("/api/v1/auth/delete-account", headers=h, json={"currentPassword": "rightpass1"})
    assert r.status_code == 200, r.text
    mine = [e for e in await _events(db_session) if e.session_id in ("s-er", behaviour_jobs.server_session(user.id))]
    assert [e.event_type for e in mine] == ["booking_confirmed"]   # business record stays...
    assert mine[0].user_id is None                                 # ...pointing at no one
