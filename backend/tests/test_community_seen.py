"""The Community red dot is remembered on the account, so a second phone stays quiet."""
import pytest

from app.models.user import UserRole

from tests.test_drops import _client, _h, _user


@pytest.mark.asyncio
async def test_seen_follows_the_account():
    gamer = await _user(UserRole.GAMER, phone="9876500421")
    async with _client() as c:
        h = _h(gamer)
        assert (await c.get("/api/v1/community/this-week", headers=h)).json()["data"]["seen"] is None
        assert (await c.post("/api/v1/community/seen", headers=h, json={"seen": "p1|valorant-5v5-xqz"})).status_code == 200
        assert (await c.get("/api/v1/community/this-week", headers=h)).json()["data"]["seen"] == "p1|valorant-5v5-xqz"
        assert (await c.post("/api/v1/community/seen", json={"seen": "x"})).status_code in (401, 403)
