"""Counter reservations and event holds. The rule they all keep: Khelo stays the front door.

- A reservation for a later day is free, labelled, never takes money, and cannot swallow a whole setup.
- A reservation nobody claims gives its seat back to online booking.
- An event hold blocks Khelo and walk-ins, shows its reason, and never cancels a paid Khelo booking.
"""
from datetime import date, time, timedelta
from uuid import uuid4

import pytest

from app.core.time import now_ist
from app.models.booking import Booking, BookingStatus
from app.models.counter import CounterSession
from app.repositories.booking_repository import BookingRepository
from app.services import counter_service as cs
from tests.conftest import auth_headers, create_test_user
from tests.test_counter import API, TOMORROW, _client, _setup


@pytest.mark.asyncio
async def test_future_reservation_needs_a_label_and_takes_no_money(db_session):
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=4)
    base = {"tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "date": TOMORROW, "from_time": "14:00"}
    async with _client() as c:
        no_label = await c.post(f"{API}/sessions", headers=auth_headers(owner), json=base)
        assert no_label.status_code == 400 and "who the reservation is for" in no_label.text
        paid = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**base, "reserved_for": "friend", "pay_mode": "cash"})
        assert paid.status_code == 400 and "Khelo" in paid.text
        ok = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**base, "reserved_for": "owner", "name": "Me"})
        assert ok.status_code == 200 and ok.json()["data"]["status"] == "held"
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]
        assert [r["reserved_for"] for r in up["reservations"]] == ["owner"]
        far = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            **base, "machine_no": 2, "date": (date.today() + timedelta(days=90)).isoformat(), "reserved_for": "friend"})
        assert far.status_code == 400 and "days ahead" in far.text


@pytest.mark.asyncio
async def test_reservations_cannot_swallow_the_whole_setup(db_session):
    # 4 machines: at most 2 can be reserved at the same moment, the rest stay open for Khelo
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=4)
    base = {"tier_id": str(tier.id), "minutes": 60, "date": TOMORROW, "from_time": "14:00", "reserved_for": "friend"}
    async with _client() as c:
        assert (await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**base, "machine_no": 1})).status_code == 200
        assert (await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**base, "machine_no": 2})).status_code == 200
        third = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**base, "machine_no": 3})
        assert third.status_code == 400 and "Hold for an event" in third.text


@pytest.mark.asyncio
async def test_a_reservation_nobody_claims_gives_the_seat_back(db_session):
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    now = now_ist()
    nm = cs.minutes_of(now.timetz().replace(tzinfo=None))
    if nm < 120 or nm > 22 * 60:
        pytest.skip("needs a clock time that leaves room before and after now")
    s = CounterSession(cafe_id=cafe.id, tier_id=tier.id, machine_no=1, session_date=now.date(), start_time=cs.to_time(nm - 60),
                       end_time=cs.to_time(nm + 30), kind="timed", status="held", planned_minutes=90, controllers=1, payments=[])
    db_session.add(s)
    await db_session.commit()
    assert cs.held_released(s, now) is True
    assert await cs.counter_intervals(db_session, tier.id, now.date(), now) == []


@pytest.mark.asyncio
async def test_event_hold_blocks_online_and_walkins_and_shows_the_reason(db_session):
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    when = dict(session_date=date.today() + timedelta(days=1), start_time=time(16, 0), end_time=time(18, 0))
    async with _client() as c:
        h = await c.post(f"{API}/holds", headers=auth_headers(owner), json={
            "items": [{"tier_id": str(tier.id)}], "date": TOMORROW, "from_time": "16:00", "to_time": "20:00", "reason": "Tekken night"})
        assert h.status_code == 200, h.text
        assert h.json()["data"]["online_seats_blocked"] == {"PC": 2}
        w = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "date": TOMORROW, "from_time": "17:00", "reserved_for": "friend"})
        assert w.status_code == 400 and "Tekken night" in w.text
        sl = (await c.get(f"{API}/slots?tier_id={tier.id}&machine_no=1&minutes=60&date={TOMORROW}", headers=auth_headers(owner))).json()["data"]
        assert next(x for x in sl if x["label"] == "17:00")["reason"] == "Event"
        assert await BookingRepository(db_session).get_overlapping_bookings_count(tier.id, **when) == 2
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]
        assert up["events"][0]["reason"] == "Tekken night"
        assert (await c.delete(f"{API}/holds/{up['events'][0]['id']}", headers=auth_headers(owner))).status_code == 200
    assert await BookingRepository(db_session).get_overlapping_bookings_count(tier.id, **when) == 0


@pytest.mark.asyncio
async def test_event_hold_never_cancels_a_paid_khelo_booking(db_session):
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    gamer = await create_test_user(db_session, full_name="Online Gamer")
    await db_session.flush()
    db_session.add(Booking(
        id=uuid4(), booking_reference=f"GC-{uuid4().hex[:8].upper()}", gamer_id=gamer.id, cafe_id=cafe.id,
        hardware_tier_id=tier.id, session_date=date.today() + timedelta(days=1), start_time=time(17, 0), end_time=time(18, 0),
        duration_hours=1.0, base_amount=100, discount_amount=0, gateway_fee=0, total_amount=100, convenience_fee=0,
        status=BookingStatus.CONFIRMED))
    await db_session.commit()
    async with _client() as c:
        r = await c.post(f"{API}/holds", headers=auth_headers(owner), json={
            "items": [{"tier_id": str(tier.id)}], "date": TOMORROW, "from_time": "16:00", "to_time": "20:00", "reason": "Private party"})
        assert r.status_code == 400 and "Khelo booking Online" in r.text
        later = await c.post(f"{API}/holds", headers=auth_headers(owner), json={
            "items": [{"tier_id": str(tier.id)}], "date": TOMORROW, "from_time": "18:00", "to_time": "20:00", "reason": "Private party"})
        assert later.status_code == 200, later.text


@pytest.mark.asyncio
async def test_hold_of_some_machines_floor_and_rename(db_session):
    owner, cafe, tier = await _setup(db_session, seats=3, bookable=1)    # 2 machines are the café's own walk-in machines
    async with _client() as c:
        today = date.today().isoformat()
        h = await c.post(f"{API}/holds", headers=auth_headers(owner), json={
            "items": [{"tier_id": str(tier.id), "machine_nos": [3]}], "date": today, "from_time": "00:00", "to_time": "23:59", "reason": "Repair test"})
        assert h.status_code == 200, h.text
        f = (await c.get(f"{API}/floor", headers=auth_headers(owner))).json()["data"]["setups"][0]["machines"]
        assert [m["state"] for m in f] == ["free", "free", "event"] and f[2]["event"]["reason"] == "Repair test"
        bad = await c.post(f"{API}/holds", headers=auth_headers(owner), json={
            "items": [{"tier_id": str(tier.id)}], "date": today, "from_time": "10:00", "to_time": "09:00", "reason": "x y"})
        assert bad.status_code == 400
        rn = await c.patch(f"{API}/setups/{tier.id}", headers=auth_headers(owner), json={"name": "PC Sofa"})
        assert rn.status_code == 200 and rn.json()["data"]["name"] == "PC Sofa"
        f2 = (await c.get(f"{API}/floor", headers=auth_headers(owner))).json()["data"]["setups"][0]
        assert f2["name"] == "PC Sofa" and f2["machines"][0]["label"] == "PC Sofa 1"
