"""The admin WhatsApp tab and the XQZ thank-you: tournament players get 10% off at XQZ on their own,
once, never anyone else, and the list of who to message keeps track of who was messaged."""
import uuid

import pytest
from sqlalchemy import select

from app.api.v1.admin_whatsapp import OFFER_CAFE_SLUG, OFFER_CODE
from app.database import AsyncSessionLocal
from app.models.booking import Booking, BookingStatus
from app.models.cafe import Cafe
from app.models.hardware_tier import HardwareTier
from app.models.promotion import OfferCampaign, Promotion
from tests.conftest import auth_headers
from tests.test_challenges import _challenge, _join, _player
from tests.test_lead_listings import _make_cafe
from tests.test_offer_campaigns import _body

W = "/api/v1/admin/whatsapp"


async def _xqz(db_session):
    cafe = await _make_cafe(db_session, f"XQZ {uuid.uuid4().hex[:6]}")
    async with AsyncSessionLocal() as db:
        row = await db.get(Cafe, cafe.id)
        # Only one café can hold the slug in a shared test database.
        for other in (await db.execute(select(Cafe).where(Cafe.slug == OFFER_CAFE_SLUG))).scalars().all():
            other.slug = f"old-{uuid.uuid4().hex[:6]}"
        # And start each test without the last test's KHELO10.
        old = (await db.execute(select(OfferCampaign).where(OfferCampaign.access_code == OFFER_CODE))).scalars().first()
        if old is not None:
            for promo in (await db.execute(select(Promotion).where(Promotion.campaign_id == old.id))).scalars().all():
                await db.delete(promo)
            await db.flush()
            await db.delete(old)
        await db.flush()
        row.slug = OFFER_CAFE_SLUG
        tier = HardwareTier(
            id=uuid.uuid4(), cafe_id=cafe.id, name="PS5", specs={"gpu": "x"}, price_per_hour=200.0,
            total_seats=4, app_bookable_seats=4, active_seats_count=4, is_active=True,
        )
        db.add(tier)
        await db.commit()
        await db.refresh(row)
        await db.refresh(tier)
    return row, tier


async def _quote(async_client, cafe, tier, user=None):
    headers = auth_headers(user) if user is not None else None
    return (await async_client.post("/api/v1/bookings/quote", json=_body(cafe, tier), headers=headers)).json()["data"]


@pytest.mark.asyncio
async def test_only_admins_can_open_it(async_client, db_session):
    gamer = await _player(db_session)
    assert (await async_client.get(f"{W}/segments", headers=auth_headers(gamer))).status_code in (401, 403)
    assert (await async_client.post(f"{W}/tournament-offer", headers=auth_headers(gamer))).status_code in (401, 403)


@pytest.mark.asyncio
async def test_tournament_players_get_ten_percent_at_xqz_on_their_own_and_only_once(async_client, db_session):
    ch, admin = await _challenge(async_client, db_session, capacity=3)
    h = auth_headers(admin, is_admin=True)
    a, b = await _player(db_session, "Asha Rao"), await _player(db_session, "Bilal Khan")
    assert (await _join(async_client, ch["slug"], a, phone="9876500001")).status_code == 201
    assert (await _join(async_client, ch["slug"], b, phone="9876500002")).status_code == 201
    xqz, tier = await _xqz(db_session)

    # Before it is switched on: listed, but no discount for anyone.
    listing = (await async_client.get(f"{W}/people", params={"segment": "tournament"}, headers=h)).json()["data"]
    assert listing["offer"]["live"] is False
    mine = [p for p in listing["items"] if p["userId"] in (str(a.id), str(b.id))]
    assert {p["name"] for p in mine} == {"Asha", "Bilal"} and all(p["phone"].startswith("+91") for p in mine)
    assert (await _quote(async_client, xqz, tier, a))["discountAmount"] == 0

    res = await async_client.post(f"{W}/tournament-offer", headers=h)
    assert res.status_code == 200, res.text
    offer = res.json()["data"]
    assert offer["live"] is True and offer["covered"] == offer["needed"] >= 2 and offer["code"] == OFFER_CODE

    # Applies by itself (no code typed) to a player, to nobody else, and not signed out.
    assert (await _quote(async_client, xqz, tier, a))["discountAmount"] == pytest.approx(20.0)
    stranger = await _player(db_session, "Stranger")
    assert (await _quote(async_client, xqz, tier, stranger))["discountAmount"] == 0
    assert (await _quote(async_client, xqz, tier))["discountAmount"] == 0

    # Pressing it again changes nothing and keeps the same dates.
    again = (await async_client.post(f"{W}/tournament-offer", headers=h)).json()["data"]
    assert again["endsAt"] == offer["endsAt"]

    # One booking each: once the booking is paid, it is used up. The other player still has theirs.
    res = await async_client.post("/api/v1/bookings", json=_body(xqz, tier), headers=auth_headers(a))
    assert res.status_code == 201, res.text
    assert float(res.json()["data"]["booking"]["discountAmount"]) == pytest.approx(20.0)
    async with AsyncSessionLocal() as db:
        bk = (await db.execute(select(Booking).where(Booking.gamer_id == a.id))).scalars().first()
        bk.status = BookingStatus.CONFIRMED
        await db.commit()
    assert (await _quote(async_client, xqz, tier, a))["discountAmount"] == 0
    assert (await _quote(async_client, xqz, tier, b))["discountAmount"] == pytest.approx(20.0)


@pytest.mark.asyncio
async def test_someone_who_joins_a_tournament_later_is_added_when_it_is_pressed_again(async_client, db_session):
    ch, admin = await _challenge(async_client, db_session, capacity=3)
    h = auth_headers(admin, is_admin=True)
    first, late = await _player(db_session, "First"), await _player(db_session, "Late")
    assert (await _join(async_client, ch["slug"], first, phone="9876500011")).status_code == 201
    xqz, tier = await _xqz(db_session)
    assert (await async_client.post(f"{W}/tournament-offer", headers=h)).status_code == 200
    assert (await _join(async_client, ch["slug"], late, phone="9876500012")).status_code == 201
    assert (await _quote(async_client, xqz, tier, late))["discountAmount"] == 0
    listing = (await async_client.get(f"{W}/people", params={"segment": "tournament"}, headers=h)).json()["data"]
    assert listing["offer"]["covered"] < listing["offer"]["needed"]
    assert (await async_client.post(f"{W}/tournament-offer", headers=h)).status_code == 200
    assert (await _quote(async_client, xqz, tier, late))["discountAmount"] == pytest.approx(20.0)


@pytest.mark.asyncio
async def test_messaged_people_are_remembered_and_can_be_undone(async_client, db_session):
    ch, admin = await _challenge(async_client, db_session, capacity=3)
    h = auth_headers(admin, is_admin=True)
    p = await _player(db_session, "Remember Me")
    assert (await _join(async_client, ch["slug"], p, phone="9876500021")).status_code == 201

    def find(listing):
        return next(x for x in listing["items"] if x["userId"] == str(p.id))

    get = lambda: async_client.get(f"{W}/people", params={"segment": "tournament"}, headers=h)  # noqa: E731
    row = find((await get()).json()["data"])
    assert row["status"] == "new"
    body = {"segment": "tournament", "phone": row["phone"], "userId": str(p.id)}
    assert (await async_client.post(f"{W}/sent", json=body, headers=h)).status_code == 200
    assert (await async_client.post(f"{W}/sent", json=body, headers=h)).status_code == 200  # twice is fine
    assert find((await get()).json()["data"])["status"] == "sent"
    seg = next(s for s in (await async_client.get(f"{W}/segments", headers=h)).json()["data"]["items"] if s["key"] == "tournament")
    assert seg["sent"] >= 1
    assert (await async_client.delete(f"{W}/sent", params={"segment": "tournament", "phone": row["phone"]}, headers=h)).status_code == 200
    assert find((await get()).json()["data"])["status"] == "new"
    assert (await async_client.post(f"{W}/sent", json={"segment": "nope", "phone": row["phone"]}, headers=h)).status_code == 404
    assert (await async_client.post(f"{W}/sent", json={"segment": "tournament", "phone": "12"}, headers=h)).status_code == 400


@pytest.mark.asyncio
async def test_a_teammate_with_no_account_is_listed_and_matched_once_they_sign_up(async_client, db_session):
    from app.models.challenge import ChallengePlayer
    ch, admin = await _challenge(async_client, db_session, capacity=3)
    h = auth_headers(admin, is_admin=True)
    async with AsyncSessionLocal() as db:
        db.add(ChallengePlayer(
            id=uuid.uuid4(), challenge_id=uuid.UUID(ch["id"]), entry_id=None, user_id=None, role="player", status="active",
            full_name="Typed In", phone="9876500031", riot_id="Typed#001", riot_key="typed#001", is_test=False,
        ))
        await db.commit()
    listing = (await async_client.get(f"{W}/people", params={"segment": "tournament"}, headers=h)).json()["data"]
    row = next(x for x in listing["items"] if x["phone"] == "+919876500031")
    assert row["hasAccount"] is False and row["userId"] is None and row["name"] == "Typed"
    # They sign up later with the same number: the next list finds their account.
    from tests.conftest import create_test_user
    user = await create_test_user(db_session, full_name="Typed In")
    user.phone_number = "9876500031"
    await db_session.commit()
    listing = (await async_client.get(f"{W}/people", params={"segment": "tournament"}, headers=h)).json()["data"]
    row = next(x for x in listing["items"] if x["phone"] == "+919876500031")
    assert row["hasAccount"] is True and row["userId"] == str(user.id)


@pytest.mark.asyncio
async def test_payers_who_stall_show_up_with_a_ready_whatsapp_note_and_the_admin_hears_when_someone_starts_paying(async_client, db_session):
    from datetime import datetime, timedelta, timezone
    from app.models.notification import Notification
    from tests.test_challenges import _admin

    cafe, tier = await _xqz(db_session)
    stalled, paid_later, fresh = await _player(db_session), await _player(db_session), await _player(db_session)
    admin = await _admin(db_session)
    old = datetime.now(timezone.utc) - timedelta(minutes=30)

    async def book(user, status, created):
        async with AsyncSessionLocal() as db:
            b = Booking(id=uuid.uuid4(), booking_reference=f"T{uuid.uuid4().hex[:7].upper()}", gamer_id=user.id, cafe_id=cafe.id,
                        hardware_tier_id=tier.id, seats_count=1, session_date=(datetime.now() + timedelta(days=1)).date(),
                        start_time=datetime.strptime("19:00", "%H:%M").time(), end_time=datetime.strptime("20:00", "%H:%M").time(),
                        duration_hours=1, base_amount=200, discount_amount=0, total_amount=207, status=status, created_at=created)
            db.add(b)
            await db.commit()
            return b.id

    bid = await book(stalled, BookingStatus.PENDING_PAYMENT, old)                       # left at the payment screen
    await book(paid_later, BookingStatus.FAILED, old)                               # failed, then paid
    await book(paid_later, BookingStatus.CONFIRMED, datetime.now(timezone.utc))
    await book(fresh, BookingStatus.PENDING_PAYMENT, datetime.now(timezone.utc))   # still on the payment screen: not yet
    r = await async_client.get(f"{W}/people", params={"segment": "unpaid"}, headers=auth_headers(admin))
    assert r.status_code == 200, r.text
    ids = [p["userId"] for p in r.json()["data"]["items"]]
    assert str(stalled.id) in ids and str(paid_later.id) not in ids and str(fresh.id) not in ids

    # Opening the payment screen buzzes the admin once (the bell keeps it), with who, where and how much.
    r = await async_client.post("/api/v1/payments/create-order", json={"bookingId": str(bid)}, headers=auth_headers(stalled))
    assert r.status_code == 200, r.text
    await async_client.post("/api/v1/payments/create-order", json={"bookingId": str(bid)}, headers=auth_headers(stalled))
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(select(Notification).where(Notification.user_id == admin.id, Notification.title == "Someone is paying"))).scalars().all()
    assert len(rows) == 1 and "Rs 207" in rows[0].message
