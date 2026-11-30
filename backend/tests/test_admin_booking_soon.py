"""Admin "Booking soon" page: list lead listings, add photos, get the owner login,
and photo listings ranking above photo-less ones in the public list."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.models.cafe import Cafe, VerificationStatus
from app.models.user import UserRole
from app.services.storage_service import build_public_url
from tests.conftest import auth_headers, create_test_user


async def _lead(db, name, *, email=None, photos=None, city="Hyderabad", created=None):
    owner = await create_test_user(db, email=email or f"lead.{uuid.uuid4().hex[:8]}@khel-o.com", role=UserRole.CAFE_OWNER)
    await db.flush()
    cafe = Cafe(
        id=uuid.uuid4(), owner_id=owner.id, name=name, address_line1="1 Test Rd", address_line2="Kompally",
        city=city, state="Telangana", pincode="500001", phone_number="+919999999999",
        verification_status=VerificationStatus.VERIFIED, is_active=True,
        is_lead_listing=True, bookable_stations=0, app_bookable_seats=0,
        amenities=[], photos=photos or [], supported_games={}, menu_photos=[], house_rules=[], social_links={},
    )
    if created:
        cafe.created_at = created
    db.add(cafe)
    await db.commit()
    return owner, cafe


async def _admin(db):
    admin = await create_test_user(db, email=f"adm_{uuid.uuid4().hex[:6]}@test.com", role=UserRole.ADMIN)
    await db.commit()
    return auth_headers(admin, is_admin=True)


@pytest.mark.asyncio
async def test_lists_lead_listings_with_owner_and_photos(async_client, db_session):
    h = await _admin(db_session)
    _, cafe = await _lead(db_session, f"Bsoon {uuid.uuid4().hex[:6]}", photos=[{"url": "https://x/a.jpg", "category": "exterior"}])
    _, handed = await _lead(db_session, f"Bsoon {uuid.uuid4().hex[:6]}", email=f"real{uuid.uuid4().hex[:6]}@gmail.com")

    rows = (await async_client.get("/api/v1/admin/booking-soon", params={"q": "bsoon"}, headers=h)).json()["data"]
    by_id = {r["id"]: r for r in rows}
    assert len(by_id[str(cafe.id)]["photos"]) == 1
    assert by_id[str(cafe.id)]["ownerHandedOver"] is False
    assert by_id[str(handed.id)]["ownerHandedOver"] is True


@pytest.mark.asyncio
async def test_non_admin_cannot_use_it(async_client, db_session):
    owner, cafe = await _lead(db_session, "Locked")
    h = auth_headers(owner)
    assert (await async_client.get("/api/v1/admin/booking-soon", headers=h)).status_code == 403
    assert (await async_client.post(f"/api/v1/admin/booking-soon/{cafe.id}/owner-login", json={}, headers=h)).status_code == 403


@pytest.mark.asyncio
async def test_photo_must_be_our_upload_for_this_cafe(async_client, db_session):
    h = await _admin(db_session)
    _, cafe = await _lead(db_session, "Photo Cafe")
    url = f"/api/v1/admin/booking-soon/{cafe.id}/photos"

    bad = await async_client.post(url, json={"url": "https://instagram.com/p/x.jpg", "category": "exterior"}, headers=h)
    assert bad.status_code == 400
    other = build_public_url(f"cafes/{uuid.uuid4()}/a.jpg")
    assert (await async_client.post(url, json={"url": other, "category": "exterior"}, headers=h)).status_code == 400

    ok_url = build_public_url(f"cafes/{cafe.id}/a.jpg")
    res = await async_client.post(url, json={"url": ok_url, "category": "play_area"}, headers=h)
    assert res.status_code == 200
    assert res.json()["data"]["photos"] == [{"url": ok_url, "category": "play_area"}]

    gone = await async_client.request("DELETE", url, json={"url": ok_url}, headers=h)
    assert gone.status_code == 200 and gone.json()["data"]["photos"] == [], gone.text


@pytest.mark.asyncio
async def test_owner_login_works_once_issued_and_refuses_handed_over_accounts(async_client, db_session):
    h = await _admin(db_session)
    owner, cafe = await _lead(db_session, "Login Cafe")
    res = await async_client.post(f"/api/v1/admin/booking-soon/{cafe.id}/owner-login", json={}, headers=h)
    assert res.status_code == 200
    creds = res.json()["data"]
    assert creds["email"] == owner.email

    login = await async_client.post("/api/v1/auth/login", json={"email": creds["email"], "password": creds["temporaryPassword"]})
    assert login.status_code == 200

    _, handed = await _lead(db_session, "Handed Cafe", email=f"owner{uuid.uuid4().hex[:6]}@gmail.com")
    refused = await async_client.post(f"/api/v1/admin/booking-soon/{handed.id}/owner-login", json={}, headers=h)
    assert refused.status_code == 409


@pytest.mark.asyncio
async def test_public_list_puts_lead_listings_with_photos_first(async_client, db_session):
    city = f"Phototown{uuid.uuid4().hex[:6]}"
    old = datetime.now(timezone.utc) - timedelta(days=30)
    _, with_photos = await _lead(db_session, "Old With Photos", city=city, created=old,
                                 photos=[{"url": "https://x/a.jpg", "category": "exterior"}])
    _, without = await _lead(db_session, "New Without Photos", city=city)

    items = (await async_client.get("/api/v1/cafes", params={"city": city, "limit": 50})).json()["data"]["items"]
    names = [i["name"] for i in items]
    assert names.index("Old With Photos") < names.index("New Without Photos")


@pytest.mark.asyncio
async def test_public_list_carries_each_cafes_vote_goal(async_client, db_session):
    """The card's "7 of 30 votes" bar needs the café's own goal, not a guess."""
    city = f"Goaltown{uuid.uuid4().hex[:6]}"
    _, default_goal = await _lead(db_session, "Default Goal", city=city)
    _, custom = await _lead(db_session, "Custom Goal", city=city)
    custom.waitlist_goal = 12
    await db_session.commit()

    items = (await async_client.get("/api/v1/cafes", params={"city": city, "limit": 50})).json()["data"]["items"]
    by_name = {i["name"]: i for i in items}
    assert by_name["Default Goal"]["waitlistGoal"] == 30
    assert by_name["Custom Goal"]["waitlistGoal"] == 12
    assert by_name["Custom Goal"]["addressLine2"] == "Kompally"


@pytest.mark.asyncio
async def test_owner_login_with_chosen_email_and_password(async_client, db_session):
    h = await _admin(db_session)
    _, cafe = await _lead(db_session, "Chosen Login Cafe")
    mail = f"own{uuid.uuid4().hex[:6]}@gmail.com"
    res = await async_client.post(f"/api/v1/admin/booking-soon/{cafe.id}/owner-login",
                                  json={"email": mail, "password": "Owner@12345"}, headers=h)
    assert res.status_code == 200, res.text
    assert res.json()["data"] == {"email": mail, "temporaryPassword": "Owner@12345"}
    login = await async_client.post("/api/v1/auth/login", json={"email": mail, "password": "Owner@12345"})
    assert login.status_code == 200

    _, other = await _lead(db_session, "Second Cafe")
    clash = await async_client.post(f"/api/v1/admin/booking-soon/{other.id}/owner-login", json={"email": mail}, headers=h)
    assert clash.status_code == 409
    bad = await async_client.post(f"/api/v1/admin/booking-soon/{other.id}/owner-login", json={"email": "nope"}, headers=h)
    assert bad.status_code == 400


@pytest.mark.asyncio
async def test_go_live_needs_setups_and_off_returns_to_booking_soon(async_client, db_session):
    h = await _admin(db_session)
    _, cafe = await _lead(db_session, "Switch Cafe")
    res = await async_client.post(f"/api/v1/admin/booking-soon/{cafe.id}/live", json={"live": True}, headers=h)
    assert res.status_code == 400, res.text
    off = await async_client.post(f"/api/v1/admin/booking-soon/{cafe.id}/live", json={"live": False}, headers=h)
    assert off.status_code == 200 and off.json()["data"]["live"] is False


@pytest.mark.asyncio
async def test_waiting_filter_splits_photoless_leads_from_the_main_list(async_client, db_session):
    tag = uuid.uuid4().hex[:6]
    _, bare = await _lead(db_session, f"Waitbare {tag}")
    _, shot = await _lead(db_session, f"Waitshot {tag}", photos=[{"url": "https://x/a.jpg", "category": "exterior"}])
    ids = lambda r: {i["id"] for i in r.json()["data"]["items"]}
    main = await async_client.get("/api/v1/cafes", params={"query": f"Wait", "waiting": "false", "limit": 50})
    wait = await async_client.get("/api/v1/cafes", params={"query": f"Wait", "waiting": "true", "limit": 50})
    assert str(shot.id) in ids(main) and str(bare.id) not in ids(main)
    assert str(bare.id) in ids(wait) and str(shot.id) not in ids(wait)
