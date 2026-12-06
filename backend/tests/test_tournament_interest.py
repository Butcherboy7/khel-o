"""'Count me in for the next tournament': logged in is one tap, logged out needs an email or number."""
import pytest
from sqlalchemy import delete

from app.database import AsyncSessionLocal
from app.models.tournament_interest import TournamentInterest
from app.models.user import UserRole

from tests.test_drops import _client, _h, _user


async def _clear():
    async with AsyncSessionLocal() as db:
        await db.execute(delete(TournamentInterest))
        await db.commit()


@pytest.mark.asyncio
async def test_logged_in_one_tap_uses_account_details_and_is_idempotent():
    await _clear()
    gamer = await _user(UserRole.GAMER, phone="9876500411")
    async with _client() as c:
        h = _h(gamer)
        assert (await c.get("/api/v1/tournaments/interest/me?game=valorant", headers=h)).json()["data"]["in"] is False
        for _ in range(2):
            r = await c.post("/api/v1/tournaments/interest", headers=h, json={"game": "valorant", "source": "valorant-champions"})
            assert r.status_code == 200, r.text
        assert (await c.get("/api/v1/tournaments/interest/me?game=valorant", headers=h)).json()["data"]["in"] is True
        admin = await _user(UserRole.ADMIN, phone="9876500412")
        rows = (await c.get("/api/v1/admin/tournament-interest?game=valorant", headers=_h(admin))).json()["data"]
        assert rows["total"] == 1 and rows["items"][0]["phone"] == "9876500411" and rows["items"][0]["source"] == "valorant-champions"


@pytest.mark.asyncio
async def test_logged_out_needs_valid_email_or_number():
    await _clear()
    async with _client() as c:
        assert (await c.post("/api/v1/tournaments/interest", json={"game": "valorant"})).status_code == 400
        assert (await c.post("/api/v1/tournaments/interest", json={"game": "valorant", "email": "nope"})).status_code == 400
        assert (await c.post("/api/v1/tournaments/interest", json={"game": "valorant", "phone": "123"})).status_code == 400
        assert (await c.post("/api/v1/tournaments/interest", json={"game": "valorant", "email": "A@B.com", "deviceId": "d1"})).status_code == 200
        # Same person again (case-insensitive) is not a second row.
        assert (await c.post("/api/v1/tournaments/interest", json={"game": "valorant", "email": "a@b.com", "deviceId": "d1"})).status_code == 200
        assert (await c.post("/api/v1/tournaments/interest", json={"game": "valorant", "phone": "+91 98765 00413", "deviceId": "d1"})).status_code == 200
        admin = await _user(UserRole.ADMIN, phone="9876500414")
        h = _h(admin)
        assert (await c.get("/api/v1/admin/tournament-interest", headers=h)).json()["data"]["total"] == 2
        csv_text = (await c.get("/api/v1/admin/tournament-interest/export.csv", headers=h)).text
        assert "a@b.com" in csv_text and "+919876500413" in csv_text
        gamer = await _user(UserRole.GAMER, phone="9876500415")
        assert (await c.get("/api/v1/admin/tournament-interest", headers=_h(gamer))).status_code in (401, 403)
