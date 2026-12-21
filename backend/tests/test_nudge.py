"""Behaviour layer PR4: one skippable question per booking, rotated, voluntary, erased with the account."""
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models.booking import BookingStatus
from app.models.user import UserRole
from app.models.user_pref_answer import UserPrefAnswer
from app.services import nudge_service as ns
from tests.conftest import auth_headers, create_test_user
from tests.test_account_deletion import _booking, _cafe_with_tier

N = "/api/v1/nudge"


async def _setup(db, status=BookingStatus.CONFIRMED, n=1):
    owner = await create_test_user(db, role=UserRole.CAFE_OWNER)
    gamer = await create_test_user(db, password="rightpass1")
    cafe, tier = await _cafe_with_tier(db, owner)
    bs = []
    for _ in range(n):
        b = _booking(gamer, cafe, tier, date(2026, 12, 22), status)
        db.add(b)
        bs.append(b)
    await db.commit()
    return gamer, bs


def test_questions_are_well_formed():
    assert [q["key"] for q in ns.QUESTIONS] == ["games", "squad", "food", "time", "length"]
    for q in ns.QUESTIONS:
        assert q["kind"] in ("single", "multi") and len(q["options"]) >= 4 and len({k for k, _ in q["options"]}) == len(q["options"])


@pytest.mark.asyncio
async def test_one_question_per_booking_then_rotates(async_client, db_session):
    gamer, (b1, b2) = await _setup(db_session, n=2)
    h = auth_headers(gamer)
    q = (await async_client.get(f"{N}/next?bookingId={b1.id}", headers=h)).json()["data"]["question"]
    assert q["key"] == "games" and q["kind"] == "multi" and len(q["options"]) == 8

    r = await async_client.post(f"{N}/answer", headers=h, json={"bookingId": str(b1.id), "questionKey": "games", "answer": ["valorant", "gta"]})
    assert r.status_code == 200, r.text
    # same booking: nothing more, only one at a time
    assert (await async_client.get(f"{N}/next?bookingId={b1.id}", headers=h)).json()["data"]["question"] is None
    # next booking gets the next question
    assert (await async_client.get(f"{N}/next?bookingId={b2.id}", headers=h)).json()["data"]["question"]["key"] == "squad"


@pytest.mark.asyncio
async def test_skip_counts_as_asked_and_is_stored_as_skipped(async_client, db_session):
    gamer, (b1, b2) = await _setup(db_session, n=2)
    h = auth_headers(gamer)
    assert (await async_client.post(f"{N}/answer", headers=h, json={"bookingId": str(b1.id), "questionKey": "games"})).status_code == 200
    row = (await db_session.execute(select(UserPrefAnswer).where(UserPrefAnswer.user_id == gamer.id))).scalars().one()
    assert row.skipped is True and row.answer == []
    assert (await async_client.get(f"{N}/next?bookingId={b2.id}", headers=h)).json()["data"]["question"]["key"] == "squad"  # not asked again


@pytest.mark.asyncio
async def test_validation_and_who_is_asked(async_client, db_session, monkeypatch):
    gamer, (b,) = await _setup(db_session)
    h = auth_headers(gamer)
    bad = [("games", ["nope"]), ("squad", ["solo"]), ("games", ["valorant"] * 0 + ["gta", "other", "bogus"])]
    for key, ans in bad:
        r = await async_client.post(f"{N}/answer", headers=h, json={"bookingId": str(b.id), "questionKey": key, "answer": ans})
        assert r.status_code == 400, (key, ans)           # wrong question / bad option
    assert (await db_session.execute(select(UserPrefAnswer).where(UserPrefAnswer.user_id == gamer.id))).first() is None

    # not paid, someone else's booking, or too old: no question
    g2, (pending,) = await _setup(db_session, status=BookingStatus.PENDING_PAYMENT)
    assert (await async_client.get(f"{N}/next?bookingId={pending.id}", headers=auth_headers(g2))).json()["data"]["question"] is None
    assert (await async_client.get(f"{N}/next?bookingId={b.id}", headers=auth_headers(g2))).json()["data"]["question"] is None
    old = await ns.next_question(db_session, gamer, b.id, now=datetime.now(timezone.utc) + timedelta(days=3))
    assert old is None


@pytest.mark.asyncio
async def test_not_asked_when_personalisation_is_off_and_single_means_one(async_client, db_session):
    gamer, (b1, b2) = await _setup(db_session, n=2)
    h = auth_headers(gamer)
    await async_client.post(f"{N}/answer", headers=h, json={"bookingId": str(b1.id), "questionKey": "games", "answer": ["cs2"]})
    r = await async_client.post(f"{N}/answer", headers=h, json={"bookingId": str(b2.id), "questionKey": "squad", "answer": ["solo", "two"]})
    assert r.status_code == 400                                   # single choice
    await async_client.put("/api/v1/analytics/consent/personalised", headers=h, json={"on": False})
    assert (await async_client.get(f"{N}/next?bookingId={b2.id}", headers=h)).json()["data"]["question"] is None


@pytest.mark.asyncio
async def test_answers_show_to_admin_export_and_vanish_with_the_account(async_client, db_session):
    gamer, (b,) = await _setup(db_session)
    h = auth_headers(gamer)
    await async_client.post(f"{N}/answer", headers=h, json={"bookingId": str(b.id), "questionKey": "games", "answer": ["valorant", "fifa"]})
    admin = await create_test_user(db_session, email="nudge-adm@khelo.test", role=UserRole.ADMIN)
    await db_session.commit()
    t = (await async_client.get(f"/api/v1/admin/behaviour/users/{gamer.id}/timeline", headers=auth_headers(admin, is_admin=True))).json()["data"]
    assert t["answers"][0]["answer"] == ["Valorant", "FIFA / EA FC"]
    mine = (await async_client.get("/api/v1/analytics/my-data", headers=h)).json()["data"]
    assert mine["preferenceAnswers"][0]["key"] == "games"
    # paid + upcoming booking blocks deletion; finish it first
    b.status = BookingStatus.COMPLETED
    await db_session.commit()
    r = await async_client.post("/api/v1/auth/delete-account", headers=h, json={"currentPassword": "rightpass1"})
    assert r.status_code == 200, r.text
    assert (await db_session.execute(select(UserPrefAnswer).where(UserPrefAnswer.user_id == gamer.id))).first() is None
