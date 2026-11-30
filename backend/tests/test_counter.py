"""The Counter: walk-in sessions, money, tally, and the shared seat maths.

The two things that must never be wrong:
  1. the tally difference is 0 (every rupee is accounted for), and
  2. a walk-in never lets Khelo sell a seat that is taken, nor takes a seat Khelo already sold.
"""
from datetime import date, time, timedelta
from uuid import uuid4

import pytest
from httpx import AsyncClient, ASGITransport

from app.main import app
from app.models.booking import Booking, BookingStatus
from app.models.cafe import Cafe, VerificationStatus
from app.models.hardware_tier import HardwareTier
from app.models.user import UserRole
from app.repositories.booking_repository import BookingRepository
from tests.conftest import auth_headers, create_test_user

API = "/api/v1/owner/counter"
TOMORROW = (date.today() + timedelta(days=1)).isoformat()
YESTERDAY = (date.today() - timedelta(days=1)).isoformat()


async def _setup(db, seats=2, bookable=2, name="Cafe"):
    owner = await create_test_user(db, role=UserRole.CAFE_OWNER, full_name="Owner")
    await db.flush()
    cafe = Cafe(
        id=uuid4(), owner_id=owner.id, name=name, address_line1="1 Test St", city="Hyderabad", state="Telangana",
        pincode="500032", phone_number="+919876543210", verification_status=VerificationStatus.VERIFIED, is_active=True,
        opening_time=time(8, 0), closing_time=time(23, 59), bookable_stations=seats)
    db.add(cafe)
    tier = HardwareTier(
        id=uuid4(), cafe_id=cafe.id, name="PC", specs={}, price_per_hour=100.0, total_seats=seats,
        app_bookable_seats=bookable, active_seats_count=seats, is_active=True)
    db.add(tier)
    await db.commit()
    return owner, cafe, tier


def _client():
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


async def _day(c, owner, day=None):
    r = await c.get(f"{API}/day" + (f"?date={day}" if day else ""), headers=auth_headers(owner))
    assert r.status_code == 200, r.text
    return r.json()["data"]


@pytest.mark.asyncio
async def test_walkin_paid_at_end_balances(db_session):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        r = await c.post(f"{API}/sessions", headers=auth_headers(owner),
                         json={"tier_id": str(tier.id), "machine_no": 1, "kind": "timed", "minutes": 60, "name": "Asha", "phone": "98765 43210"})
        assert r.status_code == 200, r.text
        sid = r.json()["data"]["id"]
        d = await _day(c, owner)
        assert d["tally"]["still_to_collect"] == 100.0 and d["tally"]["difference"] == 0
        r = await c.post(f"{API}/sessions/{sid}/end", headers=auth_headers(owner), json={"payments": [{"mode": "upi", "amt": 100}]})
        assert r.status_code == 200, r.text
        d = await _day(c, owner)
        t = d["tally"]
        assert (t["total"], t["upi"], t["still_to_collect"], t["difference"]) == (100.0, 100.0, 0.0, 0.0)
        assert d["rows"][0]["phone"] == "9876543210" and d["rows"][0]["name"] == "Asha"


@pytest.mark.asyncio
async def test_prepaid_then_discount_refunds_the_change_and_still_balances(db_session):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        r = await c.post(f"{API}/sessions", headers=auth_headers(owner),
                         json={"tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "pay_mode": "cash"})
        sid = r.json()["data"]["id"]
        r = await c.post(f"{API}/sessions/{sid}/end", headers=auth_headers(owner), json={"discount": 30, "reason": "regular"})
        assert r.status_code == 200, r.text
        t = (await _day(c, owner))["tally"]
        assert (t["total"], t["cash"], t["still_to_collect"], t["difference"]) == (70.0, 70.0, 0.0, 0.0)


@pytest.mark.asyncio
async def test_collect_later_for_a_finished_unpaid_entry(db_session):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        r = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={"tier_id": str(tier.id), "machine_no": 1, "minutes": 60})
        sid = r.json()["data"]["id"]
        await c.post(f"{API}/sessions/{sid}/end", headers=auth_headers(owner), json={})
        t = (await _day(c, owner))["tally"]
        assert t["still_to_collect"] == 100.0 and t["still_to_collect_finished"] == 100.0 and t["difference"] == 0
        r = await c.post(f"{API}/sessions/{sid}/collect", headers=auth_headers(owner), json={"mode": "card"})
        assert r.status_code == 200, r.text
        r = await c.post(f"{API}/sessions/{sid}/collect", headers=auth_headers(owner), json={"mode": "card"})
        assert r.status_code == 400 and r.json()["error"]["code"] == "NOTHING_DUE" if "error" in r.json() else r.status_code == 400
        t = (await _day(c, owner))["tally"]
        assert (t["card"], t["still_to_collect"], t["difference"]) == (100.0, 0.0, 0.0)


@pytest.mark.asyncio
async def test_notebook_entry_for_yesterday_is_not_in_today(db_session):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        r = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 120, "date": YESTERDAY, "from_time": "13:00", "pay_mode": "cash"})
        assert r.status_code == 200, r.text
        assert r.json()["data"]["status"] == "finished"
        assert (await _day(c, owner))["tally"]["total"] == 0
        y = await _day(c, owner, YESTERDAY)
        assert y["tally"]["total"] == 200.0 and y["tally"]["cash"] == 200.0 and y["tally"]["difference"] == 0


@pytest.mark.asyncio
async def test_walkin_cannot_take_the_seat_a_khelo_booking_needs(db_session):
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    gamer = await create_test_user(db_session, full_name="Online Gamer")
    await db_session.flush()
    db_session.add(Booking(
        id=uuid4(), booking_reference=f"GC-{uuid4().hex[:8].upper()}", gamer_id=gamer.id, cafe_id=cafe.id,
        hardware_tier_id=tier.id, session_date=date.today() + timedelta(days=1), start_time=time(10, 0), end_time=time(11, 0),
        duration_hours=1.0, base_amount=100, discount_amount=0, gateway_fee=0, total_amount=100, convenience_fee=0,
        status=BookingStatus.CONFIRMED))
    await db_session.commit()
    async with _client() as c:
        body = {"tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "date": TOMORROW, "reserved_for": "friend"}
        clash = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**body, "from_time": "10:30"})
        assert clash.status_code == 400 and "Khelo booking" in clash.text
        ok = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**body, "from_time": "11:00"})
        assert ok.status_code == 200 and ok.json()["data"]["status"] == "held"


@pytest.mark.asyncio
async def test_two_walkins_cannot_share_one_machine(db_session):
    owner, cafe, tier = await _setup(db_session, seats=6, bookable=6)
    async with _client() as c:
        body = {"tier_id": str(tier.id), "machine_no": 2, "minutes": 60, "date": TOMORROW, "reserved_for": "friend"}
        assert (await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**body, "from_time": "14:00"})).status_code == 200
        r = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**body, "from_time": "14:30"})
        assert r.status_code == 400 and "already taken" in r.text
        assert (await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**body, "machine_no": 3, "from_time": "14:30"})).status_code == 200


@pytest.mark.asyncio
async def test_walkins_reduce_online_availability_only_past_the_walkin_machines(db_session):
    # 2 machines, both sold online: every walk-in seat is an online seat
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    # 2 machines, only 1 sold online: one machine is the café's walk-in machine
    owner2, cafe2, tier2 = await _setup(db_session, seats=2, bookable=1, name="Cafe2")
    when = dict(session_date=date.today() + timedelta(days=1), start_time=time(16, 0), end_time=time(17, 0))
    async with _client() as c:
        for o, t in ((owner, tier), (owner2, tier2)):
            r = await c.post(f"{API}/sessions", headers=auth_headers(o),
                             json={"tier_id": str(t.id), "machine_no": 1, "minutes": 60, "date": TOMORROW, "reserved_for": "friend", "from_time": "16:00"})
            assert r.status_code == 200, r.text
    repo = BookingRepository(db_session)
    assert await repo.get_overlapping_bookings_count(tier.id, **when) == 1
    assert await repo.get_overlapping_bookings_count(tier2.id, **when) == 0


@pytest.mark.asyncio
async def test_another_cafe_cannot_touch_my_sessions(db_session):
    owner, cafe, tier = await _setup(db_session)
    other, _c2, _t2 = await _setup(db_session, name="Other")
    async with _client() as c:
        sid = (await c.post(f"{API}/sessions", headers=auth_headers(owner), json={"tier_id": str(tier.id), "machine_no": 1, "minutes": 60})).json()["data"]["id"]
        assert (await c.post(f"{API}/sessions/{sid}/end", headers=auth_headers(other), json={})).status_code == 404
        assert (await c.post(f"{API}/sessions", headers=auth_headers(other), json={"tier_id": str(tier.id), "machine_no": 1, "minutes": 60})).status_code == 404


@pytest.mark.asyncio
async def test_bad_phone_is_refused_and_close_needs_nobody_playing(db_session):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        bad = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={"tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "phone": "12345"})
        assert bad.status_code == 400 and "10 digits" in bad.text
        sid = (await c.post(f"{API}/sessions", headers=auth_headers(owner), json={"tier_id": str(tier.id), "machine_no": 1, "minutes": 60})).json()["data"]["id"]
        r = await c.post(f"{API}/close", headers=auth_headers(owner), json={"counted_cash": 0})
        assert r.status_code == 400 and "still playing" in r.text.lower()
        await c.post(f"{API}/sessions/{sid}/end", headers=auth_headers(owner), json={"payments": [{"mode": "cash", "amt": 100}]})
        r = await c.post(f"{API}/close", headers=auth_headers(owner), json={"counted_cash": 90})
        assert r.status_code == 200 and r.json()["data"]["difference"] == -10.0


@pytest.mark.asyncio
async def test_undo_end_and_delete_restore(db_session):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        sid = (await c.post(f"{API}/sessions", headers=auth_headers(owner), json={"tier_id": str(tier.id), "machine_no": 1, "minutes": 60})).json()["data"]["id"]
        await c.post(f"{API}/sessions/{sid}/end", headers=auth_headers(owner), json={"payments": [{"mode": "cash", "amt": 100}]})
        assert (await c.post(f"{API}/sessions/{sid}/reopen", headers=auth_headers(owner))).status_code == 200
        t = (await _day(c, owner))["tally"]
        assert t["cash"] == 0 and t["still_to_collect"] == 100.0 and t["difference"] == 0
        await c.delete(f"{API}/sessions/{sid}", headers=auth_headers(owner))
        assert (await _day(c, owner))["tally"]["total"] == 0
        await c.post(f"{API}/sessions/{sid}/restore", headers=auth_headers(owner))
        assert (await _day(c, owner))["tally"]["total"] == 100.0


@pytest.mark.asyncio
async def test_food_sale_counts_in_total_and_cash(db_session):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        r = await c.post(f"{API}/sales", headers=auth_headers(owner), json={"category": "food", "amount": 75, "mode": "cash"})
        assert r.status_code == 200
        t = (await _day(c, owner))["tally"]
        assert (t["total"], t["cash"], t["sales"], t["difference"]) == (75.0, 75.0, 75.0, 0.0)


@pytest.mark.asyncio
async def test_slot_map_greys_out_khelo_and_busy_times(db_session):
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    gamer = await create_test_user(db_session, full_name="Online Gamer")
    await db_session.flush()
    db_session.add(Booking(
        id=uuid4(), booking_reference=f"GC-{uuid4().hex[:8].upper()}", gamer_id=gamer.id, cafe_id=cafe.id,
        hardware_tier_id=tier.id, session_date=date.today() + timedelta(days=1), start_time=time(18, 0), end_time=time(19, 0),
        duration_hours=1.0, base_amount=100, discount_amount=0, gateway_fee=0, total_amount=100, convenience_fee=0,
        status=BookingStatus.CONFIRMED))
    await db_session.commit()
    async with _client() as c:
        await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "date": TOMORROW, "reserved_for": "friend", "from_time": "12:00"})
        r = await c.get(f"{API}/slots?tier_id={tier.id}&machine_no=1&minutes=60&date={TOMORROW}", headers=auth_headers(owner))
        assert r.status_code == 200, r.text
        by = {x["label"]: x for x in r.json()["data"]}
        assert by["12:00"]["reason"] == "Held" and by["12:30"]["reason"] == "Held"
        assert by["18:00"]["reason"] == "Khelo" and by["17:30"]["reason"] == "Khelo"
        assert by["14:00"]["ok"] and by["19:00"]["ok"]


@pytest.mark.asyncio
async def test_held_entry_cannot_start_on_a_machine_in_use(db_session):
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    async with _client() as c:
        # a hold for tomorrow on machine 1, then someone sits on machine 1 right now
        held = (await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "date": TOMORROW, "reserved_for": "friend", "from_time": "10:00"})).json()["data"]["id"]
        await c.post(f"{API}/sessions", headers=auth_headers(owner), json={"tier_id": str(tier.id), "machine_no": 1, "minutes": 120})
        r = await c.post(f"{API}/sessions/{held}/begin", headers=auth_headers(owner))
        assert r.status_code == 400 and "being used" in r.text
