"""GTA 6 launch: a player asks for a slot, the founder checks it with the café and taps Allow, which holds the seat
(a pending-payment booking) for the player. Off, or after the end date, it is normal booking."""
from datetime import date, datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, update

from app.api.v1.gta6_requests import effective
from app.core.game_platforms import tier_runs_gta6
from app.database import AsyncSessionLocal
from app.models.booking import Booking, BookingStatus
from app.models.gta6_request import Gta6SlotRequest
from app.models.hardware_tier import HardwareTier, PlatformType
from app.models.platform_setting import PlatformSetting
from app.models.user import UserRole

from tests.test_drops import DAY, _cafe_with_rig, _client, _h, _rig_body, _user, fake_razorpay  # noqa: F401

SOON = date.today() + timedelta(days=3)     # requests are taken up to a week ahead


async def _switch(on=True, until=None):
    async with AsyncSessionLocal() as db:
        s = (await db.execute(select(PlatformSetting).limit(1))).scalars().first()
        if s is None:
            s = PlatformSetting()
            db.add(s)
        s.gta6_requests_on, s.gta6_requests_until, s.gta6_whatsapp = on, until, "918142128389"
        await db.commit()


def _body(cafe, tier, start="19:00", hours=2, day=SOON, **extra):
    return {"cafeId": str(cafe.id), "hardwareTierId": str(tier.id), "sessionDate": str(day),
            "startTime": start, "durationHours": hours, "seatsCount": 1, **extra}


def test_gate_and_console_rules():
    class S:  # a settings row
        gta6_requests_on, gta6_requests_until = True, None
    assert effective(S()) is True
    S.gta6_requests_until = date(2026, 12, 3)
    assert effective(S(), date(2026, 12, 3)) is True and effective(S(), date(2026, 12, 4)) is False
    S.gta6_requests_on = False
    assert effective(S(), date(2026, 11, 20)) is False

    class T:
        def __init__(self, platform, name, tier_type=None):
            self.platform, self.name, self.model, self.specs, self.tier_type = platform, name, None, None, tier_type
    assert tier_runs_gta6(T(PlatformType.PC, "RTX 4070")) is False
    assert tier_runs_gta6(T(PlatformType.XBOX, "Xbox Series X")) is True
    assert tier_runs_gta6(T(PlatformType.PLAYSTATION, "PS5 Pro")) is True


@pytest.mark.asyncio
async def test_request_refused_when_off_or_not_a_gta6_console():
    owner, cafe, ps5 = await _cafe_with_rig(total=2)
    async with AsyncSessionLocal() as db:
        pc = HardwareTier(id=uuid4(), cafe_id=cafe.id, name="RTX 4070", price_per_hour=80.0, total_seats=4,
                          app_bookable_seats=4, active_seats_count=4, is_active=True, platform=PlatformType.PC)
        db.add(pc)
        await db.commit()
    u = await _user()
    async with _client() as c:
        await _switch(on=False)
        r = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, ps5))
        assert r.status_code == 422 and "GTA6_REQUESTS_OFF" in r.text
        await _switch(on=True)
        r = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, pc))
        assert r.status_code == 422 and "NOT_A_GTA6_CONSOLE" in r.text
        cfg = (await c.get("/api/v1/gta6-requests/config")).json()["data"]
        assert (cfg["enabled"], cfg["whatsapp"], cfg["until"]) == (True, "918142128389", None)
        assert str(cafe.id) not in cfg["instantCafeIds"]      # no Counter activity: still ask first


@pytest.mark.asyncio
async def test_request_is_saved_once_and_only_the_player_or_admin_can_read_it():
    owner, cafe, ps5 = await _cafe_with_rig(total=2)
    await _switch()
    u, other, admin = await _user(), await _user(), await _user(UserRole.ADMIN)
    async with _client() as c:
        a = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, ps5))
        b = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, ps5))
        assert a.status_code == 201 and b.status_code == 201
        ra, rb = a.json()["data"]["request"], b.json()["data"]["request"]
        assert ra["id"] == rb["id"] and ra["status"] == "requested" and ra["reference"].startswith("GR-")
        assert (await c.get(f"/api/v1/gta6-requests/{ra['id']}", headers=_h(u))).status_code == 200
        assert (await c.get(f"/api/v1/gta6-requests/{ra['id']}", headers=_h(admin))).status_code == 200
        assert (await c.get(f"/api/v1/gta6-requests/{ra['id']}", headers=_h(other))).status_code == 403
        q = (await c.get("/api/v1/admin/gta6-requests", headers=_h(admin))).json()["data"]
        assert q["waiting"] >= 1 and any(i["id"] == ra["id"] and i["player"]["phone"] for i in q["items"])
        assert (await c.get("/api/v1/admin/gta6-requests", headers=_h(u))).status_code == 403
        n = (await c.get("/api/v1/admin/gta6-requests/waiting-count", headers=_h(admin))).json()["data"]["count"]
        assert n == q["waiting"] and n >= 1
        assert (await c.get("/api/v1/admin/gta6-requests/waiting-count", headers=_h(u))).status_code == 403


@pytest.mark.asyncio
async def test_allow_holds_the_seat_and_a_second_allow_for_the_last_console_fails():
    owner, cafe, ps5 = await _cafe_with_rig(total=1)       # one console only
    await _switch()
    p1, p2, admin = await _user(), await _user(), await _user(UserRole.ADMIN)
    async with _client() as c:
        r1 = (await c.post("/api/v1/gta6-requests", headers=_h(p1), json=_body(cafe, ps5))).json()["data"]["request"]
        r2 = (await c.post("/api/v1/gta6-requests", headers=_h(p2), json=_body(cafe, ps5))).json()["data"]["request"]
        ok = await c.post(f"/api/v1/admin/gta6-requests/{r1['id']}/allow", headers=_h(admin))
        assert ok.status_code == 200, ok.text
        got = ok.json()["data"]["request"]
        assert got["status"] == "approved" and got["bookingId"] and got["payBy"]
        async with AsyncSessionLocal() as db:
            b = await db.get(Booking, UUID(got["bookingId"]))
            assert b.status == BookingStatus.PENDING_PAYMENT and str(b.gamer_id) == str(p1.id) and b.game == "GTA 6"
        no = await c.post(f"/api/v1/admin/gta6-requests/{r2['id']}/allow", headers=_h(admin))
        assert no.status_code in (400, 409, 422)
        async with AsyncSessionLocal() as db:
            assert (await db.get(Gta6SlotRequest, UUID(r2["id"]))).booking_id is None
            held = (await db.execute(select(Booking).where(Booking.gamer_id == p2.id))).scalars().all()
            assert held == []
        # the player sees it, and an answered request cannot be answered twice
        mine = (await c.get(f"/api/v1/gta6-requests/{r1['id']}", headers=_h(p1))).json()["data"]["request"]
        assert mine["status"] == "approved"
        assert (await c.post(f"/api/v1/admin/gta6-requests/{r1['id']}/decline", headers=_h(admin), json={})).status_code == 422


@pytest.mark.asyncio
async def test_decline_suggest_and_sixty_minute_expiry():
    owner, cafe, ps5 = await _cafe_with_rig(total=2)
    await _switch()
    p, admin = await _user(), await _user(UserRole.ADMIN)
    async with _client() as c:
        a = (await c.post("/api/v1/gta6-requests", headers=_h(p), json=_body(cafe, ps5, "19:00"))).json()["data"]["request"]
        d = await c.post(f"/api/v1/admin/gta6-requests/{a['id']}/decline", headers=_h(admin), json={"note": "Full tonight"})
        assert d.json()["data"]["request"]["status"] == "declined" and d.json()["data"]["request"]["note"] == "Full tonight"
        b = (await c.post("/api/v1/gta6-requests", headers=_h(p), json=_body(cafe, ps5, "20:00"))).json()["data"]["request"]
        s = await c.post(f"/api/v1/admin/gta6-requests/{b['id']}/suggest", headers=_h(admin), json={"suggestion": "Sat 9 PM works"})
        assert s.json()["data"]["request"]["status"] == "declined" and s.json()["data"]["request"]["suggestion"] == "Sat 9 PM works"
        e = (await c.post("/api/v1/gta6-requests", headers=_h(p), json=_body(cafe, ps5, "21:00"))).json()["data"]["request"]
        async with AsyncSessionLocal() as db:
            await db.execute(update(Gta6SlotRequest).where(Gta6SlotRequest.id == UUID(e["id"]))
                             .values(created_at=datetime.now(timezone.utc) - timedelta(minutes=61)))
            await db.commit()
        got = (await c.get(f"/api/v1/gta6-requests/{e['id']}", headers=_h(p))).json()["data"]["request"]
        assert got["status"] == "expired"


@pytest.mark.asyncio
async def test_admin_can_set_the_switch_and_the_flags_are_on_the_cafe():
    owner, cafe, ps5 = await _cafe_with_rig(total=2)
    admin = await _user(UserRole.ADMIN)
    async with _client() as c:
        r = await c.put("/api/v1/admin/gta6-requests/settings", headers=_h(admin),
                        json={"on": True, "until": "2026-12-03", "whatsapp": "+91 81421 28389"})
        assert r.status_code == 200 and r.json()["data"]["whatsapp"] == "918142128389" and r.json()["data"]["until"] == "2026-12-03"
        cleared = await c.put("/api/v1/admin/gta6-requests/settings", headers=_h(admin), json={"until": None})
        assert cleared.json()["data"]["until"] is None
        detail = (await c.get(f"/api/v1/cafes/{cafe.id}")).json()["data"]
        cafe_json = detail.get("cafe", detail)
        assert cafe_json["hasGta6"] is True and cafe_json["tiers"][0]["runsGta6"] is True
        listing = (await c.get("/api/v1/cafes", params={"limit": 50, "query": cafe.name})).json()["data"]["items"]
        mine = [i for i in listing if i["id"] == str(cafe.id)]
        assert mine and mine[0]["hasGta6"] is True


@pytest.mark.asyncio
async def test_a_request_more_than_a_week_ahead_is_refused():
    owner, cafe, ps5 = await _cafe_with_rig(total=2)
    await _switch()
    u = await _user()
    async with _client() as c:
        far = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, ps5, day=date.today() + timedelta(days=9)))
        assert far.status_code == 422 and "TOO_FAR_AHEAD" in far.text
        ok = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, ps5, day=date.today() + timedelta(days=7)))
        assert ok.status_code == 201, ok.text


@pytest.mark.asyncio
async def test_request_keeps_the_game_and_console_the_player_picked():
    owner, cafe, ps5 = await _cafe_with_rig(total=2)
    await _switch()
    u = await _user()
    async with _client() as c:
        r = (await c.post("/api/v1/gta6-requests", headers=_h(u),
                          json=_body(cafe, ps5, game="other", consoleLabel="PS5 Pro 2"))).json()["data"]["request"]
        assert r["game"] == "other" and r["consoleLabel"] == "PS5 Pro 2"
        d = (await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, ps5, "21:00"))).json()["data"]["request"]
        assert d["game"] == "gta6" and d["consoleLabel"] is None


@pytest.mark.casual
@pytest.mark.asyncio
async def test_allow_charges_the_gta_price_for_gta_and_the_tier_price_for_other_games():
    owner, cafe, ps5 = await _cafe_with_rig(total=4)       # tier price 100/hr
    await _switch()
    async with _client() as c:
        made = await c.post("/api/v1/owner/drops", json=_rig_body(cafe, ps5, "10:00", "23:00", seats=2, first=SOON), headers=_h(owner))
        assert made.status_code == 201, made.text           # drop price 250/hr, whole café day
        p1, p2, admin = await _user(), await _user(), await _user(UserRole.ADMIN)
        a = (await c.post("/api/v1/gta6-requests", headers=_h(p1), json=_body(cafe, ps5, "19:00", 2))).json()["data"]["request"]
        b = (await c.post("/api/v1/gta6-requests", headers=_h(p2), json=_body(cafe, ps5, "15:00", 2, game="other"))).json()["data"]["request"]
        ra = (await c.post(f"/api/v1/admin/gta6-requests/{a['id']}/allow", headers=_h(admin))).json()
        rb = (await c.post(f"/api/v1/admin/gta6-requests/{b['id']}/allow", headers=_h(admin))).json()
        assert ra["success"] and rb["success"], (ra, rb)
        async with AsyncSessionLocal() as db:
            ba = await db.get(Booking, UUID(ra["data"]["request"]["bookingId"]))
            bb = await db.get(Booking, UUID(rb["data"]["request"]["bookingId"]))
            assert float(ba.base_amount) == 500.0 and ba.game == "GTA 6"      # 250 x 2 hr, from the drop
            assert float(bb.base_amount) == 200.0                              # 100 x 2 hr, the setup's own price


def test_an_unidentified_playstation_is_not_told_gta6_is_busy():
    """A PS4 whose setup name does not say PS4 must not get the "busy because of GTA 6" treatment."""
    from types import SimpleNamespace as N
    ps = lambda name, specs=None: N(platform=N(value="playstation"), specs=specs or {}, name=name, model=None, tier_type=None)  # noqa: E731
    assert not tier_runs_gta6(ps("Gaming Station"))
    assert not tier_runs_gta6(ps("PS4"))
    assert not tier_runs_gta6(ps("Gaming Station", {"console": "PS4"}))
    assert tier_runs_gta6(ps("PS5")) and tier_runs_gta6(ps("Gaming Station", {"console": "PS5 Pro"}))


@pytest.mark.asyncio
async def test_a_confirmed_slot_link_goes_to_the_first_player_only():
    owner, cafe, ps5 = await _cafe_with_rig(total=1)
    p1, p2, admin = await _user(), await _user(), await _user(UserRole.ADMIN)
    body = {"cafeId": str(cafe.id), "hardwareTierId": str(ps5.id), "sessionDate": str(SOON), "startTime": "14:00", "durationHours": 3}
    async with _client() as c:
        assert (await c.post("/api/v1/admin/gta6-requests/offers", headers=_h(p1), json=body)).status_code in (401, 403)
        made = await c.post("/api/v1/admin/gta6-requests/offers", headers=_h(admin), json=body)
        assert made.status_code == 201, made.text
        token = made.json()["data"]["offer"]["token"]
        seen = (await c.get(f"/api/v1/gta6-requests/offers/{token}")).json()["data"]["offer"]
        assert seen["status"] == "open" and seen["startTime"] == "14:00" and seen["hours"] == 3
        won = await c.post(f"/api/v1/gta6-requests/offers/{token}/claim", headers=_h(p1))
        assert won.status_code == 200, won.text
        async with AsyncSessionLocal() as db:
            b = await db.get(Booking, UUID(won.json()["data"]["bookingId"]))
            assert b.status == BookingStatus.PENDING_PAYMENT and str(b.gamer_id) == str(p1.id)
        late = await c.post(f"/api/v1/gta6-requests/offers/{token}/claim", headers=_h(p2))
        assert late.status_code == 422
        assert (await c.get(f"/api/v1/gta6-requests/offers/{token}")).json()["data"]["offer"]["status"] == "held"
        # the player never pays: the hold lapses and the link goes back to the normal ask-for-a-slot flow
        async with AsyncSessionLocal() as db:
            await db.execute(update(Booking).where(Booking.id == UUID(won.json()["data"]["bookingId"])).values(status=BookingStatus.CANCELLED))
            await db.commit()
        assert (await c.get(f"/api/v1/gta6-requests/offers/{token}")).json()["data"]["offer"]["status"] == "lapsed"


@pytest.mark.asyncio
async def test_checkout_quote_shows_the_price_claiming_the_link_charges():
    owner, cafe, ps5 = await _cafe_with_rig(total=1)
    p1, admin = await _user(), await _user(UserRole.ADMIN)
    body = {"cafeId": str(cafe.id), "hardwareTierId": str(ps5.id), "sessionDate": str(SOON), "startTime": "14:00", "durationHours": 3}
    quote = {"cafeId": str(cafe.id), "hardwareTierId": str(ps5.id), "sessionDate": str(SOON), "startTime": "14:00", "durationHours": 3, "seatsCount": 1}
    async with _client() as c:
        token = (await c.post("/api/v1/admin/gta6-requests/offers", headers=_h(admin), json=body)).json()["data"]["offer"]["token"]
        plain = (await c.post("/api/v1/bookings/quote", json=quote)).json()["data"]
        linked = (await c.post("/api/v1/bookings/quote", json={**quote, "offerToken": token})).json()["data"]
        # a different slot never borrows the link's price
        other = (await c.post("/api/v1/bookings/quote", json={**quote, "startTime": "17:00", "offerToken": token})).json()["data"]
        assert other["base_amount"] == plain["base_amount"] if "base_amount" in other else other["baseAmount"] == plain["baseAmount"]
        won = await c.post(f"/api/v1/gta6-requests/offers/{token}/claim", headers=_h(p1))
        assert won.status_code == 200, won.text
        async with AsyncSessionLocal() as db:
            b = await db.get(Booking, UUID(won.json()["data"]["bookingId"]))
            charged = float(b.total_amount)
        got = linked.get("total", linked.get("totalAmount"))
        assert abs(got - charged) < 0.01, (got, charged)


@pytest.mark.asyncio
async def test_a_confirmed_window_can_be_booked_in_whole_hours_inside_it_only():
    owner, cafe, ps5 = await _cafe_with_rig(total=1)
    p1, admin = await _user(), await _user(UserRole.ADMIN)
    body = {"cafeId": str(cafe.id), "hardwareTierId": str(ps5.id), "sessionDate": str(SOON), "startTime": "14:00", "durationHours": 3}
    async with _client() as c:
        token = (await c.post("/api/v1/admin/gta6-requests/offers", headers=_h(admin), json=body)).json()["data"]["offer"]["token"]
        claim = lambda **b: c.post(f"/api/v1/gta6-requests/offers/{token}/claim", headers=_h(p1), json=b)
        # half hours, or a time that runs past the confirmed window, are refused and leave the link open
        assert (await claim(startTime="14:00", durationHours=1.5)).status_code == 422
        assert (await claim(startTime="16:00", durationHours=2)).status_code == 422
        assert (await c.get(f"/api/v1/gta6-requests/offers/{token}")).json()["data"]["offer"]["status"] == "open"
        won = await claim(startTime="15:00", durationHours=2)
        assert won.status_code == 200, won.text
        async with AsyncSessionLocal() as db:
            b = await db.get(Booking, UUID(won.json()["data"]["bookingId"]))
            assert b.start_time.hour == 15 and float(b.duration_hours) == 2.0


def test_a_cafe_selling_1_3_and_5_hour_packages_never_gets_4_hours_inside_a_5_hour_window():
    from types import SimpleNamespace
    from datetime import time as t
    from app.api.v1.gta6_requests import offer_fits
    o = SimpleNamespace(start_time=t(14, 0), hours=5.0, seats=1)
    packs = {1.0, 3.0, 5.0}
    assert offer_fits(o, t(14, 0), 5.0, 1, packs) and offer_fits(o, t(14, 0), 3.0, 1, packs) and offer_fits(o, t(16, 0), 1.0, 1, packs)
    assert not offer_fits(o, t(14, 0), 4.0, 1, packs)      # 4 hours is not a package
    assert not offer_fits(o, t(14, 0), 2.0, 1, packs)
    assert not offer_fits(o, t(17, 0), 3.0, 1, packs)      # runs past the confirmed window


@pytest.mark.asyncio
async def test_the_same_player_tapping_pay_again_keeps_their_held_seat_and_the_public_link_hides_the_booking():
    owner, cafe, ps5 = await _cafe_with_rig(total=1)
    p1, p2, admin = await _user(), await _user(), await _user(UserRole.ADMIN)
    body = {"cafeId": str(cafe.id), "hardwareTierId": str(ps5.id), "sessionDate": str(SOON), "startTime": "14:00", "durationHours": 2}
    async with _client() as c:
        token = (await c.post("/api/v1/admin/gta6-requests/offers", headers=_h(admin), json=body)).json()["data"]["offer"]["token"]
        first = await c.post(f"/api/v1/gta6-requests/offers/{token}/claim", headers=_h(p1), json={})
        again = await c.post(f"/api/v1/gta6-requests/offers/{token}/claim", headers=_h(p1), json={})
        assert first.status_code == 200 and again.status_code == 200
        assert first.json()["data"]["bookingId"] == again.json()["data"]["bookingId"]
        assert (await c.post(f"/api/v1/gta6-requests/offers/{token}/claim", headers=_h(p2), json={})).status_code == 422
        assert "bookingId" not in (await c.get(f"/api/v1/gta6-requests/offers/{token}")).json()["data"]["offer"]


@pytest.mark.asyncio
async def test_gta6_cafe_list_and_game_search_include_a_café_whose_setup_runs_it():
    owner, cafe, ps5 = await _cafe_with_rig(total=2)
    async with _client() as c:
        gta6 = (await c.get("/api/v1/cafes/gta6")).json()["data"]
        mine = [g for g in gta6 if g["id"] == str(cafe.id)]
        assert mine and mine[0]["price"] > 0 and mine[0]["isLeadListing"] is False
        # The owner never typed "GTA 6" as a game, yet the game search lists the café under it.
        games = (await c.get("/api/v1/cafes/games")).json()["data"]
        listed = [g for g in games if g["id"] == str(cafe.id)]
        assert listed and "GTA 6" in listed[0]["games"]


@pytest.mark.asyncio
async def test_a_cafe_running_its_counter_is_booked_straight_away_and_its_people_hear_when_someone_looks():
    from datetime import time as dtime
    from app.models.counter import CounterSession
    from app.models.cafe import Cafe
    from app.models.notification import Notification
    owner, cafe, ps5 = await _cafe_with_rig(total=2)
    await _switch()
    u, admin = await _user(), await _user(UserRole.ADMIN)
    async with _client() as c:
        # Not on the Counter yet: asking is still the way, and a look is still told to the founder and the café.
        assert str(cafe.id) not in (await c.get("/api/v1/gta6-requests/config")).json()["data"]["instantCafeIds"]
        look = {"cafeId": str(cafe.id), "hardwareTierId": str(ps5.id), "sessionDate": str(SOON)}
        assert (await c.post("/api/v1/gta6-requests/looking", headers=_h(u), json=look)).json()["data"]["sent"] is True
        again = await c.post("/api/v1/gta6-requests/looking", headers=_h(u), json=look)      # same person, same 20 minutes: no second buzz
        assert again.json()["data"]["sent"] is False
        async with AsyncSessionLocal() as db:
            rows = (await db.execute(select(Notification).where(Notification.user_id == owner.id,
                                                                Notification.title.like("A player is looking%")))).scalars().all()
            assert len(rows) == 1 and rows[0].link == "/owner/counter"
            admin_rows = (await db.execute(select(Notification).where(Notification.user_id == admin.id,
                                                                      Notification.title == "Looking at a PS5 slot"))).scalars().all()
            assert admin_rows and "via " in admin_rows[0].message and "first booking" in admin_rows[0].message
        # Every look is logged for the admin list, with who it was and how they found us.
        log = (await c.get("/api/v1/admin/gta6-requests/looking", headers=_h(admin))).json()["data"]["looks"]
        assert log and log[0]["signedIn"] is True and log[0]["setup"] and log[0]["source"]
        # Another visitor in the same 20 minutes is told too (the founder wants every person), the café is not buzzed twice.
        other = await c.post("/api/v1/gta6-requests/looking", json={**look, "sessionId": "visitor-2"})
        assert other.json()["data"]["sent"] is False
        async with AsyncSessionLocal() as db:
            assert len((await db.execute(select(Notification).where(
                Notification.user_id == admin.id, Notification.title == "Looking at a PS5 slot"))).scalars().all()) == 2
        # The café's own owner browsing their page buzzes nobody.
        assert (await c.post("/api/v1/gta6-requests/looking", headers=_h(owner), json=look)).json()["data"]["sent"] is False

        # The café starts using its Counter: slots are live, so no "ask for this slot".
        async with AsyncSessionLocal() as db:
            db.add(CounterSession(cafe_id=cafe.id, tier_id=ps5.id, machine_no=1, session_date=datetime.now().date(),
                                  start_time=dtime(10, 0), end_time=dtime(11, 0)))
            await db.commit()
        # Trying the Counter is not enough: only XQZ takes direct bookings, every other café is still asked first.
        assert str(cafe.id) not in (await c.get("/api/v1/gta6-requests/config")).json()["data"]["instantCafeIds"]
        async with AsyncSessionLocal() as db:
            (await db.get(Cafe, cafe.id)).slug = "xqz-hyderabad-gachibowli"
            await db.commit()
        assert str(cafe.id) in (await c.get("/api/v1/gta6-requests/config")).json()["data"]["instantCafeIds"]
        r = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, ps5))
        assert r.status_code == 422 and "GTA6_BOOK_DIRECT" in r.text

        # XQZ is never asked, not even for a big group or a busy time: everything there is booked and paid straight away.
        big = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, ps5, seatsCount=3))
        assert big.status_code == 422 and "GTA6_BOOK_DIRECT" in big.text
        from app.models.hardware_tier import HardwareTier
        async with AsyncSessionLocal() as db:
            pc = HardwareTier(id=uuid4(), cafe_id=cafe.id, name="Gaming PC", price_per_hour=80.0, total_seats=20,
                              app_bookable_seats=20, active_seats_count=20, is_active=True)
            db.add(pc)
            await db.commit()
        # 2 or more PCs are asked first at every café, XQZ too (they may not have that many free); 1 PC is booked directly.
        pc_big = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, pc, seatsCount=2))
        assert pc_big.status_code == 201, pc_big.text
        pc_one = await c.post("/api/v1/gta6-requests", headers=_h(u), json=_body(cafe, pc, seatsCount=1, start="21:00"))
        assert pc_one.status_code == 422 and "GTA6_BOOK_DIRECT" in pc_one.text
        # Someone looking at a PC (any setup) also pings the founder.
        pc_look = await c.post("/api/v1/gta6-requests/looking", headers=_h(u), json={**look, "hardwareTierId": str(pc.id), "sessionDate": str(SOON)})
        assert pc_look.json()["data"]["sent"] is True


@pytest.mark.asyncio
async def test_open_slots_lists_unsold_links_publicly_and_drops_them_once_claimed():
    owner, cafe, ps5 = await _cafe_with_rig(total=1)
    p1, admin = await _user(), await _user(UserRole.ADMIN)
    body = {"cafeId": str(cafe.id), "hardwareTierId": str(ps5.id), "sessionDate": str(SOON), "startTime": "15:00", "durationHours": 2}
    async with _client() as c:
        token = (await c.post("/api/v1/admin/gta6-requests/offers", headers=_h(admin), json=body)).json()["data"]["offer"]["token"]
        listed = (await c.get("/api/v1/gta6-requests/open-slots", params={"cafe_id": str(cafe.id)})).json()["data"]["offers"]
        assert [o["token"] for o in listed] == [token] and "bookingId" not in listed[0]
        assert (await c.post(f"/api/v1/gta6-requests/offers/{token}/claim", headers=_h(p1))).status_code == 200
        assert (await c.get("/api/v1/gta6-requests/open-slots", params={"cafe_id": str(cafe.id)})).json()["data"]["offers"] == []
