"""Counter 2.0 hardening: the real-life mistakes a busy counter makes, and what the Counter must do about them."""
from datetime import timedelta
from uuid import UUID

import pytest
from sqlalchemy import select

from app.models.counter import CounterSession
from tests.conftest import auth_headers
from tests.test_counter import API, _client, _day, _setup
from tests.test_counter_operations import _start, clock  # noqa: F401  (clock is a fixture)


@pytest.mark.asyncio
async def test_the_same_notebook_line_typed_twice_is_refused(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=3, bookable=3)
    clock.set(18, 0)
    async with _client() as c:
        await _start(c, owner, tier, 1, 60, from_time="14:00", to_time="15:00", name="Ravi")
        r = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "from_time": "14:30", "to_time": "15:30"})
        assert r.status_code == 400 and r.json()["error"]["code"] == "ALREADY_WRITTEN", r.text
        assert "Ravi" in r.json()["error"]["message"]
        # another machine at the same time is a different customer: fine
        await _start(c, owner, tier, 2, 60, from_time="14:00", to_time="15:00")
        assert (await _day(c, owner))["tally"]["total"] == 200


@pytest.mark.asyncio
async def test_undo_of_a_removed_customer_is_refused_once_the_machine_is_given_away(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    async with _client() as c:
        sid = await _start(c, owner, tier, 1, 60)
        assert (await c.delete(f"{API}/sessions/{sid}", headers=auth_headers(owner))).status_code == 200
        await _start(c, owner, tier, 1, 60)                     # machine 1 given to the next walk-in
        r = await c.post(f"{API}/sessions/{sid}/restore", headers=auth_headers(owner))
        assert r.status_code == 400 and r.json()["error"]["code"] == "MACHINE_BUSY", r.text
        row = (await db_session.execute(select(CounterSession).where(CounterSession.id == UUID(sid)))).scalars().first()
        await db_session.refresh(row)
        assert row.status == "cancelled"                        # still removed, not silently doubled up


@pytest.mark.asyncio
async def test_close_day_explains_unpaid_customers_and_refuses_a_future_day(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    clock.set(20, 0)
    async with _client() as c:
        await _start(c, owner, tier, 1, 60, from_time="14:00", to_time="15:00", name="Sai")      # left without paying
        r = await c.post(f"{API}/close", headers=auth_headers(owner), json={"counted_cash": 0})
        assert r.status_code == 400 and r.json()["error"]["code"] == "UNPAID", r.text
        assert "Sai" in r.json()["error"]["message"] and "100" in r.json()["error"]["message"]
        r = await c.post(f"{API}/close", headers=auth_headers(owner), json={"counted_cash": 0, "accept_unpaid": True})
        assert r.status_code == 200, r.text
        assert (await _day(c, owner))["tally"]["still_to_collect"] == 100    # closing never wipes what is owed
        tomorrow = (clock.day + timedelta(days=1)).isoformat()
        r = await c.post(f"{API}/close", headers=auth_headers(owner), json={"counted_cash": 0, "date": tomorrow})
        assert r.status_code == 400 and r.json()["error"]["code"] == "FUTURE_DAY"


@pytest.mark.asyncio
async def test_a_double_tapped_sale_counts_once(db_session, clock):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        body = {"category": "drinks", "amount": 60, "mode": "cash", "note": "Coke"}
        a = (await c.post(f"{API}/sales", headers=auth_headers(owner), json=body)).json()["data"]
        b = (await c.post(f"{API}/sales", headers=auth_headers(owner), json=body)).json()["data"]
        assert a["id"] == b["id"] and b.get("duplicate") is True
        other = (await c.post(f"{API}/sales", headers=auth_headers(owner), json={**body, "note": "Water"})).json()["data"]
        assert other["id"] != a["id"]
        assert (await _day(c, owner))["tally"]["sales"] == 120


@pytest.mark.asyncio
async def test_a_machine_marked_not_working_cannot_be_started_and_never_while_in_use(db_session, clock):
    owner, cafe, tier = await _setup(db_session, seats=3, bookable=3)
    url = f"{API}/setups/{tier.id}/machines"
    async with _client() as c:
        sid = await _start(c, owner, tier, 2, 60)
        r = await c.patch(f"{url}/2/working", headers=auth_headers(owner), json={"working": False})
        assert r.status_code == 400 and r.json()["error"]["code"] == "IN_USE"
        r = await c.patch(f"{url}/3/working", headers=auth_headers(owner), json={"working": False})
        assert r.status_code == 200, r.text
        r = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={"tier_id": str(tier.id), "machine_no": 3, "minutes": 60})
        assert r.status_code == 400 and r.json()["error"]["code"] == "MACHINE_OFF"
        floor = (await c.get(f"{API}/floor", headers=auth_headers(owner))).json()["data"]
        m3 = [m for s in floor["setups"] for m in s["machines"] if m["no"] == 3][0]
        assert m3["state"] == "off"
        assert (await c.patch(f"{url}/3/working", headers=auth_headers(owner), json={"working": True})).status_code == 200
        await _start(c, owner, tier, 3, 60)
        assert sid


@pytest.mark.asyncio
async def test_players_only_change_the_price_when_the_setup_sells_coop(db_session, clock):
    owner, cafe, tier = await _setup(db_session)          # a plain PC setup, no co-op
    async with _client() as c:
        await _start(c, owner, tier, 1, 60, controllers=4)
        rows = (await _day(c, owner))["rows"]
        assert rows[0]["amount"] == 100 and rows[0]["controllers"] == 1


@pytest.mark.asyncio
async def test_every_payment_records_who_took_it(db_session, clock):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        sid = await _start(c, owner, tier, 1, 60, pay_mode="cash", pay_amount=50)
        r = await c.post(f"{API}/sessions/{sid}/end", headers=auth_headers(owner), json={"payments": [{"mode": "upi", "amt": 50}]})
        assert r.status_code == 200, r.text
        row = (await db_session.execute(select(CounterSession).where(CounterSession.id == UUID(sid)))).scalars().first()
        await db_session.refresh(row)
        assert [p.get("by") for p in row.payments] == [str(owner.id)] * 2


@pytest.mark.asyncio
async def test_money_taken_after_closing_flags_the_closed_day(db_session, clock):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        assert (await c.post(f"{API}/close", headers=auth_headers(owner), json={"counted_cash": 0})).status_code == 200
        assert (await _day(c, owner))["closed"]["changed"] is False
        await c.post(f"{API}/sales", headers=auth_headers(owner), json={"category": "food", "amount": 80, "mode": "cash"})
        assert (await _day(c, owner))["closed"]["changed"] is True


@pytest.mark.asyncio
async def test_counter_hears_new_khelo_bookings_and_warns_when_open_walkins_would_leave_no_seat(db_session, clock):
    from datetime import time
    from app.models.booking import BookingStatus
    from tests.conftest import create_test_user
    from tests.test_counter_operations import _khelo
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    gamer = await create_test_user(db_session, full_name="Online Player")
    b = await _khelo(db_session, cafe, tier, gamer, time(15, 0), time(16, 0), status=BookingStatus.CONFIRMED)
    b.session_date = clock.day
    db_session.add(b)
    await db_session.commit()
    async with _client() as c:
        a = (await c.get(f"{API}/alerts", headers=auth_headers(owner))).json()["data"]
        assert [x["ref"] for x in a["bookings"]] == [b.booking_reference]
        assert a["bookings"][0]["name"] == "Online Player" and a["bookings"][0]["from"] == "15:00"
        assert a["clashes"] == []
        await _start(c, owner, tier, 1, None, kind="open")           # until they leave: Khelo keeps it only an hour ahead
        assert (await c.get(f"{API}/alerts", headers=auth_headers(owner))).json()["data"]["clashes"] == []   # one seat still free at 3 PM
        await _start(c, owner, tier, 2, None, kind="open")
        cl = (await c.get(f"{API}/alerts", headers=auth_headers(owner))).json()["data"]["clashes"]
        assert len(cl) == 1 and cl[0]["from"] == "15:00" and sorted(cl[0]["machines"]) == ["PC 1", "PC 2"]


@pytest.mark.asyncio
async def test_half_way_the_floor_says_if_a_walkin_can_play_longer(db_session, clock):
    from datetime import time
    from app.models.booking import BookingStatus
    from tests.conftest import create_test_user
    from tests.test_counter_operations import _khelo
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    clock.set(16, 0)

    async def tile():
        floor = (await c.get(f"{API}/floor", headers=auth_headers(owner))).json()["data"]
        return floor["setups"][0]["machines"][0]["session"]

    async with _client() as c:
        sid = await _start(c, owner, tier, 1, 60)                 # 4 to 5 PM
        clock.set(16, 20)
        assert "half_way" not in await tile()                     # too early to ask
        clock.set(16, 31)
        t = await tile()
        assert t["half_way"] and t["room"] == 60 and t["blocked"] is None
        gamer = await create_test_user(db_session, full_name="Online Player")
        b = await _khelo(db_session, cafe, tier, gamer, time(17, 30), time(18, 30), status=BookingStatus.CONFIRMED)
        b.session_date = clock.day
        db_session.add(b)
        await db_session.commit()
        t = await tile()
        assert t["room"] == 30                                    # only up to 5:30
        b.start_time = time(17, 0)
        await db_session.commit()
        t = await tile()
        assert t["room"] == 0 and "5:00 PM" in t["blocked"], t["blocked"]
        r = await c.post(f"{API}/sessions/{sid}/extend", headers=auth_headers(owner), json={"minutes": 30})
        assert r.status_code == 400 and r.json()["error"]["code"] == "NO_SEAT"


@pytest.mark.asyncio
async def test_counter_never_shows_more_machines_than_the_seats_khelo_sells(db_session, clock):
    """XQZ's F1 Sim Racing is sold as 2 seats but has 4 machine records: the Counter must show 2."""
    from app.models.hardware_tier_unit import HardwareTierUnit
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    for n in range(1, 5):
        db_session.add(HardwareTierUnit(tier_id=tier.id, label=f"Racing Simulator {n}"))
        await db_session.flush()
    await db_session.commit()
    async with _client() as c:
        floor = (await c.get(f"{API}/floor", headers=auth_headers(owner))).json()["data"]
        labels = [m["label"] for m in floor["setups"][0]["machines"]]
        assert labels == ["Racing Simulator 1", "Racing Simulator 2"], labels
        r = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={"tier_id": str(tier.id), "machine_no": 3, "minutes": 60})
        assert r.status_code == 400 and r.json()["error"]["code"] == "MACHINE_OFF"


@pytest.mark.asyncio
async def test_open_walkin_is_asked_when_they_leave_and_khelo_frees_the_seat_after_that(db_session, clock):
    from datetime import time
    from app.models.booking import BookingStatus
    from tests.conftest import create_test_user
    from tests.test_counter_operations import _khelo
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    clock.set(15, 0)
    gamer = await create_test_user(db_session, full_name="Online Player")

    async def tile():
        floor = (await c.get(f"{API}/floor", headers=auth_headers(owner))).json()["data"]
        return floor["setups"][0]["machines"][0]["session"]

    async with _client() as c:
        sid = await _start(c, owner, tier, 1, None, kind="open")
        assert (await tile())["ask_leave"] is False                      # just sat down: too early to ask
        clock.set(15, 20)
        t = await tile()
        assert t["ask_leave"] is True and t["leave_by"] is None
        b = await _khelo(db_session, cafe, tier, gamer, time(17, 0), time(18, 0), status=BookingStatus.CONFIRMED)
        b.session_date = clock.day
        db_session.add(b)
        await db_session.commit()
        a = (await c.get(f"{API}/alerts", headers=auth_headers(owner))).json()["data"]
        assert len(a["clashes"]) == 1                                    # nobody said when they leave: warned
        r = await c.post(f"{API}/sessions/{sid}/leave-by", headers=auth_headers(owner), json={"at": "16:30"})
        assert r.status_code == 200 and r.json()["data"]["leave_by"] == "16:30", r.text
        t = await tile()
        assert t["ask_leave"] is False and t["leave_by"] == "16:30"
        a = (await c.get(f"{API}/alerts", headers=auth_headers(owner))).json()["data"]
        assert a["clashes"] == []                                        # leaves before 5 PM: Khelo's seat is safe
        bad = await c.post(f"{API}/sessions/{sid}/leave-by", headers=auth_headers(owner), json={"at": "15:00"})
        assert bad.status_code == 400 and bad.json()["error"]["code"] == "LEAVE_PAST"
        clock.set(16, 45)                                                # still here after the time they gave
        t = await tile()
        assert t["ask_leave"] is True and t["leave_by"] is None          # asked again
        r = await c.post(f"{API}/sessions/{sid}/leave-by", headers=auth_headers(owner), json={"minutes": 60})
        assert r.json()["data"]["leave_by"] == "17:45"
        r = await c.post(f"{API}/sessions/{sid}/leave-by", headers=auth_headers(owner), json={})
        assert r.json()["data"]["leave_by"] is None                      # can be cleared


@pytest.mark.asyncio
async def test_leave_time_only_applies_to_open_customers(db_session, clock):
    owner, cafe, tier = await _setup(db_session)
    async with _client() as c:
        sid = await _start(c, owner, tier, 1, 60)
        r = await c.post(f"{API}/sessions/{sid}/leave-by", headers=auth_headers(owner), json={"minutes": 30})
        assert r.status_code == 400 and r.json()["error"]["code"] == "NOT_OPEN"
