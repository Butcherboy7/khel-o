"""Behaviour layer PR3: dropout + warm lists, timeline, notes, masked contact, logged reveal."""
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.config import settings
from app.models.admin_audit_log import AdminAuditLog
from app.models.analytics_event import AnalyticsEvent
from app.models.booking import BookingStatus
from app.models.tracking_consent import TrackingConsent
from app.models.user import UserRole
from app.services import behaviour_people as bp
from tests.conftest import auth_headers, create_test_user
from tests.test_account_deletion import _booking, _cafe_with_tier

B = "/api/v1/admin/behaviour"


def test_masking():
    assert bp.mask_phone("+91 98765 43210") == "91••••3210"
    assert bp.mask_phone(None) is None and bp.mask_email("uzair@gmail.com") == "u••••@gmail.com"
    assert bp.mask_email("nonsense") is None


def test_describe_reads_like_a_sentence():
    assert bp.describe("search_performed", {"queryText": "gta 6", "resultCount": 0}, None) == 'Searched "gta 6" · 0 results'
    assert bp.describe("booking_abandoned", {"step": "payment"}, "Alpha") == "Left without paying at payment · Alpha"
    assert bp.describe("ui_action", {"action": "challenge_signup_started"}, None) == "Tapped · challenge signup started"
    assert bp.describe("booking_cancelled", {"reason": "plans"}, "Alpha") == 'Cancelled a booking · Alpha · "plans"'
    assert bp.describe("venue_viewed", {}, "Alpha") == "Opened a café · Alpha"


async def _admin(db, email="adm@khelo.test"):
    a = await create_test_user(db, email=email, role=UserRole.ADMIN)
    await db.commit()
    return a


def _ev(db, user, t, minutes_ago=5, cafe=None, **meta):
    db.add(AnalyticsEvent(session_id=f"s-{user.id.hex[:8]}", user_id=user.id, event_type=t, cafe_id=cafe, event_metadata=meta,
                          created_at=datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)))


@pytest.mark.asyncio
async def test_dropouts_started_but_never_paid_and_never_searched(async_client, db_session):
    admin = await _admin(db_session, "adm1@khelo.test")
    owner = await create_test_user(db_session, role=UserRole.CAFE_OWNER)
    cafe, tier = await _cafe_with_tier(db_session, owner)
    stuck = await create_test_user(db_session, full_name="Stuck Sam")
    stuck.phone_number = "9876543210"
    payer = await create_test_user(db_session, full_name="Paid Pia")
    quiet = await create_test_user(db_session, full_name="Quiet Quin")
    quiet.created_at = datetime.now(timezone.utc) - timedelta(days=2)
    searched = await create_test_user(db_session, full_name="Searched Sia")
    searched.created_at = datetime.now(timezone.utc) - timedelta(days=2)
    await db_session.commit()
    db_session.add(TrackingConsent(user_id=quiet.id, status="accepted", source="signup", version="t",
                                   created_at=datetime.now(timezone.utc) - timedelta(days=3)))
    _ev(db_session, stuck, "booking_flow_started", 90, cafe=cafe.id)
    _ev(db_session, stuck, "slot_selected", 80, cafe=cafe.id, time="18:00", date="2026-12-22")
    _ev(db_session, stuck, "booking_abandoned", 40, cafe=cafe.id, step="slot")
    _ev(db_session, payer, "booking_flow_started", 120, cafe=cafe.id)
    b = _booking(payer, cafe, tier, date(2026, 12, 22), BookingStatus.CONFIRMED)
    db_session.add(b)
    _ev(db_session, searched, "search_performed", 600, queryText="valorant", resultCount=2)
    await db_session.commit()

    r = await async_client.get(f"{B}/dropouts?days=30", headers=auth_headers(admin, is_admin=True))
    assert r.status_code == 200, r.text
    rows = {x["name"]: x for x in r.json()["data"]["rows"]}
    assert "Paid Pia" not in rows and "Searched Sia" not in rows
    assert rows["Stuck Sam"]["kind"] == "started_booking" and "stopped after picking a time" in rows["Stuck Sam"]["reason"]
    assert rows["Stuck Sam"]["lastStep"] == "Left without paying after picking a time · " + "Deletion Test Cafe"
    assert rows["Stuck Sam"]["phone"] == "98••••3210" and "@" not in (rows["Stuck Sam"]["email"] or "").split("@")[0][2:]
    assert rows["Quiet Quin"]["reason"] == "Signed up, never searched"


@pytest.mark.asyncio
async def test_never_searched_is_empty_before_the_notice_existed(db_session):
    # no signup consent rows => forward-only list has nothing to say about older sign-ups
    await create_test_user(db_session, full_name="Old Timer")
    await db_session.commit()
    import app.services.behaviour_people as m
    res = await m.dropouts(db_session, 30)
    if await m.tracking_start(db_session) is None:
        assert not [r for r in res["rows"] if r["kind"] == "never_searched"]


@pytest.mark.asyncio
async def test_warm_ranks_by_last_activity_and_flags_chase_now(async_client, db_session):
    admin = await _admin(db_session, "adm2@khelo.test")
    owner = await create_test_user(db_session, role=UserRole.CAFE_OWNER)
    cafe, tier = await _cafe_with_tier(db_session, owner)
    fresh = await create_test_user(db_session, full_name="Fresh Fay")
    stale = await create_test_user(db_session, full_name="Stale Sol")
    await db_session.commit()
    for u, days in ((fresh, 1), (stale, 30)):
        b = _booking(u, cafe, tier, date(2026, 12, 1), BookingStatus.COMPLETED)
        b.created_at = datetime.now(timezone.utc) - timedelta(days=days)
        db_session.add(b)
    _ev(db_session, fresh, "page_view", 60 * 24, path="/")
    await db_session.commit()

    h = auth_headers(admin, is_admin=True)
    rows = [x for x in (await async_client.get(f"{B}/warm", headers=h)).json()["data"]["rows"] if x["name"] in ("Fresh Fay", "Stale Sol")]
    assert [x["name"] for x in rows] == ["Fresh Fay", "Stale Sol"]
    assert rows[0]["chaseNow"] is False and rows[1]["chaseNow"] is True and rows[1]["idleDays"] >= 30
    chase = (await async_client.get(f"{B}/warm?chaseOnly=true", headers=h)).json()["data"]["rows"]
    assert "Stale Sol" in [x["name"] for x in chase] and "Fresh Fay" not in [x["name"] for x in chase]


@pytest.mark.asyncio
async def test_timeline_notes_and_logged_reveal(async_client, db_session, monkeypatch):
    named = await _admin(db_session, "named@khelo.test")
    other = await _admin(db_session, "other@khelo.test")
    person = await create_test_user(db_session, full_name="Real Person")
    person.phone_number = "9123456780"
    await db_session.commit()
    _ev(db_session, person, "search_performed", 30, queryText="fifa", resultCount=0)
    _ev(db_session, person, "booking_abandoned", 10, step="payment")
    await db_session.commit()
    hn, ho = auth_headers(named, is_admin=True), auth_headers(other, is_admin=True)
    monkeypatch.setattr(settings, "BEHAVIOUR_CONTACT_ADMIN_IDS", "named@khelo.test")

    t = (await async_client.get(f"{B}/users/{person.id}/timeline", headers=ho)).json()["data"]
    assert [e["text"] for e in t["events"]][0].startswith("Left without paying") and t["canSeeContact"] is False
    assert t["user"]["phone"] == "91••••6780"

    assert (await async_client.post(f"{B}/users/{person.id}/contact", headers=ho)).status_code == 403
    assert (await db_session.execute(select(AdminAuditLog).where(AdminAuditLog.action == "user.contact_view"))).first() is None

    r = await async_client.post(f"{B}/users/{person.id}/contact", headers=hn)
    assert r.status_code == 200 and r.json()["data"]["phone"] == "9123456780"
    log = (await db_session.execute(select(AdminAuditLog).where(AdminAuditLog.action == "user.contact_view"))).scalars().all()
    assert len(log) == 1 and log[0].entity_id == str(person.id) and log[0].admin_email == "named@khelo.test"
    await async_client.post(f"{B}/users/{person.id}/contact", headers=hn)
    assert len((await db_session.execute(select(AdminAuditLog).where(AdminAuditLog.action == "user.contact_view"))).scalars().all()) == 2  # every view

    r = await async_client.post(f"{B}/users/{person.id}/notes", headers=ho, json={"body": "Said the price felt high. Will try Saturday."})
    assert r.status_code == 201 and r.json()["data"]["notes"][0]["body"].startswith("Said the price")
    t = (await async_client.get(f"{B}/users/{person.id}/timeline", headers=ho)).json()["data"]
    assert len(t["notes"]) == 1 and t["notes"][0]["author"]


@pytest.mark.asyncio
async def test_everything_is_admin_only_and_empty_allowlist_means_nobody(async_client, db_session, monkeypatch):
    gamer = await create_test_user(db_session)
    adm = await _admin(db_session, "adm3@khelo.test")
    await db_session.commit()
    monkeypatch.setattr(settings, "BEHAVIOUR_CONTACT_ADMIN_IDS", "")
    for path in ("/dropouts", "/warm", f"/users/{gamer.id}/timeline"):
        assert (await async_client.get(B + path)).status_code in (401, 403)
        assert (await async_client.get(B + path, headers=auth_headers(gamer))).status_code == 403
    assert (await async_client.post(f"{B}/users/{gamer.id}/contact", headers=auth_headers(adm, is_admin=True))).status_code == 403
    assert (await async_client.get(f"{B}/users/{uuid4()}/timeline", headers=auth_headers(adm, is_admin=True))).status_code == 404


@pytest.mark.asyncio
async def test_deleting_an_account_removes_notes_about_them(async_client, db_session):
    adm = await _admin(db_session, "adm4@khelo.test")
    p = await create_test_user(db_session, email="noted@real.com", password="rightpass1")
    await db_session.commit()
    await async_client.post(f"{B}/users/{p.id}/notes", headers=auth_headers(adm, is_admin=True), json={"body": "called, no answer"})
    r = await async_client.post("/api/v1/auth/delete-account", headers=auth_headers(p), json={"currentPassword": "rightpass1"})
    assert r.status_code == 200, r.text
    from app.models.user_note import UserNote
    assert (await db_session.execute(select(UserNote).where(UserNote.user_id == p.id))).first() is None
