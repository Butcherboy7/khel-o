"""Admin edits a café's details, prices and setups at the application stage and after; the Updates list tracks who was asked."""
import uuid
from datetime import date, time, timedelta

from sqlalchemy import select

from app.models.admin_audit_log import AdminAuditLog
from app.models.booking import Booking, BookingStatus
from app.models.cafe import Cafe, VerificationStatus
from app.models.drop import Drop
from app.models.hardware_tier import HardwareTier, PlatformType
from app.models.user import UserRole
from tests.conftest import auth_headers, create_test_user


async def _world(db, status=VerificationStatus.PENDING):
    u = uuid.uuid4().hex[:6]
    owner = await create_test_user(db, email=f"eo{u}@test.com", role=UserRole.CAFE_OWNER)
    admin = await create_test_user(db, email=f"ea{u}@test.com", role=UserRole.ADMIN)
    live = status == VerificationStatus.VERIFIED
    cafe = Cafe(id=uuid.uuid4(), owner_id=owner.id, name=f"Edit {u}", address_line1="1 Rd", address_line2="Chikadpally metro pillar", city="Hyderabad",
                state="Telangana", pincode="500020", phone_number="+919000000001", email=owner.email, verification_status=status, is_active=live,
                is_lead_listing=False, amenities=[], photos=[{"url": "a", "category": "pc"}, {"url": "b", "category": "pc"}], supported_games={},
                menu_photos=[], house_rules=[], social_links={}, opening_time=time(10), closing_time=time(23))
    tier = HardwareTier(id=uuid.uuid4(), cafe_id=cafe.id, name="PS5", price_per_hour=120, total_seats=4, app_bookable_seats=4, active_seats_count=4,
                        reserved_walkin_seats=0, platform=PlatformType.PLAYSTATION, model="PS5", specs={"console": "PlayStation 5"})
    db.add(cafe)
    await db.flush()
    db.add(tier)
    await db.commit()
    return owner, admin, cafe, tier


async def test_admin_fixes_an_application_before_approving_it(db_session, async_client):
    owner, admin, cafe, tier = await _world(db_session)
    h, base = auth_headers(admin), f"/api/v1/admin/cafes/{cafe.id}"
    r = await async_client.patch(f"{base}/details", headers=h, json={"area": " Chikkadpally ", "phoneNumber": "9876543210", "openingTime": "11:00",
                                                                     "closingTime": "02:00", "description": "Fifteen PCs.", "removePhotos": ["a"]})
    assert r.status_code == 200, r.text
    await db_session.refresh(cafe)
    assert (cafe.address_line2, cafe.phone_number, cafe.opening_time, cafe.closing_time) == ("Chikkadpally", "+919876543210", time(11), time(2))
    assert [p["url"] for p in cafe.photos] == ["b"] and cafe.name.startswith("Edit")          # what wasn't sent stays
    log = (await db_session.execute(select(AdminAuditLog).where(AdminAuditLog.entity_id == str(cafe.id)))).scalars().one()
    assert "Chikkadpally" in log.reason
    for bad in ({"phoneNumber": "12"}, {"openingTime": "10:00"}, {"pincode": "0"}, {"ownerId": "x"}, {"name": ""}):
        assert (await async_client.patch(f"{base}/details", headers=h, json=bad)).status_code in (400, 422), bad
    assert (await async_client.patch(f"{base}/details", headers=auth_headers(owner), json={"area": "x"})).status_code == 403

    r = await async_client.patch(f"{base}/tiers/{tier.id}", headers=h, json={"pricePerHour": 130, "gamePrices": {"GTA 6": {"hour": 250}}})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["changed"] == ["PS5: ₹120/hr -> ₹130/hr, GTA 6 ₹250/hr"]
    assert (await async_client.patch(f"{base}/tiers/{uuid.uuid4()}", headers=h, json={"pricePerHour": 1})).status_code == 404
    assert (await async_client.patch(f"{base}/tiers/{tier.id}", headers=auth_headers(owner), json={"pricePerHour": 1})).status_code == 403
    assert (await async_client.patch(f"{base}/tiers/{tier.id}", headers=h, json={"isActive": False})).status_code == 200


async def test_a_setup_with_a_booking_ahead_cannot_be_removed(db_session, async_client):
    owner, admin, cafe, tier = await _world(db_session, VerificationStatus.VERIFIED)
    db_session.add(Booking(id=uuid.uuid4(), booking_reference=uuid.uuid4().hex[:10], gamer_id=owner.id, cafe_id=cafe.id, hardware_tier_id=tier.id,
                           session_date=date.today() + timedelta(days=3), start_time=time(18), end_time=time(19), duration_hours=1, seats_count=1,
                           base_amount=120, total_amount=120, status=BookingStatus.CONFIRMED))
    await db_session.commit()
    r = await async_client.patch(f"/api/v1/admin/cafes/{cafe.id}/tiers/{tier.id}", headers=auth_headers(admin), json={"isActive": False})
    assert r.status_code == 400 and "1 upcoming booking " in r.text


async def test_updates_list_moves_a_cafe_from_ask_to_waiting_to_done(db_session, async_client):
    from datetime import datetime, timezone
    owner, admin, cafe, tier = await _world(db_session, VerificationStatus.VERIFIED)
    _o, _a, pending, _t = await _world(db_session)
    h, now = auth_headers(admin), datetime.now(timezone.utc)
    db_session.add(Drop(id=uuid.uuid4(), slug=f"d{uuid.uuid4().hex[:8]}", cafe_id=cafe.id, title="GTA 6", game="GTA 6", price_per_hour=250, deposit_amount=99,
                        status="live", starts_on=date.today() - timedelta(days=20), ends_on=date.today() - timedelta(days=5), hardware_tier_id=tier.id,
                        length_prices=[{"hours": 3, "price": 650}], early_access_starts_at=now, public_starts_at=now))
    await db_session.commit()

    async def row():
        r = await async_client.get("/api/v1/admin/price-updates", headers=h)
        assert r.status_code == 200, r.text
        items = {i["cafeId"]: i for i in r.json()["data"]["items"]}
        assert str(pending.id) not in items                                # only cafés players can book
        return items[str(cafe.id)]
    first = await row()
    assert (first["group"], first["gta6"], first["gta6Listing"]["price"], first["gta6Listing"]["live"]) == ("ask", "ended", 250, False)
    assert {"openingTime", "closingTime"} <= first.keys()               # the owner is asked about timings too
    assert "+919000000001" in [p["number"] for p in first["phones"]]
    url = f"/api/v1/admin/cafes/{cafe.id}/price-check"
    assert (await async_client.post(url, headers=h, json={"outcome": "asked"})).status_code == 200
    assert (await row())["group"] == "waiting"
    r = await async_client.patch(f"/api/v1/admin/cafes/{cafe.id}/tiers/{tier.id}", headers=h, json={"gamePrices": {"GTA 6": {"hour": 250, "lengths": {"180": 650}}}})
    assert r.status_code == 200, r.text
    done = await row()
    assert (done["group"], done["gta6"]) == ("done", "set")
    assert "GTA 6 ₹250/hr (3 hr ₹650)" in done["lastChange"]
    assert (await async_client.post(url, headers=auth_headers(owner), json={"outcome": "same"})).status_code == 403
