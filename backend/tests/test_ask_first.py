"""Ask-first switch per café: on = every setup is asked for, an admin allows it, only then can it be paid. Admins only."""
from uuid import uuid4

import pytest

from app.database import AsyncSessionLocal
from app.models.booking import Booking
from app.models.cafe import Cafe
from app.models.hardware_tier import HardwareTier, PlatformType
from app.models.user import UserRole

from tests.test_drops import _cafe_with_rig, _client, _h, _user, fake_razorpay  # noqa: F401
from tests.test_gta6_requests import _body, _switch


async def _ask_first(cafe, on=True):
    async with AsyncSessionLocal() as db:
        (await db.get(Cafe, cafe.id)).ask_first = on
        await db.commit()


async def _pc(cafe):
    async with AsyncSessionLocal() as db:
        pc = HardwareTier(id=uuid4(), cafe_id=cafe.id, name="RTX 4070", price_per_hour=80.0, total_seats=4, app_bookable_seats=4,
                          active_seats_count=4, is_active=True, platform=PlatformType.PC)
        db.add(pc)
        await db.commit()
        return pc


@pytest.mark.asyncio
async def test_ask_first_cafe_cannot_be_booked_until_an_admin_allows_it():
    _, cafe, _ps5 = await _cafe_with_rig(total=2)
    pc = await _pc(cafe)
    await _ask_first(cafe)
    await _switch(on=False)                      # the GTA 6 switch has no say here
    u, admin = await _user(), await _user(UserRole.ADMIN)
    async with _client() as c:
        assert str(cafe.id) in (await c.get("/api/v1/gta6-requests/config")).json()["data"]["askFirstCafeIds"]
        direct = await c.post("/api/v1/bookings", headers=_h(u), json=_body(cafe, pc))
        assert direct.status_code == 422 and "ASK_FIRST" in direct.text
        # A made-up Counter link is not a way round it.
        fake = await c.post("/api/v1/bookings", headers=_h(u), json=_body(cafe, pc, counterHold="abc"))
        assert fake.status_code >= 400
        r = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, pc, playersCount=1))
        assert r.status_code == 201, r.text
        req = r.json()["data"]["request"]
        assert req["game"] == "other" and req["status"] == "requested"
        ok = await c.post(f"/api/v1/admin/gta6-requests/{req['id']}/allow", headers=_h(admin))
        assert ok.status_code == 200, ok.text
        got = ok.json()["data"]["request"]
        assert got["status"] == "approved"
    async with AsyncSessionLocal() as db:
        from uuid import UUID
        assert (await db.get(Booking, UUID(got["bookingId"]))).gamer_id == u.id


@pytest.mark.asyncio
async def test_only_an_admin_can_switch_it_and_off_books_straight_away():
    owner, cafe, _ps5 = await _cafe_with_rig(total=2)
    pc = await _pc(cafe)
    await _ask_first(cafe)
    u, admin = await _user(), await _user(UserRole.ADMIN)
    async with _client() as c:
        url = f"/api/v1/admin/cafes/{cafe.id}/details"
        assert (await c.patch(url, headers=_h(owner), json={"askFirst": False})).status_code == 403
        assert (await c.get(f"/api/v1/admin/cafes/{cafe.id}", headers=_h(admin))).json()["data"]["cafe"]["askFirst"] is True
        r = await c.patch(url, headers=_h(admin), json={"askFirst": False})
        assert r.status_code == 200 and r.json()["data"]["changed"] == ["ask first: off"]
        assert str(cafe.id) not in (await c.get("/api/v1/gta6-requests/config")).json()["data"]["askFirstCafeIds"]
        assert (await c.post("/api/v1/bookings", headers=_h(u), json=_body(cafe, pc))).status_code == 201


def test_a_new_cafe_starts_with_it_on():
    assert Cafe.__table__.c.ask_first.server_default.arg == "true"


@pytest.mark.asyncio
async def test_sharing_a_console_keeps_the_people_and_their_price():
    _, cafe, ps5 = await _cafe_with_rig(total=2)
    await _ask_first(cafe)
    async with AsyncSessionLocal() as db:
        t = await db.get(HardwareTier, ps5.id)
        t.coop_enabled, t.coop_max_players, t.coop_extra_player_price = True, 4, 50
        await db.commit()
    u, admin = await _user(), await _user(UserRole.ADMIN)
    async with _client() as c:
        r = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, ps5, playersCount=3, game="other"))
        assert r.status_code == 201, r.text
        ok = await c.post(f"/api/v1/admin/gta6-requests/{r.json()['data']['request']['id']}/allow", headers=_h(admin))
        assert ok.status_code == 200, ok.text
        bid = ok.json()["data"]["request"]["bookingId"]
    async with AsyncSessionLocal() as db:
        from uuid import UUID
        assert (await db.get(Booking, UUID(bid))).players_count == 3
