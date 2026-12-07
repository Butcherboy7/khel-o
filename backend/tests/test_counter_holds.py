"""Counter reservations and event holds. The rule they all keep: Khelo stays the front door.

- A reservation for a later day is free, name optional, never takes money, and cannot swallow a whole setup.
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
async def test_future_reservation_takes_no_money_and_a_name_is_optional(db_session):
    owner, cafe, tier = await _setup(db_session, seats=4, bookable=4)
    base = {"tier_id": str(tier.id), "machine_no": 1, "minutes": 60, "date": TOMORROW, "from_time": "14:00"}
    async with _client() as c:
        plain = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**base, "machine_no": 4})   # no label, no name: fine
        assert plain.status_code == 200 and plain.json()["data"]["status"] == "held"
        paid = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**base, "reserved_for": "friend", "pay_mode": "cash"})
        assert paid.status_code == 400 and "Khelo" in paid.text
        ok = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={**base, "reserved_for": "owner", "name": "Me"})
        assert ok.status_code == 200 and ok.json()["data"]["status"] == "held"
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]
        assert sorted(r["reserved_for"] for r in up["reservations"]) == ["other", "owner"]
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


@pytest.mark.asyncio
async def test_rename_one_machine_keeps_every_session_on_its_machine(db_session):
    owner, cafe, tier = await _setup(db_session, seats=3, bookable=3)
    async with _client() as c:
        s1 = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={"tier_id": str(tier.id), "machine_no": 3, "minutes": 60, "name": "Ravi"})
        assert s1.status_code == 200, s1.text
        r = await c.patch(f"{API}/setups/{tier.id}/machines/1", headers=auth_headers(owner), json={"name": "Zebra Sofa"})
        assert r.status_code == 200, r.text
        dup = await c.patch(f"{API}/setups/{tier.id}/machines/2", headers=auth_headers(owner), json={"name": "zebra sofa"})
        assert dup.status_code == 400
        f = (await c.get(f"{API}/floor", headers=auth_headers(owner))).json()["data"]["setups"][0]["machines"]
        assert [m["label"] for m in f][0] == "Zebra Sofa" and len(f) == 3          # still machine 1, even though "Z" sorts last
        assert f[2]["state"] != "free" and f[2]["session"]["name"] == "Ravi"      # Ravi is still on machine 3
        assert (await c.patch(f"{API}/setups/{tier.id}/machines/9", headers=auth_headers(owner), json={"name": "x"})).status_code == 404


@pytest.mark.asyncio
async def test_menu_is_typed_in_and_a_sale_can_use_any_price(db_session):
    owner, cafe, tier = await _setup(db_session, seats=2, bookable=2)
    async with _client() as c:
        a = await c.post(f"{API}/menu", headers=auth_headers(owner), json={"name": "Cold coffee", "price": 199, "category": "drinks"})
        assert a.status_code == 200
        again = await c.post(f"{API}/menu", headers=auth_headers(owner), json={"name": "cold coffee", "price": 189, "category": "drinks"})
        assert again.json()["data"]["id"] == a.json()["data"]["id"]                 # same name updates, never duplicates
        items = (await c.get(f"{API}/menu", headers=auth_headers(owner))).json()["data"]["items"]
        assert [(i["name"], i["price"]) for i in items] == [("Cold coffee", 189.0)]
        sale = await c.post(f"{API}/sales", headers=auth_headers(owner), json={"category": "drinks", "amount": 180, "mode": "upi", "note": "Cold coffee (referral)"})
        assert sale.status_code == 200
        gone = await c.delete(f"{API}/menu/{a.json()['data']['id']}", headers=auth_headers(owner))
        assert gone.status_code == 200
        assert (await c.get(f"{API}/menu", headers=auth_headers(owner))).json()["data"]["items"] == []


# ------------------------------------------------------------------ pay link: the reservation becomes the paid booking
async def _pay_link_world(db_session):
    from app.core.exceptions import ValidationException  # noqa: F401
    from app.repositories.cafe_repository import CafeRepository
    from app.repositories.hardware_tier_repository import HardwareTierRepository
    from app.schemas.booking import BookingCreateRequest
    from app.services.booking_service import BookingService
    owner, cafe, tier = await _setup(db_session, seats=1, bookable=1)
    day = date.today() + timedelta(days=2)
    async with _client() as c:
        r = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
            "tier_id": str(tier.id), "machine_no": 1, "minutes": 180, "date": day.isoformat(), "from_time": "15:00", "name": "Ravi"})
        assert r.status_code == 200, r.text
        hold_id = r.json()["data"]["id"]
    svc = BookingService(booking_repo=BookingRepository(db_session), cafe_repo=CafeRepository(db_session), tier_repo=HardwareTierRepository(db_session))

    def req(hours=3.0, hold=None, start=time(15, 0)):
        return BookingCreateRequest(cafe_id=cafe.id, hardware_tier_id=tier.id, session_date=day, start_time=start,
                                    duration_hours=hours, seats_count=1, counter_hold=hold)
    return owner, cafe, tier, day, hold_id, svc, req


@pytest.mark.asyncio
async def test_pay_link_booking_replaces_the_reservation_and_follows_what_the_customer_chose(db_session):
    from app.core.exceptions import ValidationException
    owner, cafe, tier, day, hold_id, svc, req = await _pay_link_world(db_session)
    gamer = await create_test_user(db_session, full_name="Gamer One")
    other = await create_test_user(db_session, full_name="Gamer Two")
    await db_session.commit()

    # Without the link the café's own reservation fills the only machine, so a stranger cannot take the slot.
    with pytest.raises(ValidationException):
        await svc.create_booking(other.id, req())
    # With the link the customer takes exactly that seat, and picks a shorter length: the booking wins.
    b = await svc.create_booking(gamer.id, req(hours=2.0, hold=uuid_of(hold_id)))
    async with _client() as c:
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"]
        assert len(up) == 1 and up[0]["pay"]["state"] == "paying"
        assert (up[0]["from"], up[0]["to"], up[0]["minutes"]) == ("15:00", "17:00", 120)
    # While they pay, nobody else can take the slot (the booking holds it, the reservation does not double up).
    with pytest.raises(ValidationException):
        await svc.create_booking(other.id, req(hours=1.0, start=time(16, 0)))
    # Paid: the row shows as paid on Khelo and still follows the booking.
    bk = await db_session.get(Booking, b.id)
    bk.status = BookingStatus.CONFIRMED
    await db_session.commit()
    async with _client() as c:
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"]
        assert up[0]["pay"]["state"] == "paid"
    # The customer cancels after paying: the seat goes back to Khelo and the reservation is gone from the list.
    from app.models.payment import Payment, PaymentStatus
    db_session.add(Payment(booking_id=bk.id, razorpay_order_id=f"order_{uuid4().hex[:10]}", amount=100, status=PaymentStatus.REFUNDED))
    bk.status = BookingStatus.CANCELLED
    await db_session.commit()
    async with _client() as c:
        assert (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"] == []
    again = await svc.create_booking(other.id, req())
    assert again is not None


@pytest.mark.asyncio
async def test_pay_link_abandoned_payment_gives_the_reservation_back_its_seat(db_session):
    from datetime import datetime, timedelta as td, timezone
    from app.core.exceptions import ValidationException
    owner, cafe, tier, day, hold_id, svc, req = await _pay_link_world(db_session)
    gamer = await create_test_user(db_session, full_name="Gamer One")
    other = await create_test_user(db_session, full_name="Gamer Two")
    await db_session.commit()
    b = await svc.create_booking(gamer.id, req(hold=uuid_of(hold_id)))
    # They never paid and the payment window ran out: the café's reservation holds the slot again.
    bk = await db_session.get(Booking, b.id)
    bk.created_at = datetime.now(timezone.utc) - td(minutes=30)
    await db_session.commit()
    with pytest.raises(ValidationException):
        await svc.create_booking(other.id, req())
    async with _client() as c:
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"]
        assert len(up) == 1 and up[0]["pay"] is None


@pytest.mark.asyncio
async def test_pay_link_of_another_setup_or_a_used_reservation_is_ignored(db_session):
    from app.core.exceptions import ValidationException
    owner, cafe, tier, day, hold_id, svc, req = await _pay_link_world(db_session)
    gamer = await create_test_user(db_session, full_name="Gamer One")
    other = await create_test_user(db_session, full_name="Gamer Two")
    await db_session.commit()
    await svc.create_booking(gamer.id, req(hold=uuid_of(hold_id)))
    # Forwarded link: a second person using the same reservation gets no free seat.
    with pytest.raises(ValidationException):
        await svc.create_booking(other.id, req(hold=uuid_of(hold_id)))
    # A made-up reservation id is simply ignored.
    with pytest.raises(ValidationException):
        await svc.create_booking(other.id, req(hold=uuid4()))


def uuid_of(s):
    from uuid import UUID
    return UUID(str(s))


@pytest.mark.asyncio
async def test_pay_link_same_customer_retrying_takes_over_and_the_paid_booking_wins(db_session):
    owner, cafe, tier, day, hold_id, svc, req = await _pay_link_world(db_session)
    gamer = await create_test_user(db_session, full_name="Gamer One")
    await db_session.commit()
    first = await svc.create_booking(gamer.id, req(hours=3.0, hold=uuid_of(hold_id)))     # closed the payment window
    second = await svc.create_booking(gamer.id, req(hours=2.0, hold=uuid_of(hold_id)))    # reopened the link and paid this one
    bk = await db_session.get(Booking, second.id)
    bk.status = BookingStatus.CONFIRMED
    await db_session.commit()
    async with _client() as c:
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"]
        assert len(up) == 1 and up[0]["pay"]["state"] == "paid" and up[0]["minutes"] == 120
    assert first.id != second.id


@pytest.mark.asyncio
async def test_pay_link_cancelled_before_paying_keeps_the_cafes_reservation(db_session):
    from app.core.exceptions import ValidationException
    owner, cafe, tier, day, hold_id, svc, req = await _pay_link_world(db_session)
    gamer = await create_test_user(db_session, full_name="Gamer One")
    other = await create_test_user(db_session, full_name="Gamer Two")
    await db_session.commit()
    b = await svc.create_booking(gamer.id, req(hold=uuid_of(hold_id)))
    bk = await db_session.get(Booking, b.id)
    bk.status = BookingStatus.CANCELLED          # they backed out before paying anything
    await db_session.commit()
    with pytest.raises(ValidationException):
        await svc.create_booking(other.id, req())  # still the café's slot
    async with _client() as c:
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"]
        assert len(up) == 1 and up[0]["pay"] is None


@pytest.mark.asyncio
async def test_pay_link_paid_tells_the_owner_who_paid_and_later_shows_the_customer(db_session):
    from types import SimpleNamespace
    from sqlalchemy import select
    from app.models.notification import Notification
    from app.services.payment_service import PaymentService
    owner, cafe, tier, day, hold_id, svc, req = await _pay_link_world(db_session)
    gamer = await create_test_user(db_session, full_name="Asha Rao")
    gamer.phone_number = "+91 9876543210"
    await db_session.commit()
    b = await svc.create_booking(gamer.id, req(hours=2.0, hold=uuid_of(hold_id)))
    bk = await db_session.get(Booking, b.id)
    bk.status = BookingStatus.CONFIRMED
    await db_session.commit()
    ps = PaymentService.__new__(PaymentService)
    ps.payment_repo = SimpleNamespace(db=db_session)
    await ps._alert_owner_confirmed(bk)
    n = (await db_session.execute(select(Notification).where(Notification.user_id == owner.id))).scalars().all()
    assert len(n) == 1 and n[0].title == "Pay link paid" and "Asha Rao" in n[0].message and "paid" in n[0].message
    async with _client() as c:
        d = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]
    row = d["reservations"][0]
    assert row["name"] == "Asha Rao" and row["phone"] == "+91 9876543210" and row["ref"] == bk.booking_reference
    assert d["bookings"] == []     # it is shown once, in Reservations, not twice


@pytest.mark.asyncio
async def test_pay_link_expiry_gives_the_seat_back_but_never_while_someone_is_paying(db_session):
    from datetime import datetime, timedelta, timezone
    from app.core.exceptions import ValidationException
    owner, cafe, tier, day, hold_id, svc, req = await _pay_link_world(db_session)
    gamer = await create_test_user(db_session, full_name="Gamer One")
    other = await create_test_user(db_session, full_name="Gamer Two")
    await db_session.commit()
    s = await db_session.get(CounterSession, uuid_of(hold_id))
    s.pay_link_expires_at = datetime.now(timezone.utc) + timedelta(hours=2)
    await db_session.commit()
    with pytest.raises(ValidationException):          # link still valid: the café's reservation holds the seat
        await svc.create_booking(other.id, req())
    s.pay_link_expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    await db_session.commit()
    async with _client() as c:                        # expired and unpaid: the reservation drops off the list
        assert (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"] == []
    b = await svc.create_booking(other.id, req())     # and the seat is bookable again by anyone
    assert b.id


@pytest.mark.asyncio
async def test_group_pay_link_claims_every_machine_and_shows_one_row(db_session):
    from app.repositories.booking_repository import BookingRepository
    from app.repositories.cafe_repository import CafeRepository
    from app.repositories.hardware_tier_repository import HardwareTierRepository
    from app.schemas.booking import BookingCreateRequest
    from app.services.booking_service import BookingService
    owner, cafe, tier = await _setup(db_session, seats=8, bookable=8)
    day = date.today() + timedelta(days=2)
    ids = []
    async with _client() as c:
        for n in (1, 2, 3):
            r = await c.post(f"{API}/sessions", headers=auth_headers(owner), json={
                "tier_id": str(tier.id), "machine_no": n, "minutes": 120, "date": day.isoformat(), "from_time": "15:00",
                "name": "Squad", "phone": "9876500022"})
            assert r.status_code == 200, r.text
            ids.append(r.json()["data"]["id"])
        up = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]["reservations"]
        assert len(up) == 1 and up[0]["count"] == 3 and sorted(up[0]["ids"]) == sorted(ids)      # unpaid: one row for the group
    gamer = await create_test_user(db_session, full_name="Squad Lead")
    await db_session.commit()
    svc = BookingService(booking_repo=BookingRepository(db_session), cafe_repo=CafeRepository(db_session), tier_repo=HardwareTierRepository(db_session))
    b = await svc.create_booking(gamer.id, BookingCreateRequest(
        cafe_id=cafe.id, hardware_tier_id=tier.id, session_date=day, start_time=time(15, 0), duration_hours=2.0,
        seats_count=3, counter_hold=",".join(ids)))
    bk = await db_session.get(Booking, b.id)
    bk.status = BookingStatus.CONFIRMED
    await db_session.commit()
    async with _client() as c:
        d = (await c.get(f"{API}/upcoming", headers=auth_headers(owner))).json()["data"]
    assert len(d["reservations"]) == 1 and d["reservations"][0]["pay"]["state"] == "paid" and len(d["reservations"][0]["ids"]) == 3
    assert d["bookings"] == []
