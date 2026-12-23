import pytest
from datetime import time
from uuid import uuid4

from app.models.user import User, UserRole
from app.models.cafe import Cafe, VerificationStatus
from app.models.hardware_tier import HardwareTier
from app.core.security import get_password_hash
from app.services.seo_service import gpu_slug, game_slug, name_activity, cafe_area, open_after_midnight

# A made-up city per test run so rows from other tests never mix in.


def test_gpu_normalization():
    assert gpu_slug("NVIDIA RTX 4090") == ("rtx-4090", "RTX 4090")
    assert gpu_slug("RTX 4090 24GB") == ("rtx-4090", "RTX 4090")
    assert gpu_slug("RTX 4080 Super") == ("rtx-4080-super", "RTX 4080 Super")
    assert gpu_slug("rtx4060 ti") == ("rtx-4060-ti", "RTX 4060 Ti")
    assert gpu_slug("PS5 Custom RDNA2") is None
    assert gpu_slug("Custom") is None


def test_area_names_merge_into_one_place():
    assert cafe_area("near Tolichowki") == "Tolichowki"
    assert cafe_area("Tolichowki") == "Tolichowki"
    assert cafe_area("Porur / Kolapakkam") == "Porur"
    assert cafe_area("Navalur (OMR)") == "Navalur"
    assert cafe_area("near Thoraipakkam OMR") == "Thoraipakkam OMR"
    assert cafe_area("Chikkabanavara (per one reviewer)") == "Chikkabanavara"
    assert cafe_area("2nd Floor, Ratna Arcade") is None
    assert cafe_area(None) is None


def test_lead_names_file_only_under_bowling_or_snooker():
    assert name_activity("Triangle Snooker and Pool Center") == "snooker"
    assert name_activity("Q9 Snookers Academy") == "snooker"
    assert name_activity("Arcade Billiard Studio (ABS)") == "snooker"
    assert name_activity("Lucky Billiards ") == "snooker"
    assert name_activity("Bustterz Gaming & Bowling") == "bowling"
    # A name alone never claims VR or arcade machines.
    assert name_activity("Hi Game Zone") is None
    assert name_activity("VR GAMING.COM") is None
    assert name_activity("Gamers Guild") is None


def test_game_normalization():
    assert game_slug("Counter-Strike 2") == "counter-strike-2"
    assert game_slug("  EA FC 24 ") == "fifa"  # one page for every FIFA / EA FC year


async def _cafe(db, city, name, *, gpu=None, platform=None, games=None, price=100.0, activity=None):
    owner = User(
        id=uuid4(), email=f"o_{uuid4().hex[:8]}@test.com", full_name="O",
        password_hash=get_password_hash("x"), role=UserRole.CAFE_OWNER, is_active=True,
    )
    db.add(owner)
    await db.flush()
    cafe = Cafe(
        id=uuid4(), owner_id=owner.id, name=name, address_line1="1 St", city=city,
        state="Telangana", pincode="500001", phone_number="+919876543210",
        verification_status=VerificationStatus.VERIFIED, is_active=True,
        opening_time=time(10, 0), closing_time=time(23, 0), bookable_stations=5,
        supported_games={"pc": games or []}, latitude=17.5, longitude=78.5,
    )
    db.add(cafe)
    await db.flush()
    db.add(HardwareTier(
        id=uuid4(), cafe_id=cafe.id, name="Tier", specs={"gpu": gpu} if gpu else {},
        price_per_hour=price, total_seats=5, app_bookable_seats=5, active_seats_count=5,
        is_active=True, platform=platform, tier_type="activity" if activity else "gaming",
        activity_kind=activity,
    ))
    await db.commit()
    return cafe


@pytest.mark.asyncio
async def test_eligibility_index_noindex_and_duplicate(async_client, db_session):
    city = f"Seotown{uuid4().hex[:6]}"
    slug = city.lower()
    await _cafe(db_session, city, "A", gpu="RTX 4090", platform="pc", games=["Valorant"], price=80)
    await _cafe(db_session, city, "B", gpu="NVIDIA RTX 4090", platform="pc", games=["Valorant", "CS2"], price=120)
    await _cafe(db_session, city, "C", platform="playstation", price=200)
    # A PC without a listed GPU: makes rtx-4090 {A,B} a distinct subset of
    # pc-gaming/valorant {A,B,D}, which in turn is not the whole city.
    await _cafe(db_session, city, "D", platform="pc", games=["Valorant"], price=180)

    # 2 of 4 cafés → a real, distinct subset → indexable
    page = (await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "rtx-4090"})).json()["data"]
    assert page["index"] is True
    assert page["facet"]["type"] == "gpu"
    assert len(page["cafeIds"]) == 2
    assert page["stats"]["minPrice"] == 80

    # 1 café → rendered for users, kept out of the index
    page = (await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "counter-strike-2"})).json()["data"]
    assert page["index"] is False and len(page["cafeIds"]) == 1

    # Price bucket that matches every café duplicates the city page → noindex, canonical to city
    page = (await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "under-250"})).json()["data"]
    assert page["index"] is False
    assert page["canonical"] == f"/cafes/{slug}"

    # No matches → 404
    resp = await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "xbox"})
    assert resp.status_code == 404

    # City page lists only indexable facets as related links
    city_page = (await async_client.get("/api/v1/seo/page", params={"city": slug})).json()["data"]
    related = {r["path"] for r in city_page["related"]}
    assert f"/cafes/{slug}/rtx-4090" in related
    assert f"/cafes/{slug}/pc-gaming" in related
    assert f"/cafes/{slug}/valorant" not in related  # same cafés as pc-gaming
    assert f"/cafes/{slug}/counter-strike-2" not in related

    # Sitemap index: only indexable pages, city page included
    pages = (await async_client.get("/api/v1/seo/pages")).json()["data"]
    paths = {p["path"] for p in pages}
    assert f"/cafes/{slug}" in paths and f"/cafes/{slug}/rtx-4090" in paths
    assert f"/cafes/{slug}/counter-strike-2" not in paths


@pytest.mark.asyncio
async def test_cafe_links_facets_and_nearby(async_client, db_session):
    city = f"Linkville{uuid4().hex[:6]}"
    a = await _cafe(db_session, city, "A", gpu="RTX 4070", platform="pc", games=["Valorant"])
    await _cafe(db_session, city, "B", gpu="RTX 4070", platform="pc", games=["Valorant"])

    data = (await async_client.get(f"/api/v1/seo/cafe-links/{a.id}")).json()["data"]
    assert data["city"]["path"] == f"/cafes/{city.lower()}"
    assert any(n["name"] == "B" for n in data["nearby"])
    assert all(n["id"] != str(a.id) for n in data["nearby"])


@pytest.mark.asyncio
async def test_identical_cafe_sets_keep_only_most_specific(async_client, db_session):
    city = f"Dupeton{uuid4().hex[:6]}"
    slug = city.lower()
    await _cafe(db_session, city, "A", platform="pc", price=90)
    await _cafe(db_session, city, "B", platform="pc", price=95)
    await _cafe(db_session, city, "C", platform="playstation", price=400)

    # pc-gaming, under-100 ... under-300 all match exactly {A, B}
    pages = {p["path"] for p in (await async_client.get("/api/v1/seo/pages")).json()["data"]}
    assert f"/cafes/{slug}/pc-gaming" in pages
    assert not any(p.startswith(f"/cafes/{slug}/under-") for p in pages)

    dup = (await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "under-200"})).json()["data"]
    assert dup["index"] is False
    assert dup["canonical"] == f"/cafes/{slug}/pc-gaming"


async def _venue(db, city, name, *, kinds=(), area=None, lead=False):
    """A café with one activity tier per free-text kind, or none at all (a Booking Soon listing)."""
    owner = User(
        id=uuid4(), email=f"o_{uuid4().hex[:8]}@test.com", full_name="O",
        password_hash=get_password_hash("x"), role=UserRole.CAFE_OWNER, is_active=True,
    )
    db.add(owner)
    await db.flush()
    cafe = Cafe(
        id=uuid4(), owner_id=owner.id, name=name, address_line1="1 St", address_line2=area, city=city,
        state="Telangana", pincode="500001", phone_number="+919876543210",
        verification_status=VerificationStatus.VERIFIED, is_active=True, is_lead_listing=lead,
        opening_time=time(11, 0), closing_time=time(23, 0), bookable_stations=0 if lead else 5,
        latitude=17.5, longitude=78.5,
    )
    db.add(cafe)
    await db.flush()
    for kind in kinds:
        db.add(HardwareTier(
            id=uuid4(), cafe_id=cafe.id, name=kind, specs={}, price_per_hour=160,
            total_seats=2, app_bookable_seats=2, active_seats_count=2,
            is_active=True, tier_type="activity", activity_kind=kind,
        ))
    await db.commit()
    return cafe


@pytest.mark.asyncio
async def test_cue_sports_share_one_page_and_lead_names_count(async_client, db_session):
    city = f"Cuetown{uuid4().hex[:6]}"
    slug = city.lower()
    hall = await _venue(db_session, city, "Snooker Syndicate", kinds=["French Snooker Table", "pool in french table"])
    lead = await _venue(db_session, city, "Lucky Billiards ", lead=True)
    await _venue(db_session, city, "G5 Arena", lead=True)  # a vague name files under nothing
    await _venue(db_session, city, "Pixel Den", kinds=["Racing Simulator"])

    page = (await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "snooker"})).json()["data"]
    assert page["index"] is True
    assert set(page["cafeIds"]) == {str(hall.id), str(lead.id)}
    assert page["facet"]["heading"] == "Snooker & Pool Clubs"

    # The raw free-text slugs no longer make pages of their own.
    res = await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "french-snooker-table"})
    assert res.status_code == 404

    paths = {p["path"] for p in (await async_client.get("/api/v1/seo/pages")).json()["data"]}
    assert f"/cafes/{slug}/snooker" in paths


@pytest.mark.asyncio
async def test_area_pages_from_locality(async_client, db_session):
    city = f"Areatown{uuid4().hex[:6]}"
    slug = city.lower()
    # Two bookable cafés (they have priced setups) make a locality page indexable.
    await _venue(db_session, city, "BOUNCE Bowling ", area="Kompally", kinds=["Bowling Lane"])
    await _venue(db_session, city, "Wild Gaming", area="Kompally", kinds=["VR"])
    await _venue(db_session, city, "Elsewhere", area="Alwal", kinds=["English Snooker Table"])
    await _venue(db_session, city, "Long Address", area="2nd Floor, Some Building, Road No 5", kinds=["VR"])

    page = (await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "kompally"})).json()["data"]
    assert page["index"] is True and len(page["cafeIds"]) == 2
    assert page["facet"]["type"] == "area"

    pages = {p["path"]: p for p in (await async_client.get("/api/v1/seo/pages")).json()["data"]}
    assert pages[f"/cafes/{slug}/kompally"]["title"] == f"Gaming Cafés in Kompally, {city}"
    # One venue in an area is too thin to index; a full address line is not an area.
    assert f"/cafes/{slug}/alwal" not in pages
    assert not any("2nd-floor" in p for p in pages)


@pytest.mark.asyncio
async def test_area_page_indexable_with_two_listed_cafes(async_client, db_session):
    """No new restriction (2026-11-28): two listed "Booking Soon" cafés still make a locality page indexable."""
    city = f"Listedtown{uuid4().hex[:6]}"
    slug = city.lower()
    await _venue(db_session, city, "Lead One", area="Madhapur", lead=True)
    await _venue(db_session, city, "Lead Two", area="Madhapur", lead=True)
    await _venue(db_session, city, "Elsewhere", area="Alwal", kinds=["VR"])

    page = (await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "madhapur"})).json()["data"]
    assert len(page["cafeIds"]) == 2 and page["index"] is True


def test_one_name_per_game_area_and_card():
    assert game_slug("GTA5") == game_slug("GTA V Online") == game_slug("GTA 5") == "gta-5"
    assert game_slug("CS2") == "counter-strike-2"
    assert game_slug("FIFA") == game_slug("EA Sports FC 24") == "fifa"
    assert gpu_slug("I7 12th 3050") == ("rtx-3050", "RTX 3050")
    assert cafe_area("Kukatpally Housing Board Colony") == "KPHB Colony"
    assert cafe_area("Chikadpally metro pillar num b 1126") == "Chikkadpally"
    assert cafe_area("Chanda Nagar") == "Chandanagar"
    assert cafe_area("HAFEEZPET ") == "Hafeezpet"


def test_open_after_midnight():
    assert open_after_midnight(time(0, 0), time(23, 59))
    assert open_after_midnight(time(9, 0), time(9, 0))
    assert open_after_midnight(time(10, 0), time(3, 0))
    assert not open_after_midnight(time(11, 0), time(0, 0))
    assert not open_after_midnight(time(10, 0), time(23, 0))
    assert not open_after_midnight(None, time(3, 0))


@pytest.mark.asyncio
async def test_game_page_uses_the_device_that_runs_the_game(async_client, db_session):
    """AdamsDen's Xbox (110) must not price the Valorant page, and a console-only café with a leftover
    "titles" list must not appear on it."""
    city = f"Devicetown{uuid4().hex[:6]}"
    slug = city.lower()
    mixed = await _cafe(db_session, city, "Mixed", gpu="RX 7600", platform="pc", games=["Valorant"], price=180)
    db_session.add(HardwareTier(
        id=uuid4(), cafe_id=mixed.id, name="Xbox Series S", specs={"console": "Xbox Series S"}, price_per_hour=110,
        total_seats=1, app_bookable_seats=1, active_seats_count=1, is_active=True, platform="xbox", tier_type="gaming",
    ))
    await _cafe(db_session, city, "Pcs", gpu="RTX 4060", platform="pc", games=["Valorant"], price=150)
    ps = await _cafe(db_session, city, "Consoles", platform="playstation", price=90)
    ps.supported_games = {"titles": ["Valorant", "FIFA"], "playstation": ["GTA5", "GTA 6"]}
    await db_session.commit()

    page = (await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "valorant"})).json()["data"]
    assert str(ps.id) not in page["cafeIds"] and len(page["cafeIds"]) == 2
    assert page["stats"]["minPrice"] == 150 and page["stats"]["maxPrice"] == 180
    assert [x["price"] for x in page["setups"]] == [150, 180]
    assert page["fromPrices"] == {"pc": 150}

    # GTA 6 has its own pages; no second one here.
    res = await async_client.get("/api/v1/seo/page", params={"city": slug, "facet": "gta-6"})
    assert res.status_code == 404


@pytest.mark.asyncio
async def test_hyderabad_area_with_one_cafe_is_indexable(async_client, db_session):
    area = f"Zz{uuid4().hex[:6]}"
    await _venue(db_session, "Hyderabad", "Only One", area=area, lead=True)
    await _venue(db_session, "Hyderabad", "Somewhere", area="Alwal", kinds=["VR"])
    page = (await async_client.get("/api/v1/seo/page", params={"city": "hyderabad", "facet": area.lower()})).json()["data"]
    assert page["index"] is True and len(page["cafeIds"]) == 1
