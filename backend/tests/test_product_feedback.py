"""'One thing you'd love to see': signed-in players send a line, a few per day; only admins read them."""
import uuid

import pytest

from app.models.user import UserRole
from tests.conftest import auth_headers, create_test_user


async def _user(db, role=UserRole.GAMER):
    u = await create_test_user(db, email=f"fb_{uuid.uuid4().hex[:8]}@test.com", role=role, full_name="Riya Sharma")
    await db.commit()
    return u


@pytest.mark.asyncio
async def test_signed_out_cannot_send(async_client):
    res = await async_client.post("/api/v1/feedback", json={"text": "More PS5 cafes in Kukatpally"})
    assert res.status_code == 401


@pytest.mark.asyncio
async def test_player_sends_and_admin_reads(async_client, db_session):
    player = await _user(db_session)
    res = await async_client.post("/api/v1/feedback", json={"text": "  More   PS5 cafes in Kukatpally "}, headers=auth_headers(player))
    assert res.status_code == 201, res.text
    admin = await _user(db_session, UserRole.ADMIN)
    res = await async_client.get("/api/v1/admin/feedback", headers=auth_headers(admin, is_admin=True))
    assert res.status_code == 200, res.text
    row = next(r for r in res.json()["data"] if r["text"] == "More PS5 cafes in Kukatpally")
    assert row["name"] == "Riya Sharma" and row["source"] == "booking_pass"
    assert (await async_client.get("/api/v1/admin/feedback", headers=auth_headers(player))).status_code == 403


@pytest.mark.asyncio
async def test_empty_and_too_long_are_refused(async_client, db_session):
    player = await _user(db_session)
    h = auth_headers(player)
    assert (await async_client.post("/api/v1/feedback", json={"text": "  "}, headers=h)).status_code == 422
    assert (await async_client.post("/api/v1/feedback", json={"text": "x" * 301}, headers=h)).status_code == 422


@pytest.mark.asyncio
async def test_three_a_day(async_client, db_session):
    player = await _user(db_session)
    h = auth_headers(player)
    for i in range(3):
        assert (await async_client.post("/api/v1/feedback", json={"text": f"idea number {i}"}, headers=h)).status_code == 201
    res = await async_client.post("/api/v1/feedback", json={"text": "one more idea"}, headers=h)
    assert res.status_code in (400, 422) and "FEEDBACK_LIMIT" in res.text
