"""Behaviour layer, phase 1a: sign-up consent record, stitching, opt-out."""
import pytest
from sqlalchemy import select

from app.models.analytics_event import AnalyticsEvent
from app.models.tracking_consent import TrackingConsent
from tests.conftest import auth_headers, create_test_user

EV = "/api/v1/analytics/events"


async def _events(db, session_id):
    return (await db.execute(select(AnalyticsEvent).where(AnalyticsEvent.session_id == session_id))).scalars().all()


@pytest.mark.asyncio
async def test_new_event_types_accepted(async_client, db_session):
    for t in ("app_opened", "filter_applied", "cafe_saved", "cafe_skipped", "slot_selected"):
        r = await async_client.post(EV, json={"sessionId": "s-new", "eventType": t, "metadata": {"a": 1}})
        assert r.status_code == 204, t
    assert len(await _events(db_session, "s-new")) == 5


@pytest.mark.asyncio
async def test_register_records_signup_consent(async_client, db_session):
    r = await async_client.post("/api/v1/auth/register", json={
        "email": "newbie@test.com", "password": "Password123!", "fullName": "New Bie",
        "phoneNumber": "9876543210", "sessionId": "s-reg",
    })
    assert r.status_code in (200, 201), r.text
    from app.models.user import User
    uid = (await db_session.execute(select(User.id).where(User.email == "newbie@test.com"))).scalar_one()
    rows = (await db_session.execute(select(TrackingConsent).where(TrackingConsent.user_id == uid))).scalars().all()
    assert [(x.status, x.source) for x in rows] == [("accepted", "signup")]
    assert rows[0].version


@pytest.mark.asyncio
async def test_signin_stitches_earlier_anonymous_events(async_client, db_session):
    for t in ("page_view", "search_performed"):
        await async_client.post(EV, json={"sessionId": "s-stitch", "eventType": t})
    u = await create_test_user(db_session)
    await db_session.commit()
    r = await async_client.post(EV, headers=auth_headers(u), json={"sessionId": "s-stitch", "eventType": "signin_completed"})
    assert r.status_code == 204
    rows = await _events(db_session, "s-stitch")
    assert len(rows) == 3 and all(x.user_id == u.id for x in rows)


@pytest.mark.asyncio
async def test_opt_out_stops_activity_and_deletes_it_but_keeps_service_events(async_client, db_session):
    u = await create_test_user(db_session)
    await db_session.commit()
    h = auth_headers(u)
    for t in ("page_view", "venue_viewed", "booking_completed"):
        await async_client.post(EV, headers=h, json={"sessionId": "s-out", "eventType": t})
    # an anonymous event from the same browser, from before sign-in
    await async_client.post(EV, json={"sessionId": "s-out", "eventType": "search_performed"})

    r = await async_client.put("/api/v1/analytics/consent/personalised", headers=h, json={"on": False})
    assert r.status_code == 200
    assert r.json()["data"]["personalised"] is False and r.json()["data"]["deleted"] == 3
    assert {x.event_type for x in await _events(db_session, "s-out")} == {"booking_completed"}

    # further activity from this user is dropped, a completed booking still lands
    await async_client.post(EV, headers=h, json={"sessionId": "s-out", "eventType": "page_view"})
    await async_client.post(EV, headers=h, json={"sessionId": "s-out", "eventType": "booking_completed"})
    types = sorted(x.event_type for x in await _events(db_session, "s-out"))
    assert types == ["booking_completed", "booking_completed"]


@pytest.mark.asyncio
async def test_opt_back_in_resumes_tracking(async_client, db_session):
    u = await create_test_user(db_session)
    await db_session.commit()
    h = auth_headers(u)
    await async_client.put("/api/v1/analytics/consent/personalised", headers=h, json={"on": False})
    await async_client.put("/api/v1/analytics/consent/personalised", headers=h, json={"on": True})
    await async_client.post(EV, headers=h, json={"sessionId": "s-back", "eventType": "page_view"})
    assert len(await _events(db_session, "s-back")) == 1


@pytest.mark.asyncio
async def test_existing_user_card_ack_recorded_once_and_never_overrides_opt_out(async_client, db_session):
    u = await create_test_user(db_session)
    await db_session.commit()
    h = auth_headers(u)
    s = (await async_client.get("/api/v1/analytics/consent", headers=h)).json()["data"]
    assert s["informed"] is False and s["personalised"] is True  # existing users keep being tracked meanwhile
    r = await async_client.post("/api/v1/analytics/consent", headers=h, json={"status": "acknowledged"})
    assert r.json()["data"]["informed"] is True
    await async_client.put("/api/v1/analytics/consent/personalised", headers=h, json={"on": False})
    await async_client.post("/api/v1/analytics/consent", headers=h, json={"status": "acknowledged"})
    assert (await async_client.get("/api/v1/analytics/consent", headers=h)).json()["data"]["personalised"] is False


@pytest.mark.asyncio
async def test_consent_endpoints_need_login_and_reject_bad_status(async_client, db_session):
    assert (await async_client.get("/api/v1/analytics/consent")).status_code in (401, 403)
    u = await create_test_user(db_session)
    await db_session.commit()
    r = await async_client.post("/api/v1/analytics/consent", headers=auth_headers(u), json={"status": "opted_out"})
    assert r.status_code == 400
