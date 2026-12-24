"""Booking soon (lead) cafés: a player asks for a slot, the founder phones the café and records the answer.
No payment goes through KHEL-O. A yes gives a hold code; the café is paid directly."""
import uuid
from datetime import date, timedelta

from app.api.v1.lead_requests import _pitch, whatsapp_number
from app.models.cafe import Cafe, VerificationStatus
from app.models.user import UserRole
from tests.conftest import auth_headers, create_test_user

SOON = date.today() + timedelta(days=3)


async def _lead(db_session, name="ABC Gaming Cafe", lead=True, **kw) -> Cafe:
    owner = await create_test_user(db_session, role=UserRole.CAFE_OWNER)
    await db_session.flush()
    fields = dict(id=uuid.uuid4(), owner_id=owner.id, name=name, address_line1="1 Test Rd", city="Bengaluru",
                  state="Karnataka", pincode="560001", phone_number="+919876543210",
                  verification_status=VerificationStatus.VERIFIED, is_active=True, is_lead_listing=lead,
                  amenities=[], photos=[], supported_games={}, menu_photos=[], house_rules=[], social_links={})
    fields.update(kw)
    cafe = Cafe(**fields)
    db_session.add(cafe)
    await db_session.commit()
    return cafe


def _body(cafe, **extra):
    return {"cafeId": str(cafe.id), "platformPref": "pc", "game": "Valorant", "sessionDate": str(SOON),
            "startTime": "18:00", "durationHours": 2, "seatsCount": 2, "phone": "9876500001", **extra}


async def test_request_is_saved_once_and_admin_sees_it_batched(db_session, async_client):
    cafe = await _lead(db_session)
    gamer = await create_test_user(db_session, role=UserRole.GAMER)
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()

    a = await async_client.post("/api/v1/lead-requests", json=_body(cafe), headers=auth_headers(gamer))
    b = await async_client.post("/api/v1/lead-requests", json=_body(cafe), headers=auth_headers(gamer))
    assert a.status_code == 201, a.text
    ra, rb = a.json()["data"]["request"], b.json()["data"]["request"]
    assert ra["id"] == rb["id"] and ra["status"] == "requested" and ra["reference"].startswith("LS-")

    desk = (await async_client.get("/api/v1/admin/lead-desk", headers=auth_headers(admin))).json()["data"]
    row = next(r for r in desk["items"] if r["id"] == str(cafe.id))
    assert row["waitingCount"] == 1 and row["players30"] == 1 and desk["waiting"] >= 1
    assert row["whatsappUrl"].startswith("https://wa.me/919876543210?text=")
    assert "1 gamer has asked" in row["pitch"]


async def test_joined_cafe_refuses_a_request_and_only_owner_of_request_can_read(db_session, async_client):
    live = await _lead(db_session, "Joined Cafe", lead=False)
    lead = await _lead(db_session)
    u, other = await create_test_user(db_session, role=UserRole.GAMER), await create_test_user(db_session, role=UserRole.GAMER)
    await db_session.commit()
    r = await async_client.post("/api/v1/lead-requests", json=_body(live), headers=auth_headers(u))
    assert r.status_code == 422 and "NOT_A_LEAD_CAFE" in r.text
    made = (await async_client.post("/api/v1/lead-requests", json=_body(lead), headers=auth_headers(u))).json()["data"]["request"]
    assert (await async_client.get(f"/api/v1/lead-requests/{made['id']}", headers=auth_headers(u))).status_code == 200
    assert (await async_client.get(f"/api/v1/lead-requests/{made['id']}", headers=auth_headers(other))).status_code == 403


async def test_past_far_and_phone_rules(db_session, async_client):
    cafe = await _lead(db_session)
    u = await create_test_user(db_session, role=UserRole.GAMER)
    await db_session.commit()
    h = auth_headers(u)
    past = await async_client.post("/api/v1/lead-requests", json=_body(cafe, sessionDate=str(date.today() - timedelta(days=1))), headers=h)
    assert past.status_code == 422 and "INVALID_START_TIME" in past.text
    far = await async_client.post("/api/v1/lead-requests", json=_body(cafe, sessionDate=str(date.today() + timedelta(days=40))), headers=h)
    assert far.status_code == 422 and "TOO_FAR_AHEAD" in far.text
    bad = await async_client.post("/api/v1/lead-requests", json=_body(cafe, phone="123"), headers=h)
    assert bad.status_code == 422 and "PHONE_REQUIRED" in bad.text


async def test_yes_gives_hold_code_no_and_alternative_tell_the_player(db_session, async_client):
    cafe = await _lead(db_session)
    u = await create_test_user(db_session, role=UserRole.GAMER)
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    ids = []
    for t in ("17:00", "18:00", "19:00"):
        r = await async_client.post("/api/v1/lead-requests", json=_body(cafe, startTime=t), headers=auth_headers(u))
        ids.append(r.json()["data"]["request"]["id"])
    ah = auth_headers(admin)

    yes = (await async_client.post(f"/api/v1/admin/lead-desk/requests/{ids[0]}/decide", json={"outcome": "available"}, headers=ah)).json()["data"]["request"]
    assert yes["status"] == "available" and yes["holdCode"].startswith("KH-") and yes["holdUntil"]
    # Only the player sees the code on their own request
    mine = (await async_client.get(f"/api/v1/lead-requests/{ids[0]}", headers=auth_headers(u))).json()["data"]["request"]
    assert mine["holdCode"] == yes["holdCode"]

    no = (await async_client.post(f"/api/v1/admin/lead-desk/requests/{ids[1]}/decide", json={"outcome": "unavailable", "note": "Full that night"}, headers=ah)).json()["data"]["request"]
    assert no["status"] == "unavailable" and no["holdCode"] is None

    miss = await async_client.post(f"/api/v1/admin/lead-desk/requests/{ids[2]}/decide", json={"outcome": "alternative"}, headers=ah)
    assert miss.status_code == 422 and "SUGGESTION_REQUIRED" in miss.text
    alt = (await async_client.post(f"/api/v1/admin/lead-desk/requests/{ids[2]}/decide", json={"outcome": "alternative", "suggestion": "8-10 PM is free"}, headers=ah)).json()["data"]["request"]
    assert alt["status"] == "alternative" and alt["suggestion"] == "8-10 PM is free"

    again = await async_client.post(f"/api/v1/admin/lead-desk/requests/{ids[0]}/decide", json={"outcome": "unavailable"}, headers=ah)
    assert again.status_code == 422 and "ALREADY_DECIDED" in again.text


async def test_no_answer_keeps_it_waiting_and_logs_the_attempt(db_session, async_client):
    cafe = await _lead(db_session)
    u = await create_test_user(db_session, role=UserRole.GAMER)
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    rid = (await async_client.post("/api/v1/lead-requests", json=_body(cafe), headers=auth_headers(u))).json()["data"]["request"]["id"]
    ah = auth_headers(admin)
    r = (await async_client.post(f"/api/v1/admin/lead-desk/requests/{rid}/decide", json={"outcome": "no_answer"}, headers=ah)).json()["data"]["request"]
    assert r["status"] == "requested"
    log = (await async_client.get(f"/api/v1/admin/lead-desk/cafes/{cafe.id}/log", headers=ah)).json()["data"]
    assert log and log[0]["kind"] == "no_answer"


async def test_attended_only_after_start_and_only_when_confirmed(db_session, async_client):
    cafe = await _lead(db_session)
    u = await create_test_user(db_session, role=UserRole.GAMER)
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    rid = (await async_client.post("/api/v1/lead-requests", json=_body(cafe), headers=auth_headers(u))).json()["data"]["request"]["id"]
    early = await async_client.post(f"/api/v1/lead-requests/{rid}/attended", json={"attended": True}, headers=auth_headers(u))
    assert early.status_code == 422 and "NOT_CONFIRMED" in early.text
    await async_client.post(f"/api/v1/admin/lead-desk/requests/{rid}/decide", json={"outcome": "available"}, headers=auth_headers(admin))
    early = await async_client.post(f"/api/v1/lead-requests/{rid}/attended", json={"attended": True}, headers=auth_headers(u))
    assert early.status_code == 422 and "TOO_EARLY" in early.text   # session is days away


async def test_profile_update_log_and_funnel(db_session, async_client):
    cafe = await _lead(db_session)
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    gamer = await create_test_user(db_session, role=UserRole.GAMER)
    await db_session.commit()
    ah = auth_headers(admin)
    p = await async_client.patch(f"/api/v1/admin/lead-desk/cafes/{cafe.id}", headers=ah, json={
        "leadStatus": "interested", "leadOwnerName": "Ravi", "leadOwnerPhone": "98 7654 3211", "leadInstagram": "@abc.gaming",
        "leadIgFollowers": 5400, "leadGames": {"gta6": "yes", "bogus": "yes"}, "rigsConfirmed": True})
    assert p.status_code == 200, p.text
    row = p.json()["data"]["cafe"]
    assert row["leadStatus"] == "interested" and row["ownerPhone"] == "+919876543211" and row["instagram"] == "abc.gaming"
    assert row["games"] == {"gta6": "yes"} and row["rigsConfirmedAt"]
    assert row["whatsappUrl"].startswith("https://wa.me/919876543211")      # the owner's own mobile wins
    assert (await async_client.patch(f"/api/v1/admin/lead-desk/cafes/{cafe.id}", headers=auth_headers(gamer), json={})).status_code in (401, 403)

    log = await async_client.post(f"/api/v1/admin/lead-desk/cafes/{cafe.id}/log", headers=ah, json={"kind": "call_connected", "note": "Wants a demo", "nextFollowUp": str(SOON)})
    assert log.status_code == 201
    desk = (await async_client.get("/api/v1/admin/lead-desk?leadStatus=interested", headers=ah)).json()["data"]
    assert desk["funnel"]["interested"] >= 1
    r = next(x for x in desk["items"] if x["id"] == str(cafe.id))
    assert r["nextFollowUp"] == str(SOON) and r["lastContactedAt"]
    csv = await async_client.get("/api/v1/admin/lead-desk/export.csv", headers=ah)
    assert csv.status_code == 200 and "ABC Gaming Cafe" in csv.text


def test_pitch_quotes_only_real_numbers_and_placeholder_phone_has_no_whatsapp():
    class C:
        name, city = "ABC", "Pune"
        lead_owner_phone, phone_number = None, "0000000000"
    assert whatsapp_number(C()) is None
    cold = _pitch(C(), 0, 0, 0, 0)
    assert "asked us" not in cold and "voted" not in cold and "already on our list" in cold
    warm = _pitch(C(), 7, 3, 3, 2)
    assert "3 gamers have asked" in warm and "7 people have voted" in warm and "2 confirmed players" in warm


async def test_admin_inbox_groups_what_is_waiting(db_session, async_client):
    cafe = await _lead(db_session)
    u = await create_test_user(db_session, role=UserRole.GAMER)
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    await async_client.post("/api/v1/lead-requests", json=_body(cafe), headers=auth_headers(u))
    r = await async_client.get("/api/v1/admin/inbox", headers=auth_headers(admin))
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    keys = [g["key"] for g in d["groups"]]
    assert keys[:2] == ["lead", "gta6"] and d["total"] >= 1
    lead = d["groups"][0]
    assert lead["count"] >= 1 and lead["items"][0]["title"].endswith(cafe.name)
    assert (await async_client.get("/api/v1/admin/inbox", headers=auth_headers(u))).status_code in (401, 403)


async def test_admin_types_in_setups_and_players_see_them(db_session, async_client):
    cafe = await _lead(db_session)
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    h = auth_headers(admin)
    url = f"/api/v1/admin/lead-desk/cafes/{cafe.id}/setups"
    body = {"setups": [
        {"name": "Gaming PC", "kind": "pc", "pricePerHour": 120, "seats": 10, "gpu": "RTX 4060", "cpu": "i5-12400F", "refreshRateHz": 144},
        {"name": "PS5 Lounge", "kind": "ps5", "pricePerHour": 200, "seats": 2}],
        "openingTime": "10:00", "closingTime": "23:00"}
    r = await async_client.put(url, json=body, headers=h)
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert [s["kind"] for s in d["setups"]] == ["pc", "ps5"] and d["openingTime"] == "10:00"
    assert d["setups"][0]["gpu"] == "RTX 4060" and d["setups"][1]["seats"] == 2

    # Edit one, drop the other: the dropped setup is switched off, not left behind.
    pc = d["setups"][0]
    r2 = await async_client.put(url, json={"setups": [{**pc, "pricePerHour": 150}]}, headers=h)
    d2 = r2.json()["data"]
    assert len(d2["setups"]) == 1 and d2["setups"][0]["pricePerHour"] == 150

    pub = (await async_client.get(f"/api/v1/cafes/{cafe.id}")).json()["data"]
    names = [t["name"] for t in (pub.get("cafe", pub)).get("tiers", [])]
    assert names == ["Gaming PC"]


async def test_setups_refuse_a_live_cafe_and_a_player(db_session, async_client):
    live = await _lead(db_session, "Live Cafe", lead=False)
    lead = await _lead(db_session)
    gamer = await create_test_user(db_session, role=UserRole.GAMER)
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    one = {"setups": [{"name": "PC", "kind": "pc", "pricePerHour": 100, "seats": 1}]}
    assert (await async_client.put(f"/api/v1/admin/lead-desk/cafes/{live.id}/setups", json=one, headers=auth_headers(admin))).status_code == 404
    assert (await async_client.put(f"/api/v1/admin/lead-desk/cafes/{lead.id}/setups", json=one, headers=auth_headers(gamer))).status_code == 403


async def test_player_gets_a_ready_reply_with_cafes_they_can_book(db_session, async_client):
    from datetime import time
    from urllib.parse import unquote

    from app.models.hardware_tier import HardwareTier, PlatformType

    async def live(name, area, tier, platform=PlatformType.PLAYSTATION, **kw):
        c = await _lead(db_session, name, lead=False, city="Hyderabad", address_line2=area, slug=name.lower().replace(" ", "-"), **kw)
        db_session.add(HardwareTier(cafe_id=c.id, name=tier, platform=platform, price_per_hour=150, total_seats=2, app_bookable_seats=2,
                                    active_seats_count=2, tier_type="gaming", specs={}, is_active=True))
        await db_session.commit()

    await live("Far PS5", "Gachibowli", "PS5 Slim")
    await live("Near PS5", "Bowenpally", "PlayStation 5 Pro")
    await live("Middle PS5", "Begumpet", "PlayStation 5")
    await live("Old Console", "AS Rao Nagar", "PlayStation 4 Pro")
    await live("Only PC", "AS Rao Nagar", "RTX PC", PlatformType.PC)
    await live("Paused PS5", "AS Rao Nagar", "PS5", bookings_paused=True)
    await live("Shut PS5", "AS Rao Nagar", "PS5", opening_time=time(8), closing_time=time(17))
    lead = await _lead(db_session, "Checkpoint", city="Hyderabad", latitude=17.4756, longitude=78.5524)
    gamer, admin = await create_test_user(db_session, role=UserRole.GAMER), await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    rid = (await async_client.post("/api/v1/lead-requests", json=_body(lead, platformPref="ps5"), headers=auth_headers(gamer))).json()["data"]["request"]["id"]

    async def line():
        items = (await async_client.get("/api/v1/admin/lead-desk", headers=auth_headers(admin))).json()["data"]["items"]
        return next(iter(next(r for r in items if r["id"] == str(lead.id))["waiting"]), None)

    w = await line()
    text = unquote(w["replyUrl"])
    assert text.startswith("https://wa.me/919876500001?text=Hi ") and "a PS5 at Checkpoint" in text and "6 PM" in text
    assert "hasn't joined KHEL-O yet" in text and "Which area are you in?" in text
    assert 0 < text.index("Near PS5, Bowenpally") < text.index("Middle PS5")
    assert not any(n in text for n in ("Far PS5", "Old Console", "Only PC", "Paused PS5", "Shut PS5"))
    assert w["toldAt"] is None

    # Opening WhatsApp doesn't answer it: only "I sent it" does. Neither counts as a contact with the café.
    assert (await async_client.post(f"/api/v1/admin/lead-desk/requests/{rid}/told", headers=auth_headers(gamer))).status_code == 403
    assert (await async_client.post(f"/api/v1/admin/lead-desk/requests/{rid}/told", headers=auth_headers(admin))).status_code == 200
    assert (await line())["toldAt"]
    r = await async_client.post(f"/api/v1/admin/lead-desk/requests/{rid}/decide", json={"outcome": "not_joined"}, headers=auth_headers(admin))
    assert r.status_code == 200, r.text
    assert await line() is None
    mine = (await async_client.get(f"/api/v1/lead-requests/{rid}", headers=auth_headers(gamer))).json()["data"]["request"]
    assert mine["status"] == "not_joined" and [a["name"] for a in mine["alternatives"]] == ["Near PS5", "Middle PS5"]
    await db_session.refresh(lead)
    assert lead.lead_last_contacted_at is None


async def test_reply_without_a_cafe_to_offer_still_asks_the_area(db_session, async_client):
    from urllib.parse import unquote
    lead = await _lead(db_session, city="Nowhere Town")   # a city with no bookable café
    gamer, admin = await create_test_user(db_session, role=UserRole.GAMER), await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    await async_client.post("/api/v1/lead-requests", json=_body(lead, platformPref="any"), headers=auth_headers(gamer))
    items = (await async_client.get("/api/v1/admin/lead-desk", headers=auth_headers(admin))).json()["data"]["items"]
    text = unquote(next(r for r in items if r["id"] == str(lead.id))["waiting"][0]["replyUrl"])
    assert "a slot at ABC Gaming Cafe" in text and "here instead" not in text and "Which area are you in?" in text
