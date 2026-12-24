"""Bookings page: one tap opens WhatsApp with a note that fits the booking (thank you before, how was it after)."""
import uuid
from datetime import datetime, time, timedelta
from urllib.parse import unquote

from sqlalchemy import select

from app.core.time import IST
from app.models.booking import Booking, BookingStatus
from app.models.hardware_tier import HardwareTier
from app.models.review_extras import ReviewAsk
from app.models.user import UserRole
from tests.conftest import auth_headers, create_test_user
from tests.test_lead_listings import _make_cafe


async def _booking(db, cafe, gamer, start, status):
    tier = HardwareTier(cafe_id=cafe.id, name="PS5 Lounge", price_per_hour=200, total_seats=2, app_bookable_seats=2, active_seats_count=2, specs={}, is_active=True)
    db.add(tier)
    await db.flush()
    b = Booking(booking_reference=f"GC-{uuid.uuid4().hex[:8].upper()}", gamer_id=gamer.id, cafe_id=cafe.id, hardware_tier_id=tier.id,
                session_date=start.date(), start_time=start.time(), end_time=(start + timedelta(hours=1)).time(), duration_hours=1,
                base_amount=200, total_amount=210, status=status)
    db.add(b)
    await db.commit()
    return b


async def test_the_note_fits_the_booking_and_is_remembered(db_session, async_client):
    cafe = await _make_cafe(db_session, "Note Cafe", slug=f"note-{uuid.uuid4().hex[:6]}")
    admin, gamer = await create_test_user(db_session, role=UserRole.ADMIN), await create_test_user(db_session, role=UserRole.GAMER)
    nophone = await create_test_user(db_session, role=UserRole.GAMER)
    gamer.full_name, gamer.phone_number, nophone.phone_number = "niska rao", "9876500011", None
    await db_session.commit()
    noon = lambda days: datetime.combine((datetime.now(IST) + timedelta(days=days)).date(), time(13), tzinfo=IST)   # noqa: E731
    soon = await _booking(db_session, cafe, gamer, noon(2), BookingStatus.CONFIRMED)
    done = await _booking(db_session, cafe, gamer, noon(-2), BookingStatus.COMPLETED)
    missed = await _booking(db_session, cafe, gamer, noon(-3), BookingStatus.NO_SHOW)
    unpaid = await _booking(db_session, cafe, gamer, noon(3), BookingStatus.PENDING_PAYMENT)
    silent = await _booking(db_session, cafe, nophone, noon(4), BookingStatus.CONFIRMED)
    playing = await _booking(db_session, cafe, gamer, datetime.now(IST).replace(second=0, microsecond=0) - timedelta(minutes=10), BookingStatus.CONFIRMED)

    async def notes():
        r = await async_client.get("/api/v1/admin/bookings", params={"cafeId": str(cafe.id), "limit": 50}, headers=auth_headers(admin))
        assert r.status_code == 200, r.text
        return {i["id"]: i["whatsapp"] for i in r.json()["data"]["items"]}

    n = await notes()
    before, after, no_show = n[str(soon.id)], n[str(done.id)], n[str(missed.id)]
    assert n[str(unpaid.id)] is None and n[str(silent.id)] is None and n[str(playing.id)]["kind"] == "during"
    text = unquote(before["url"])
    assert before["kind"] == "before" and text.startswith("https://wa.me/919876500011?text=Hi Niska, this is Abdullah")
    assert "Thank you for booking" in text and "1 PM, PS5 Lounge, 1 hour" in text and "tell your friends" in text and "/r/" not in text
    text = unquote(after["url"])
    assert after["kind"] == "after" and "How was your time at Note Cafe?" in text and f"/r/{cafe.slug}" in text and "couldn't make it" not in text
    assert "couldn't make it" in unquote(no_show["url"])

    url = f"/api/v1/admin/bookings/{done.id}/whatsapp-sent"
    assert (await async_client.post(url, json={"kind": "after"}, headers=auth_headers(gamer))).status_code == 403
    for _ in range(2):   # a second tap is fine
        assert (await async_client.post(url, json={"kind": "after"}, headers=auth_headers(admin))).status_code == 200
    n = await notes()
    assert n[str(done.id)]["sentAt"] and not n[str(soon.id)]["sentAt"]
    assert len((await db_session.execute(select(ReviewAsk).where(ReviewAsk.cafe_id == cafe.id))).scalars().all()) == 1

    # The test database is shared: other tests count bookings and review asks.
    for row in (await db_session.execute(select(ReviewAsk).where(ReviewAsk.cafe_id == cafe.id))).scalars().all():
        await db_session.delete(row)
    for b in (soon, done, missed, unpaid, silent, playing):
        await db_session.delete(b)
    await db_session.commit()
