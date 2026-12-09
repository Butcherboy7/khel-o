"""Counter operations that must match what customers see on Khelo.

Active sessions vs later bookings, extending and undoing time, pay-link holds, and the customer-side availability
(one source of truth with the booking guard). The clock is frozen at 12:00 IST so these never depend on when they run.
"""
import asyncio
from datetime import date, datetime, time, timedelta, timezone
from uuid import uuid4

import pytest

from app.core.time import IST
from app.models.booking import Booking, BookingStatus
from app.models.counter import CounterSession
from app.services import counter_service as cs
from tests.conftest import auth_headers, create_test_user
from tests.test_counter import API, _client, _setup


class Clock:
    def __init__(self, hh=12, mm=0):
        self.day = datetime.now(IST).date()
        self.set(hh, mm)

    def set(self, hh, mm=0):
        self.now = datetime.combine(self.day, time(hh, mm), tzinfo=IST)

    def __call__(self):
        return self.now


@pytest.fixture
def clock(monkeypatch):
    c = Clock()
    import app.api.v1.counter as capi
    import app.services.counter_holds as ch
    import app.services.live_seats as live
    for mod in (cs, capi, ch, live):
        monkeypatch.setattr(mod, "now_ist", c)
    return c


def _today(clock):
    return clock.day.isoformat()


async def _start(c, owner, tier, machine, minutes, **extra):
    r = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
        "tier_id": str(tier.id), "machine_no": machine, "minutes": minutes, **extra})
    assert r.status_code == 200, r.text
    return r.json()["data"]["id"]


async def _availability(c, cafe, tier, day):
    r = await c.get(f"/api/v1/cafes/{cafe.id}/availability", params={"tier_id": str(tier.id), "date": day})
    assert r.status_code == 200, r.text
    return r.json()["data"]


def _full_at(data, minute):
    """Seats customers cannot book at this minute, from the availability response (sum of overlapping slots)."""
    lost = 0
    for b in data["bookedSlots"]:
        s = int(b["startTime"][:2]) * 60 + int(b["startTime"][3:5])
        e = int(b["endTime"][:2]) * 60 + int(b["endTime"][3:5])
        if s <= minute < e:
            lost += b.get("seatsCount", 1)
    return lost


# ---------------------------------------------------------------- 3. an active session does not block later bookings
@pytest.mark.asyncio
async def test_active_session_does_not_block_a_later_booking_on_the_same_machine(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=4)
    async with _client() as c:
        await _start(c, owner, tier, 1, 180)                       # playing 12:00 to 3 PM
        # 4 PM to 6 PM on the very machine that is occupied right now: allowed
        later = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 120, "date": _today(clock), "from_time": "16:00", "name": "Later Lad"})
        assert later.status_code == 200 and later.json()["data"]["status"] == "held"
        # but not while it is occupied
        clash = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "date": _today(clock), "from_time": "14:00"})
        assert clash.status_code == 400 and "already taken" in clash.text
        # the time strip for that machine: free right after the session, busy while playing, held at the reservation
        slots = (await c.get(f"{API}/slots", headers=auth_headers(owner), params={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "date": _today(clock)})).json()["data"]
        by = {s["minute"]: s for s in slots}
        assert by[13 * 60]["ok"] is False and by[15 * 60]["ok"] is True
        assert by[16 * 60]["ok"] is False and by[16 * 60]["reason"] == "Held"


# ---------------------------------------------------------------- 2. extending, and 1. undoing
@pytest.mark.asyncio
async def test_extend_is_blocked_by_a_reservation_on_that_machine_and_says_how_much_fits(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=4)
    async with _client() as c:
        sid = await _start(c, owner, tier, 1, 60)                  # 12:00 to 1 PM
        await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "date": _today(clock), "from_time": "14:00", "name": "Ravi"})
        ok = await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 30})
        assert ok.status_code == 200 and ok.json()["data"]["to"] == "13:30" and ok.json()["data"]["planned_minutes"] == 90
        blocked = await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 60})
        assert blocked.status_code == 400
        msg = blocked.json()["error"]["message"]
        assert "reserved" in msg and "Ravi" in msg and "2:00 PM" in msg and "up to 30 minutes" in msg
        assert (await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 30})).status_code == 200
        done = await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 30})
        assert done.status_code == 400 and "No more time" in done.text           # it now ends exactly when Ravi starts


@pytest.mark.asyncio
async def test_extend_cannot_overlap_a_paid_khelo_booking(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    gamer = await create_test_user(db_session, full_name="Online Player")
    db_session.add(Booking(
        id=uuid4(), booking_reference=f"EXT{uuid4().hex[:8].upper()}", gamer_id=gamer.id, cafe_id=cafe.id, hardware_tier_id=tier.id,
        seats_count=1, session_date=clock.day, start_time=time(13, 15), end_time=time(14, 0), duration_hours=0.75,
        base_amount=75, total_amount=75, status=BookingStatus.CONFIRMED))
    await db_session.commit()
    async with _client() as c:
        sid = await _start(c, owner, tier, 1, 60)
        r = await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 30})
        assert r.status_code == 400
        msg = r.json()["error"]["message"]
        assert "Khelo booking" in msg and "1:15 PM" in msg and "up to 15 minutes" in msg


@pytest.mark.asyncio
async def test_accidental_time_can_be_taken_back_but_never_time_already_played(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    async with _client() as c:
        sid = await _start(c, owner, tier, 1, 60)
        up = await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 30})
        assert up.json()["data"]["bill"] == 150.0                                  # 90 minutes at 100 an hour
        undo = await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": -30})
        assert undo.status_code == 200
        d = undo.json()["data"]
        assert d["to"] == "13:00" and d["planned_minutes"] == 60 and d["bill"] == 100.0
        # the +30 is added again, then they play on to 1:20 PM: 1:30 end, so only 9 minutes are left to take off
        await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 30})
        clock.set(13, 20)
        refused = await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": -30})
        assert refused.status_code == 400 and "most you can take off is 5 minutes" in refused.text
        assert (await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": -5})).status_code == 200
        # a session cannot be made shorter than the café's minimum, and 0 or 3 minutes are not changes
        for bad in (0, 3, -3):
            assert (await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": bad})).status_code == 422


@pytest.mark.asyncio
async def test_taking_time_back_frees_the_machine_for_khelo(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    async with _client() as c:
        sid = await _start(c, owner, tier, 1, 60)
        await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 60})     # until 2 PM
        assert _full_at(await _availability(c, cafe, tier, _today(clock)), 13 * 60 + 30) == 1
        await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": -60})
        data = await _availability(c, cafe, tier, _today(clock))
        assert _full_at(data, 13 * 60 + 30) == 0 and _full_at(data, 12 * 60 + 30) == 1


# ---------------------------------------------------------------- 4. customers see what the Counter sees
@pytest.mark.asyncio
async def test_two_occupied_machines_cannot_look_available_to_customers(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    async with _client() as c:
        a = await _start(c, owner, tier, 1, 180)
        b = await _start(c, owner, tier, 2, 180)
        data = await _availability(c, cafe, tier, _today(clock))
        assert data["appBookableSeats"] == 2 and _full_at(data, 13 * 60) == 2          # both taken: the slot is sold out
        assert _full_at(data, 16 * 60) == 0                                            # free again after they finish
        # the booking guard agrees with the slot list: one source of truth
        from app.repositories.booking_repository import BookingRepository
        assert await BookingRepository(db_session).get_overlapping_bookings_count(tier.id, clock.day, time(13, 0), time(14, 0)) == 2
        # when a session ends the seat comes back at once
        end = await c.post(f"{API}/sessions/{a}/end", headers=auth_headers(owner), json={"payments": []})
        assert end.status_code == 200
        assert _full_at(await _availability(c, cafe, tier, _today(clock)), 13 * 60) == 1
        await c.post(f"{API}/sessions/{b}/end", headers=auth_headers(owner), json={"payments": []})
        assert _full_at(await _availability(c, cafe, tier, _today(clock)), 13 * 60) == 0


@pytest.mark.asyncio
async def test_machines_kept_for_walkins_do_not_reduce_what_customers_can_book(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=2)                  # 2 machines are for walk-ins
    async with _client() as c:
        await _start(c, owner, tier, 1, 180)
        await _start(c, owner, tier, 2, 180)
        assert _full_at(await _availability(c, cafe, tier, _today(clock)), 13 * 60) == 0
        await _start(c, owner, tier, 3, 180)                                           # a third walk-in eats into Khelo's share
        assert _full_at(await _availability(c, cafe, tier, _today(clock)), 13 * 60) == 1


@pytest.mark.asyncio
async def test_reservations_and_events_show_as_taken_to_customers(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    async with _client() as c:
        await _start(c, owner, tier, 1, 120, date=_today(clock), from_time="16:00", name="Ravi")
        d = await _availability(c, cafe, tier, _today(clock))
        assert _full_at(d, 16 * 60 + 30) == 1 and _full_at(d, 15 * 60) == 0
        ev = await c.post(f"{API}/holds", headers=auth_headers(owner), json={
            "date": _today(clock), "from_time": "16:00", "to_time": "18:00", "reason": "Party", "items": [{"tier_id": str(tier.id), "machine_nos": [2]}]})
        assert ev.status_code == 200, ev.text
        assert _full_at(await _availability(c, cafe, tier, _today(clock)), 16 * 60 + 30) == 2     # Ravi on machine 1 plus the party on machine 2


@pytest.mark.asyncio
async def test_free_now_count_includes_people_playing_on_the_counter(db_session, clock):
    from app.services.live_seats import live_seats_for_cafes
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    async with _client() as c:
        await _start(c, owner, tier, 1, 60)
        live = await live_seats_for_cafes(db_session, [cafe])
        assert live[cafe.id]["tiers"][0]["freeNow"] == 1
        await _start(c, owner, tier, 2, 60)
        live = await live_seats_for_cafes(db_session, [cafe])
        assert live[cafe.id]["tiers"][0]["freeNow"] == 0


# ---------------------------------------------------------------- 5. pay-link holds: expire, cancel, never touch paid
async def _link_hold(c, owner, tier, clock, minutes_ttl=15, machine=1):
    return await _start(c, owner, tier, machine, 120, date=(clock.day + timedelta(days=1)).isoformat(), from_time="17:00",
                        name="Asha", phone="9876500044", pay_link_minutes=minutes_ttl)


@pytest.mark.asyncio
async def test_an_unpaid_pay_link_expires_and_the_seat_goes_back_to_khelo(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    tomorrow = (clock.day + timedelta(days=1)).isoformat()
    async with _client() as c:
        sid = await _link_hold(c, owner, tier, clock)
        assert _full_at(await _availability(c, cafe, tier, tomorrow), 17 * 60 + 30) == 1       # blocked while the link is alive
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"][0]
        left = datetime.fromisoformat(up["link_expires_at"]) - datetime.now(timezone.utc)
        assert timedelta(minutes=14) < left <= timedelta(minutes=15)                           # 15 minutes, not 24 hours
        row = await db_session.get(CounterSession, __import__("uuid").UUID(sid))
        row.pay_link_expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)            # the 15 minutes pass
        await db_session.commit()
        assert _full_at(await _availability(c, cafe, tier, tomorrow), 17 * 60 + 30) == 0       # released by itself
        assert (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"] == []


@pytest.mark.asyncio
async def test_cancelling_a_pay_link_releases_the_seat_or_keeps_it_only_when_asked(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=4)
    tomorrow = (clock.day + timedelta(days=1)).isoformat()
    async with _client() as c:
        gone = await _link_hold(c, owner, tier, clock, machine=1)
        kept = await _link_hold(c, owner, tier, clock, machine=2)
        assert _full_at(await _availability(c, cafe, tier, tomorrow), 17 * 60 + 30) == 2
        r1 = await c.post(f"{API}/sessions/{gone}/pay-link/cancel", headers=auth_headers(owner), json={"keep": False})
        assert r1.status_code == 200 and r1.json()["data"]["released"] is True
        assert _full_at(await _availability(c, cafe, tier, tomorrow), 17 * 60 + 30) == 1       # restored at once
        r2 = await c.post(f"{API}/sessions/{kept}/pay-link/cancel", headers=auth_headers(owner), json={"keep": True})
        assert r2.status_code == 200 and r2.json()["data"]["released"] is False
        row = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"][0]
        assert row["link_expires_at"] is None and row["id"] == kept                            # now a plain hold without money


@pytest.mark.asyncio
async def test_a_paid_booking_is_never_released_by_expiry_cancel_or_remove(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    tomorrow = (clock.day + timedelta(days=1)).isoformat()
    gamer = await create_test_user(db_session, full_name="Paid Customer")
    async with _client() as c:
        sid = await _link_hold(c, owner, tier, clock)
        booking = Booking(
            id=uuid4(), booking_reference=f"PAID{uuid4().hex[:8].upper()}", gamer_id=gamer.id, cafe_id=cafe.id, hardware_tier_id=tier.id,
            seats_count=1, session_date=clock.day + timedelta(days=1), start_time=time(17, 0), end_time=time(19, 0), duration_hours=2,
            base_amount=200, total_amount=200, status=BookingStatus.CONFIRMED)
        db_session.add(booking)
        row = await db_session.get(CounterSession, __import__("uuid").UUID(sid))
        row.linked_booking_id = booking.id
        row.pay_link_expires_at = datetime.now(timezone.utc) - timedelta(hours=1)               # long past
        await db_session.commit()
        assert _full_at(await _availability(c, cafe, tier, tomorrow), 17 * 60 + 30) == 1       # the paid booking still holds the seat
        cancel = await c.post(f"{API}/sessions/{sid}/pay-link/cancel", headers=auth_headers(owner), json={"keep": False})
        assert cancel.status_code == 400 and "already paid" in cancel.text
        remove = await c.delete(f"{API}/sessions/{sid}", headers=auth_headers(owner))
        assert remove.status_code == 400 and "paid on Khelo" in remove.text
        assert _full_at(await _availability(c, cafe, tier, tomorrow), 17 * 60 + 30) == 1


@pytest.mark.asyncio
async def test_an_abandoned_payment_also_lets_go_once_the_link_runs_out(db_session, clock):
    """They opened the link (a pending booking exists) and never paid: after the pay window and the link time, the seat is free."""
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    tomorrow = (clock.day + timedelta(days=1)).isoformat()
    gamer = await create_test_user(db_session, full_name="Wanderer")
    async with _client() as c:
        sid = await _link_hold(c, owner, tier, clock)
        b = Booking(
            id=uuid4(), booking_reference=f"ABN{uuid4().hex[:8].upper()}", gamer_id=gamer.id, cafe_id=cafe.id, hardware_tier_id=tier.id,
            seats_count=1, session_date=clock.day + timedelta(days=1), start_time=time(17, 0), end_time=time(19, 0), duration_hours=2,
            base_amount=200, total_amount=200, status=BookingStatus.PENDING_PAYMENT)
        db_session.add(b)
        row = await db_session.get(CounterSession, __import__("uuid").UUID(sid))
        row.linked_booking_id = b.id
        b.created_at = datetime.now(timezone.utc) - timedelta(minutes=40)                       # the 15 minute payment window is over
        row.pay_link_expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        await db_session.commit()
        assert _full_at(await _availability(c, cafe, tier, tomorrow), 17 * 60 + 30) == 0


# ---------------------------------------------------------------- 7. group reservation for later is all-or-nothing
@pytest.mark.asyncio
async def test_a_group_reserved_for_later_is_held_together_and_released_together(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=8, bookable=8)
    tomorrow = (clock.day + timedelta(days=1)).isoformat()
    async with _client() as c:
        ids = [await _start(c, owner, tier, n, 120, date=tomorrow, from_time="17:00", name="Squad", phone="9876500055", pay_link_minutes=30)
               for n in (1, 2, 3)]
        assert _full_at(await _availability(c, cafe, tier, tomorrow), 17 * 60 + 30) == 3
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"]
        assert len(up) == 1 and up[0]["count"] == 3 and sorted(up[0]["ids"]) == sorted(ids)      # one group row, one expiry
        for i in ids:
            assert (await c.post(f"{API}/sessions/{i}/pay-link/cancel", headers=auth_headers(owner), json={"keep": False})).status_code == 200
        assert _full_at(await _availability(c, cafe, tier, tomorrow), 17 * 60 + 30) == 0


# ---------------------------------------------------------------- 10. two people grabbing the same machine at once
@pytest.mark.asyncio
async def test_two_simultaneous_starts_cannot_take_the_same_machine(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=3, bookable=3)
    async with _client() as c1, _client() as c2:
        body = {"tier_id": str(tier.id), "machine_no": 1, "minutes": 60}
        r1, r2 = await asyncio.gather(
            c1.post(f"{API}/sessions", headers=auth_headers(owner), json=body),
            c2.post(f"{API}/sessions", headers=auth_headers(owner), json=body))
        assert sorted([r1.status_code, r2.status_code]) == [200, 400]


@pytest.mark.asyncio
async def test_extending_a_session_from_a_khelo_booking_changes_the_customers_booking_too(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=4)
    gamer = await create_test_user(db_session, full_name="Online Player")
    b = Booking(
        id=uuid4(), booking_reference=f"SYN{uuid4().hex[:8].upper()}", gamer_id=gamer.id, cafe_id=cafe.id, hardware_tier_id=tier.id,
        seats_count=1, session_date=clock.day, start_time=time(12, 0), end_time=time(13, 0), duration_hours=1,
        base_amount=100, total_amount=100, status=BookingStatus.CONFIRMED)
    db_session.add(b)
    await db_session.commit()
    async with _client() as c:
        sid = await _start(c, owner, tier, 1, 60)
        row = await db_session.get(CounterSession, __import__("uuid").UUID(sid))
        row.linked_booking_id = b.id
        await db_session.commit()
        assert (await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 30})).status_code == 200
        await db_session.refresh(b)
        assert b.end_time == time(13, 30) and float(b.duration_hours) == 1.5 and float(b.total_amount) == 100   # what they paid is untouched
        assert (await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": -30})).status_code == 200
        await db_session.refresh(b)
        assert b.end_time == time(13, 0) and float(b.duration_hours) == 1.0


@pytest.mark.asyncio
async def test_when_no_more_time_fits_the_message_says_when_the_machine_is_free_and_which_others_are(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=4)
    async with _client() as c:
        sid = await _start(c, owner, tier, 1, 60)                  # 12:00 to 1 PM
        await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "date": _today(clock), "from_time": "13:00", "name": "Ravi"})
        r = await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 30})
        assert r.status_code == 400
        msg = r.json()["error"]["message"]
        assert "No more time" in msg and "free again from 2:00 PM" in msg and "free now" in msg


async def _khelo(db_session, cafe, tier, gamer, start, end, status=BookingStatus.CHECKED_IN, seats=1):
    b = Booking(
        id=uuid4(), booking_reference=f"SYN{uuid4().hex[:8].upper()}", gamer_id=gamer.id, cafe_id=cafe.id, hardware_tier_id=tier.id,
        seats_count=seats, session_date=None, start_time=start, end_time=end, duration_hours=1,
        base_amount=100, total_amount=100, status=status)
    return b


@pytest.mark.asyncio
async def test_owner_can_extend_a_khelo_booking_and_the_money_is_a_counter_sale(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    gamer = await create_test_user(db_session, full_name="Online Player")
    b = await _khelo(db_session, cafe, tier, gamer, time(11, 30), time(12, 30))
    b.session_date = clock.day
    db_session.add(b)
    await db_session.commit()
    async with _client() as c:
        r = await c.post(f"{API}/khelo/{b.id}/extend", headers=auth_headers(owner), json={"minutes": 30, "amount": 75, "mode": "cash"})
        assert r.status_code == 200, r.text
        assert r.json()["data"]["to"] == "13:00" and r.json()["data"]["sale_id"]
        await db_session.refresh(b)
        assert b.end_time == time(13, 0) and float(b.duration_hours) == 1.5 and float(b.total_amount) == 100
        # money without a payment mode is refused, and nothing moves
        r = await c.post(f"{API}/khelo/{b.id}/extend", headers=auth_headers(owner), json={"minutes": 30, "amount": 75})
        assert r.status_code == 400
        await db_session.refresh(b)
        assert b.end_time == time(13, 0)


@pytest.mark.asyncio
async def test_khelo_extension_is_refused_when_the_next_booking_needs_the_seat(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    gamer = await create_test_user(db_session, full_name="Online Player")
    a = await _khelo(db_session, cafe, tier, gamer, time(11, 30), time(12, 30))
    nxt = await _khelo(db_session, cafe, tier, gamer, time(12, 30), time(13, 30), status=BookingStatus.CONFIRMED)
    for x in (a, nxt):
        x.session_date = clock.day
        db_session.add(x)
    await db_session.commit()
    async with _client() as c:
        r = await c.post(f"{API}/khelo/{a.id}/extend", headers=auth_headers(owner), json={"minutes": 30})
        assert r.status_code == 400 and "12:30 PM" in r.json()["error"]["message"]
        # a booking that has not been checked in cannot be extended yet
        r = await c.post(f"{API}/khelo/{nxt.id}/extend", headers=auth_headers(owner), json={"minutes": 30})
        assert r.status_code == 400 and r.json()["error"]["code"] == "NOT_PLAYING"


@pytest.mark.asyncio
async def test_an_agreed_hourly_price_changes_the_bill_for_that_customer_only(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=4)          # the setup costs ₹100 an hour
    async with _client() as c:
        special = await _start(c, owner, tier, 1, 60, rate=80, rate_reason="Influencer")
        usual = await _start(c, owner, tier, 2, 60)
        same = await _start(c, owner, tier, 3, 60, rate=100)                   # typing the usual price changes nothing
    from sqlalchemy import select
    rows = {str(s.id): s for s in (await db_session.execute(select(CounterSession))).scalars().all()}
    assert float(cs.bill_now(tier, rows[special], clock())) == 80 and rows[special].rate_reason == "Influencer"
    assert float(cs.bill_now(tier, rows[usual], clock())) == 100
    assert rows[same].rate_per_hour is None and float(cs.bill_now(tier, rows[same], clock())) == 100


@pytest.mark.asyncio
async def test_a_different_price_needs_a_reason(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=4)
    async with _client() as c:
        r = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={"tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "rate": 80})
        assert r.status_code == 400 and "why" in r.text.lower()
