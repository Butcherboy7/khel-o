"""A game can cost more than the others on the same setup (GTA 6): typed on the owner form or in the owner app,
charged by the quote and the booking alike, with no end date."""
from datetime import date, time, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest

from app.core.security import create_access_token, get_password_hash
from app.models.cafe import Cafe, VerificationStatus
from app.models.hardware_tier import HardwareTier
from app.models.user import User, UserRole
from app.models.user_role import UserRoleMapping
from app.services import owner_form as of
from app.services.listing_publisher import gaming_fields
from app.services.pricing_service import base_price_for_minutes, clean_game_prices, tier_for_game

GTA = {"gta6": {"name": "GTA 6", "hour": 250, "half": None, "lengths": {"180": 650}}}


class _Tier:
    price_per_hour, price_15m, price_30m, coop_price_30m, coop_extra_player_price = 120, 40, 70, 90, 50
    length_prices = {"180": 300}
    game_prices = GTA


def test_the_named_game_uses_its_own_prices_and_nothing_else_does():
    t = _Tier()
    for typed in ("GTA 6", "gta vi", "Grand Theft Auto VI"):
        g = tier_for_game(t, typed)
        assert base_price_for_minutes(g, 60) == Decimal("250.00")
        assert base_price_for_minutes(g, 30) == Decimal("125.00")          # never the ₹70 normal half hour
        assert base_price_for_minutes(g, 180) == Decimal("650.00")
        assert base_price_for_minutes(g, 60, players=2, is_coop=True) == Decimal("300.00")
        assert base_price_for_minutes(g, 60, seats=2) == Decimal("500.00")
    for other in (None, "", "FC 26", "GTA V", "Another game"):
        assert tier_for_game(t, other) is t


def test_bad_game_prices_are_refused_in_plain_words():
    assert clean_game_prices({"GTA VI": {"hour": "250", "half": "", "lengths": {"180": 650, "300": ""}}}) == GTA
    assert clean_game_prices(None) == {}
    for bad in ({"GTA 6": {}}, {"GTA 6": {"hour": 0}}, {"GTA 6": {"hour": 100, "half": 200}}, {"GTA 6": {"hour": 100, "lengths": {"100": 5}}}):
        with pytest.raises(ValueError, match="GTA 6"):
            clean_game_prices(bad)


def _answers(**kw):
    return {"items": [{"id": "a", "kind": "ps5", "qty": 2, "price": 120, "model": "ps5_slim",
                       "gamePrices": {"GTA 6": {"price": 250, "price30": 140, "packages": [{"hours": 3, "price": 650}]}, "FC 26": {"price": 150}}},
                      {"id": "b", "kind": "ps4", "qty": 2, "price": 80, "gamePrices": {"GTA 6": {"price": 250}}}],
            "games": ["GTA 6", "FC 26"], **kw}


def _setups(a, eff=None):
    return of.to_draft_patch(of._clean(a, Cafe(id=uuid4())), {}, eff or {}, None)["setups"]


def test_owner_form_price_reaches_the_listing_only_where_the_game_runs():
    ps5, ps4 = _setups(_answers(gta6Price="different", gamePriceNames=["FC 26"]))
    f = gaming_fields(ps5)
    assert f["game_prices"]["gta6"] == {"name": "GTA 6", "hour": 250, "half": 140, "lengths": {"180": 650}}
    assert f["game_prices"]["fc 26"]["hour"] == 150
    assert gaming_fields(ps4)["game_prices"] == {}                        # GTA 6 does not run on a PS4


def test_same_price_clears_an_old_one_and_not_asked_leaves_it():
    eff = {"setups": [{"key": "k", "kind": "ps5", "quantity": 2, "price": {"amount": 120, "unit": "per_setup_hour"}, "gamePrices": GTA}]}
    assert gaming_fields(_setups(_answers(gta6Price="same"), eff)[0])["game_prices"] == {}
    kept = _setups(_answers(), eff)[0]
    assert kept["gamePrices"] == GTA
    kept.pop("gamePrices")
    assert "game_prices" not in gaming_fields(kept)                       # an old draft never erases a live price


def test_the_form_asks_when_gta6_is_picked():
    clean = lambda **kw: of._clean(_answers(**kw), Cafe(id=uuid4()))  # noqa: E731
    assert any("same price as other games" in m for m in of.missing(clean()))
    assert not any("GTA 6" in m for m in of.missing(clean(gta6Price="same")))
    a = clean(gta6Price="different")
    a["items"][0]["gamePrices"] = {}
    assert [m for m in of.missing(a) if "GTA 6" in m] == ["PlayStation 5: GTA 6 price"]
    diff = of.changes(clean(gta6Price="same"), clean(gta6Price="different"))
    assert any("GTA 6: ₹250/hr" in (c["after"] or "") for c in diff)


async def _cafe(db_session):
    owner = User(id=uuid4(), email=f"gp_{uuid4().hex[:8]}@test.com", password_hash=get_password_hash("UnitTestPw123"),
                 full_name="GP Owner", role=UserRole.CAFE_OWNER, is_active=True)
    db_session.add(owner)
    await db_session.flush()
    db_session.add(UserRoleMapping(id=uuid4(), user_id=owner.id, role=UserRole.CAFE_OWNER))
    cafe = Cafe(id=uuid4(), owner_id=owner.id, name=f"GP {uuid4().hex[:5]}", address_line1="1 St", city="Hyderabad", state="Telangana",
                pincode="500001", phone_number="+919000000072", verification_status=VerificationStatus.VERIFIED, is_active=True,
                opening_time=time(0, 0), closing_time=time(23, 59))
    tier = HardwareTier(id=uuid4(), cafe_id=cafe.id, name="PS5", platform="playstation", model="PS5", specs={"console": "PlayStation 5"},
                        total_seats=4, app_bookable_seats=4, active_seats_count=4, reserved_walkin_seats=0, price_per_hour=120)
    db_session.add(cafe)
    await db_session.flush()
    db_session.add(tier)
    await db_session.commit()
    return cafe, tier, {"Authorization": f"Bearer {create_access_token(subject=str(owner.id), role=owner.role.value)}"}


async def test_quote_and_booking_charge_the_same_game_price(db_session, async_client):
    cafe, tier, h = await _cafe(db_session)
    url = f"/api/v1/cafes/{cafe.id}/tiers/{tier.id}"
    r = await async_client.patch(url, headers=h, json={"gamePrices": {"GTA 6": {"hour": 250, "lengths": {"180": 650}}}})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["hardwareTier"]["gamePrices"] == GTA
    assert (await async_client.patch(url, headers=h, json={"gamePrices": {"GTA 6": {"hour": 0}}})).status_code == 422
    seen = (await async_client.get(f"/api/v1/cafes/{cafe.id}")).json()["data"]["cafe"]["tiers"][0]
    assert seen["gamePrices"] == GTA                                       # checkout can show it before asking
    # The owner's "₹99 for 1 hour" is a normal-price deal, so it must not undercut the GTA 6 price.
    promo = await async_client.post("/api/v1/promotions", headers=h, json={
        "cafeId": str(cafe.id), "title": "Happy hour", "promotionType": "fixed_price", "fixedPriceAmount": 99, "minDurationHours": 1, "applicableTierId": str(tier.id),
        "validFrom": "2026-01-01T00:00:00Z", "validUntil": "2030-01-01T00:00:00Z", "daysOfWeek": list(range(7)), "startHour": 0, "endHour": 24})
    assert promo.status_code == 201, promo.text
    day = str(date.today() + timedelta(days=2))
    slot = {"cafeId": str(cafe.id), "hardwareTierId": str(tier.id), "sessionDate": day, "startTime": "18:00:00", "durationHours": 1, "seatsCount": 1}

    async def quote(**kw):
        q = await async_client.post("/api/v1/bookings/quote", json={**slot, **kw})
        assert q.status_code == 200, q.text
        return q.json()["data"]
    normal, gta = await quote(), await quote(game="GTA 6")
    assert (normal["baseAmount"], normal["discountAmount"]) == (120, 21)
    assert (gta["baseAmount"], gta["discountAmount"], gta["availableOffers"]) == (250, 0, [])
    assert gta["pricesByMinutes"]["180"] == 650
    pid = promo.json()["data"]
    pid = (pid.get("promotion") or pid)["id"]
    assert "GTA 6" in (await quote(game="GTA 6", promotionId=pid))["offerNote"]

    gamer = User(id=uuid4(), email=f"gm_{uuid4().hex[:8]}@test.com", password_hash=get_password_hash("UnitTestPw123"),
                 full_name="Gamer", role=UserRole.GAMER, is_active=True, phone_number="+919000000073")
    db_session.add(gamer)
    await db_session.commit()
    gh = {"Authorization": f"Bearer {create_access_token(subject=str(gamer.id), role=gamer.role.value)}"}
    b = await async_client.post("/api/v1/bookings", headers=gh, json={**slot, "game": "GTA 6"})
    assert b.status_code == 201, b.text
    got = b.json()["data"]["booking"]
    mine = (await async_client.post("/api/v1/bookings/quote", headers=gh, json={**slot, "game": "GTA 6"})).json()["data"]
    assert (got["baseAmount"], got["discountAmount"], got["totalAmount"]) == (250, 0, mine["total"])

    await db_session.refresh(tier)
    from app.services.drop_service import gta6_price_for                   # the ask-first and slot-link price, with no live listing
    assert await gta6_price_for(db_session, cafe.id, tier.id, date.today() + timedelta(days=2), time(18), 3, 2) == Decimal("1300")
