"""Café details form: intern makes a private link, owner fills it without login, submit fills the DRAFT only."""
from sqlalchemy import select

from app.models.acquisition import AcquisitionRecord, AcquisitionTask
from app.models.hardware_tier import HardwareTier
from app.services.storage_service import build_public_url
from tests.test_acquisition_api import A, H, _fresh, _save, _setup, _ws

F = "/api/v1/owner-form"


async def _owner(db_session):
    from app.models.user import UserRole
    from tests.test_acquisition_api import create_test_user
    u = await create_test_user(db_session, role=UserRole.GAMER)
    await db_session.commit()
    return u


async def _submit(db_session, async_client, token, answers, owner=None, **extra):
    """Submit as a signed-in owner (the form needs a sign-in to send). Name and WhatsApp are filled in unless the test sets them."""
    owner = owner or await _owner(db_session)
    a = {"ownerName": "Ravi", "whatsapp": "9876543210", **answers}
    return await async_client.post(f"{F}/{token}/submit", json={"answers": a, "consent": True, **extra}, headers=H(owner))


async def _link(async_client, cafe, intern):
    r = await async_client.post(f"{A}/cafes/{cafe.id}/owner-form", headers=H(intern))
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    token = d["url"].rsplit("/", 1)[1]
    assert "/details/" in d["url"] and token in d["message"]
    return token


async def test_link_is_stable_and_private(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    t1 = await _link(async_client, cafe, intern)
    t2 = await _link(async_client, cafe, intern)
    assert t1 == t2                                   # re-sharing never breaks the first link
    r = await async_client.post(f"{A}/cafes/{cafe.id}/owner-form", headers=H(other))
    assert r.status_code == 404                       # another intern can't make one for this café
    bad = t1[:-1] + ("0" if t1[-1] != "0" else "1")
    assert (await async_client.get(f"{F}/{bad}")).status_code == 404
    assert (await async_client.get(f"{F}/nonsense")).status_code == 404


async def test_open_prefills_what_we_know_and_saves_progress(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    ws = await _ws(async_client, cafe, intern)
    pc = {"key": "pc1", "kind": "pc", "name": "PCs", "quantity": 6, "specs": {"gpu": "RTX 3060"}, "price": {"amount": 70, "unit": "per_setup_hour", "confirmed": False}}
    assert (await _save(async_client, cafe, intern, ws["record"]["draftVersion"], {"setups": [pc]})).status_code == 200
    token = await _link(async_client, cafe, intern)
    r = await async_client.get(f"{F}/{token}")
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["cafe"]["name"] == cafe.name
    item = d["answers"]["items"][0]
    assert item["kind"] == "pc" and item["qty"] == 6 and item["price"] == 70 and item["gpu"] == "RTX 3060"
    # Partial save: no PCs, just a PS5 count. Nothing is mandatory.
    r = await async_client.put(f"{F}/{token}", json={"answers": {"items": [{"kind": "ps5", "qty": 3}], "whatsapp": "98765 43210"}})
    assert r.status_code == 200, r.text
    miss = r.json()["data"]["missing"]
    assert "PlayStation 5 price" in miss and "Photos" in miss and "Opening hours" in miss
    again = (await async_client.get(f"{F}/{token}")).json()["data"]["answers"]
    assert [(i["kind"], i["qty"], i["price"], i["playerMode"]) for i in again["items"]] == [("ps5", 3, None, "same")]
    assert again["whatsapp"] == "+919876543210"


async def test_submit_fills_draft_not_live_and_tells_intern(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    ws = await _ws(async_client, cafe, intern)
    pc = {"key": "pc1", "kind": "pc", "name": "PCs", "quantity": 6, "specs": {"gpu": "RTX 3060"}, "price": {"amount": 70, "unit": "per_setup_hour", "confirmed": False}}
    await _save(async_client, cafe, intern, ws["record"]["draftVersion"], {"setups": [pc]})
    token = await _link(async_client, cafe, intern)
    photo = build_public_url(f"cafes/{cafe.id}/pending/abc.jpg")
    outside = "https://evil.example.com/x.jpg"
    answers = {
        "items": [{"kind": "pc", "qty": 8, "price": 80, "gpu": "RTX 4060", "hz": 165},
                  {"kind": "ps5", "qty": 2, "price": 120, "perPerson": True, "controllers": 4},
                  {"kind": "snooker", "qty": 1, "price": 200}],
        "games": ["Valorant", "EA FC 25"], "openingTime": "11:00", "closingTime": "23:00", "weeklyOff": "none",
        "whatsapp": "9876543210", "instagram": "@Level7.Gaming", "ownerName": "Ravi",
        "photos": [{"url": photo, "category": "pc"}, {"url": outside, "category": "pc"}],
    }
    r = await async_client.post(f"{F}/{token}/submit", json={"answers": answers, "consent": False})
    assert r.status_code == 422                      # must tick "details are correct"
    r = await _submit(db_session, async_client, token, answers)
    assert r.status_code == 200, r.text
    assert r.json()["data"]["skipped"] == ["PlayStation 5: which model", "Snooker: most players on one table", "Google Maps link", "Area", "About your café", "Price menu photo", "PS5 photos"]   # the SEO questions it didn't answer

    ws = await _ws(async_client, cafe, intern)
    eff = ws["effective"]
    pcs = [s for s in eff["setups"] if s["kind"] == "pc"]
    assert len(pcs) == 1 and pcs[0]["key"] == "pc1"   # the intern's row is updated, not duplicated
    assert pcs[0]["quantity"] == 8 and pcs[0]["price"]["amount"] == 80 and pcs[0]["specs"]["gpu"] == "RTX 4060" and pcs[0]["refreshRateHz"] == 165
    assert "Valorant" in pcs[0]["games"] and "EA FC 25" not in pcs[0]["games"]
    ps5 = [s for s in eff["setups"] if s["kind"] == "ps5"][0]
    assert ps5["quantity"] == 2 and ps5["price"]["unit"] == "per_person_hour" and ps5["controllers"] == 4 and "EA FC 25" in ps5["games"]
    assert [x["taxonomyKey"] for x in eff["activities"]] == ["snooker"]
    assert [p["url"] for p in eff["photos"]] == [photo]          # outside links are dropped
    assert eff["photos"][0]["source"] == "owner_provided"
    assert eff["profile"]["openingTime"] == "11:00" and eff["profile"]["instagram"] == "level7.gaming"
    assert set(eff["ownerConfirmed"]["what"]) == {"inventory", "pricing", "hours", "photos"} and eff["ownerConfirmed"]["by"] == "Ravi"

    # The live café is untouched until the founder publishes.
    live = await _fresh(db_session, cafe.id)
    assert live.opening_time is None
    tiers = (await db_session.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe.id))).scalars().all()
    assert tiers == []
    assert live.lead_owner_name == "Ravi"
    # The intern has a task to check it.
    tasks = (await db_session.execute(select(AcquisitionTask).where(AcquisitionTask.cafe_id == cafe.id, AcquisitionTask.status == "open"))).scalars().all()
    assert any("details form" in (t.note or "") and t.assigned_to == intern.id for t in tasks)
    rec = (await db_session.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe.id).execution_options(populate_existing=True))).scalar_one()
    assert rec.research["ownerForm"]["submitCount"] == 1


async def test_owner_zero_removes_kind_and_blank_keeps_intern_data(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    ws = await _ws(async_client, cafe, intern)
    pc = {"key": "pc1", "kind": "pc", "name": "PCs", "quantity": 6, "specs": {}, "price": {"amount": 70, "unit": "per_setup_hour", "confirmed": False}}
    ps = {"key": "ps1", "kind": "ps5", "name": "PS5", "quantity": 2, "specs": {}, "price": {"amount": 100, "unit": "per_person_hour", "confirmed": False}}
    await _save(async_client, cafe, intern, ws["record"]["draftVersion"], {"setups": [pc, ps], "profile": {"openingTime": "10:00", "closingTime": "22:00"}})
    token = await _link(async_client, cafe, intern)
    # Owner says: no PCs; PS5 count only (no price); no hours given.
    r = await _submit(db_session, async_client, token, {"items": [{"kind": "pc", "qty": 0}, {"kind": "ps5", "qty": 3}]})
    assert r.status_code == 200, r.text
    eff = (await _ws(async_client, cafe, intern))["effective"]
    assert [s["kind"] for s in eff["setups"]] == ["ps5"]
    assert eff["setups"][0]["quantity"] == 3 and eff["setups"][0]["price"]["amount"] == 100   # blank price keeps the intern's
    assert eff["profile"]["openingTime"] == "10:00"


async def test_bad_number_never_blocks_saving_only_submit(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    r = await async_client.put(f"{F}/{token}", json={"answers": {"items": [{"kind": "ps5", "qty": 1}], "whatsapp": "98765"}})
    assert r.status_code == 200, r.text                     # half-typed number: still saved
    assert (await async_client.get(f"{F}/{token}")).json()["data"]["answers"]["whatsapp"] == "98765"
    r = await _submit(db_session, async_client, token, {"items": [{"kind": "ps5", "qty": 1}], "whatsapp": "98765"})
    assert r.status_code == 422 and "WhatsApp number" in r.json()["error"]["message"]


async def test_two_kinds_and_special_prices_reach_the_draft(db_session, async_client):
    """Real café patterns: sofa vs bean-bag PS5 prices, +₹ for a 2nd player, happy hours, weekend, packages, 15/30 min."""
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    answers = {
        "items": [
            {"id": "a", "kind": "ps5", "name": "Sofa recliner", "qty": 2, "price": 300, "playerMode": "same", "controllers": 2,
             "weekendPrice": 350, "happyPrice": 250, "packages": [{"hours": 3, "price": 800}, {"hours": 11, "price": 1699}]},
            {"id": "b", "kind": "ps5", "name": "Bean bags", "qty": 2, "price": 200, "playerMode": "extra", "extraPlayer": 70},
            {"id": "c", "kind": "racing", "qty": 1, "price": 1000, "price15": 350, "price30": 600},
        ],
        "specials": ["happy", "weekend", "packages", "short", "membership"],
        "happy": {"days": "weekdays", "from": "11:00", "to": "16:00"}, "weekendDays": "sat_sun",
        "memberships": "Monthly pass ₹1500 for 20 hrs", "whatsapp": "9876543210",
    }
    r = await _submit(db_session, async_client, token, answers)
    assert r.status_code == 200, r.text
    ws = await _ws(async_client, cafe, intern)
    e = ws["effective"]
    ps5 = [s for s in e["setups"] if s["kind"] == "ps5"]
    assert [(s["name"], s["quantity"], s["price"]["amount"], s["price"]["unit"]) for s in ps5] == [
        ("Sofa recliner", 2, 300, "per_setup_hour"), ("Bean bags", 2, 200, "per_setup_hour")]
    assert ps5[0]["packages"] == [{"minutes": 180, "amount": 800}, {"minutes": 660, "amount": 1699}]
    assert "2nd player +₹70/hr" in ps5[1]["notes"] and ps5[1]["playersPerSetup"] == 2
    racing = e["activities"][0]
    assert "15 min ₹350" in racing["notes"] and "30 min ₹600" in racing["notes"]
    pe = e["pricingExtras"]
    assert pe["offPeak"].startswith("Happy hours Mon–Fri 11 AM–4 PM") and "₹250/hr" in pe["offPeak"]
    assert pe["weekend"].startswith("Sat–Sun") and "₹350/hr" in pe["weekend"]
    assert "3 hr ₹800" in pe["dayPass"] and pe["memberships"].startswith("Monthly pass")
    assert "2nd player +₹70/hr" in pe["groupOffers"]
    assert ws["record"]["research"]["ownerForm"]["skipped"] == ["PlayStation 5 (Sofa recliner): which model", "PlayStation 5 (Bean bags): which model", "Racing simulators: separate, or running on your own consoles?", "Opening hours", "Google Maps link", "Area", "About your café", "Price menu photo", "Photos"]


async def test_special_ticked_but_not_filled_is_flagged(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    r = await async_client.put(f"{F}/{token}", json={"answers": {"items": [{"kind": "pc", "qty": 5, "price": 100}], "specials": ["happy", "packages"]}})
    miss = r.json()["data"]["missing"]
    assert "Happy hours: days and time" in miss and "Happy hours prices" in miss and "Package prices" in miss


async def test_edge_cases_old_answers_bad_numbers_unticked_specials(db_session, async_client):
    """Answers saved by the first version (no ids, perPerson flag), silly numbers, a special unticked after filling it."""
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    old = {"items": [{"kind": "ps5", "qty": 2, "price": 150, "perPerson": True}, {"kind": "pc", "qty": 4, "price": 9999999}],
           "games": [], "whatsapp": "9876543210"}
    assert (await async_client.put(f"{F}/{token}", json={"answers": old})).status_code == 200
    got = (await async_client.get(f"{F}/{token}")).json()["data"]["answers"]
    ps5 = next(i for i in got["items"] if i["kind"] == "ps5")
    assert ps5["id"] and ps5["playerMode"] == "per_person"
    assert next(i for i in got["items"] if i["kind"] == "pc")["price"] is None        # ₹99,99,999 is not a price
    # Happy-hour price typed, then "Happy hours" unticked: nothing about it may reach the draft.
    a = {"items": [{"id": "x", "kind": "ps5", "qty": 2, "price": 150, "happyPrice": 90,
                    "packages": [{"hours": 0, "price": 100}, {"hours": 30, "price": 100}, {"hours": 1, "price": 50}]}],
         "specials": ["packages"], "whatsapp": "9876543210"}
    r = await _submit(db_session, async_client, token, a)
    assert r.status_code == 200, r.text
    e = (await _ws(async_client, cafe, intern))["effective"]
    s = next(x for x in e["setups"] if x["kind"] == "ps5")
    assert s["packages"] == [] and not (s.get("notes") or "") and not (e["pricingExtras"] or {}).get("offPeak")
    assert "Package prices" in r.json()["data"]["skipped"]                            # ticked, but no valid package


async def test_resubmit_removes_a_type_and_primary_zero_keeps_the_other(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    two = {"items": [{"id": "a", "kind": "ps5", "name": "Sofa", "qty": 2, "price": 300}, {"id": "b", "kind": "ps5", "name": "Bean bags", "qty": 3, "price": 200}],
           "whatsapp": "9876543210"}
    assert (await _submit(db_session, async_client, token, two)).status_code == 200
    # Change something: the first type set to 0, only bean bags remain.
    one = {"items": [{"id": "a", "kind": "ps5", "name": "Sofa", "qty": 0, "price": 300}, {"id": "b", "kind": "ps5", "name": "Bean bags", "qty": 3, "price": 200}],
           "whatsapp": "9876543210"}
    assert (await _submit(db_session, async_client, token, one)).status_code == 200
    e = (await _ws(async_client, cafe, intern))["effective"]
    assert [(s["name"], s["quantity"], s["price"]["amount"]) for s in e["setups"] if s["kind"] == "ps5"] == [("Bean bags", 3, 200)]


async def test_location_about_and_pool_types_reach_the_draft(db_session, async_client):
    """SEO answers (Maps link, area, PIN, address, About, amenities) go to the profile; pool types become real pool kinds."""
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    ws = await _ws(async_client, cafe, intern)
    token = await _link(async_client, cafe, intern)
    ans = {"items": [{"id": "a", "kind": "pool", "name": "American pool", "qty": 2, "price": 200},
                     {"id": "b", "kind": "pool", "name": "French (carom)", "qty": 1, "price": 250},
                     {"id": "c", "kind": "ps5", "name": "Bean bag", "qty": 3, "price": 200}],
           "mapsUrl": "maps.app.goo.gl/abc123", "area": "Kukatpally", "pincode": "500072", "address": "2nd floor, Sri Plaza",
           "description": "6 PCs and PS5s on bean bags.", "amenities": ["Parking", "Air Conditioning", "Hot tub"]}
    # A half-typed link or PIN never blocks saving...
    r = await async_client.put(f"{F}/{token}", json={"answers": {**ans, "mapsUrl": "my cafe", "pincode": "5000"}})
    assert r.status_code == 200, r.text
    # ...but Submit names the problem.
    r = await _submit(db_session, async_client, token, {**ans, "mapsUrl": "https://example.com/x"})
    assert r.status_code in (400, 422) and "Google Maps" in r.text
    r = await _submit(db_session, async_client, token, {**ans, "pincode": "5000"})
    assert r.status_code in (400, 422) and "PIN" in r.text
    r = await _submit(db_session, async_client, token, ans)
    assert r.status_code == 200, r.text
    assert "Google Maps link" not in r.json()["data"]["skipped"]
    eff = (await _ws(async_client, cafe, intern))["effective"]
    p = eff["profile"]
    assert p["googleMapsUrl"] == "https://maps.app.goo.gl/abc123" and p["area"] == "Kukatpally" and p["pincode"] == "500072"
    assert p["addressLine1"] == "2nd floor, Sri Plaza" and p["description"].startswith("6 PCs")
    assert "Parking" in p["amenities"] and "Hot tub" not in p["amenities"]
    acts = sorted((x["taxonomyKey"], x["quantity"], x["price"]["amount"]) for x in eff["activities"])
    assert acts == [("carom", 1, 250), ("pool.american", 2, 200)]
    assert [s["name"] for s in eff["setups"] if s["kind"] == "ps5"] == ["Bean bag"]
    # Re-open: pool types come back with their names; resubmit does not duplicate them.
    again = (await async_client.get(f"{F}/{token}")).json()["data"]["answers"]
    assert again["area"] == "Kukatpally"
    r = await _submit(db_session, async_client, token, ans)
    assert r.status_code == 200
    eff = (await _ws(async_client, cafe, intern))["effective"]
    assert len(eff["activities"]) == 2


async def test_answers_saved_before_the_location_questions_still_open(db_session, async_client):
    """Old saved answers (no mapsUrl etc.) open with every list intact: empty photos must not vanish."""
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    rec = (await db_session.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe.id))).scalars().first()
    st = dict(rec.research["ownerForm"])
    st["answers"] = {"items": [], "games": [], "photos": [], "specials": [], "openingTime": None, "whatsapp": None}
    rec.research = {**rec.research, "ownerForm": st}
    await db_session.commit()
    a = (await async_client.get(f"{F}/{token}")).json()["data"]["answers"]
    assert a["photos"] == [] and a["items"] == [] and a["games"] == [] and "mapsUrl" in a and a["amenities"] == []


async def test_bowling_books_the_lane_and_never_the_per_person_price(db_session, async_client):
    """Rs 200 per person per game must not go live as Rs 200 for a whole lane."""
    import pytest
    from app.core.exceptions import BaseAppException as AppException
    from app.services import listing_publisher as lp, owner_form as of
    lane = {"id": "b1", "kind": "bowling", "qty": 6, "price": 1200, "chargeBy": "game", "gamePrice": 200, "maxPlayers": 6, "shoes": "extra", "shoePrice": 50}
    class C: id = "x"
    a = of._clean({"items": [lane]}, C)
    row = of.to_draft_patch(a, {}, {}, None)["activities"][0]
    f = lp.activity_fields(row)
    assert f["price_per_hour"] == 1200 and f["taxonomy_key"] == "bowling" and f["total_seats"] == 6
    assert f["attributes"] == {"players_per_lane": 6, "shoes_included": False, "shoe_price": 50, "price_per_person_game": 200}
    # Only the counter price given: we ask, and nothing publishable is made from it.
    b = of._clean({"items": [{**lane, "price": None}]}, C)
    assert any("one lane for an hour" in m for m in of.missing(b))
    assert not (of.to_draft_patch(b, {}, {}, None)["activities"][0].get("price") or {}).get("amount")
    for unit in ("per_game", "per_person_hour", "per_person_session"):
        with pytest.raises(AppException):
            lp.activity_fields({"key": "k", "taxonomyKey": "bowling", "quantity": 2, "price": {"amount": 200, "unit": unit}})
    # An intern's per-game price opens in the form as the counter price, not the lane price.
    back = of._entry_from("bowling", {"key": "k", "quantity": 4, "price": {"amount": 200, "unit": "per_game"}})
    assert back["price"] is None and back["gamePrice"] == 200


async def test_players_on_a_table_and_single_player_console(db_session, async_client):
    from app.services import listing_publisher as lp, owner_form as of
    class C: id = "x"
    a = of._clean({"items": [{"id": "s", "kind": "snooker", "qty": 2, "price": 200, "maxPlayers": 4},
                             {"id": "p", "kind": "ps5", "qty": 1, "price": 100, "controllers": 1}]}, C)
    d = of.to_draft_patch(a, {}, {}, None)
    assert lp.activity_fields(d["activities"][0])["attributes"] == {"players_max": 4}
    assert lp.gaming_fields(d["setups"][0])["coop_enabled"] is False


def test_founder_notes_open_the_screen_that_has_the_field():
    from app.services.owner_form import step_for
    for msg, step in (("Add the graphics card", "prices"), ("Price per hour looks wrong", "prices"), ("Opening hours missing", "place"),
                      ("Add games", "specials"), ("About is too short", "review"), ("Better photos", "photos"), ("WhatsApp number", "contact")):
        assert step_for({"message": msg, "field": "general"}) == step, msg


async def test_going_live_asks_for_the_google_maps_link_once(db_session, async_client):
    from app.services import owner_form as of
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    assert await of.ask_maps_website(db_session, cafe) is False          # still "Booking soon": nothing to link to yet
    assert (await async_client.get(f"{F}/{token}")).json()["data"]["pageUrl"] is None
    cafe.is_lead_listing, cafe.bookable_stations = False, 4
    await db_session.commit()
    assert await of.ask_maps_website(db_session, cafe) is True
    assert await of.ask_maps_website(db_session, cafe) is False          # once per café
    d = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert "/cafe/" in d["pageUrl"] and d["mapsWebsiteAt"] is None
    q = select(AcquisitionTask).where(AcquisitionTask.cafe_id == cafe.id, AcquisitionTask.note.startswith(of.MAPS_TASK))
    assert [t.status for t in (await db_session.execute(q)).scalars()] == ["open"]
    r = await async_client.post(f"{F}/{token}/device", json={"mapsWebsite": True})
    assert r.status_code == 200, r.text
    db_session.expire_all()
    assert [t.status for t in (await db_session.execute(q)).scalars()] == ["done"]
    assert (await async_client.get(f"{F}/{token}")).json()["data"]["mapsWebsiteAt"]


async def test_price_menu_reaches_the_team_but_never_the_cover_or_the_public_page(db_session, async_client):
    from app.services import acquisition_readiness as rd, listing_publisher as lp
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    menu, room = (build_public_url(f"cafes/{cafe.id}/pending/{n}.jpg") for n in ("menu", "room"))
    r = await _submit(db_session, async_client, token, {"photos": [{"url": menu, "category": "price_menu"}, {"url": room, "category": "interior"}]})
    assert r.status_code == 200, r.text
    assert "Price menu photo" not in r.json()["data"]["skipped"]
    ws = await _ws(async_client, cafe, admin)
    got = {p["url"]: p for p in ws["effective"]["photos"]}
    assert got[menu]["category"] == "price_menu" and not got[menu]["cover"] and got[room]["cover"]
    assert not rd.photo_ok(got[menu]) and rd.photo_ok(got[room])
    text = " ".join(d["text"] for d in lp.build_diff(await _fresh(db_session, cafe.id), [], {"photos": list(got.values())}))
    assert "1 photos will be shown" in text and "price menu kept for the team only" in text


async def test_app_added_and_founder_can_ask_the_owner_directly(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    assert (await _submit(db_session, async_client, token, {})).status_code == 200
    assert (await async_client.get(f"{F}/{token}")).json()["data"]["appAdded"] is False
    assert (await async_client.post(f"{F}/{token}/device", json={"installSaid": True})).status_code == 200
    assert (await async_client.get(f"{F}/{token}")).json()["data"]["appAdded"] is True
    owner = (await _ws(async_client, cafe, admin))["owner"]
    assert owner["installSaidAt"] and not owner["installedAt"] and owner["submittedAt"] and "Photos" in owner["skipped"]
    # Nobody sent it to review yet; the founder can still ask, and the owner lands on the right screen.
    r = await async_client.post(f"/api/v1/admin/acquisition/cafes/{cafe.id}/request-changes", headers=H(admin),
                                json={"notes": [{"field": "general", "message": "Please send a clearer price menu"}]})
    assert r.status_code == 200, r.text
    d = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert d["fixSteps"] == ["photos"] and d["notes"][0]["message"] == "Please send a clearer price menu"


async def test_founder_sees_it_at_once_and_the_intern_is_told_to_call(db_session, async_client):
    from app.models.notification import Notification
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token, owner = await _link(async_client, cafe, intern), await _owner(db_session)
    queue = lambda: async_client.get("/api/v1/admin/acquisition/review", headers=H(admin))
    mine = lambda r: next((i for i in r.json()["data"]["items"] if i["id"] == str(cafe.id)), None)
    assert mine(await queue()) is None
    assert (await _submit(db_session, async_client, token, {}, owner=owner)).status_code == 200
    counts = (await async_client.get("/api/v1/admin/inbox/badges", headers=H(admin))).json()["data"]["counts"]
    assert counts["/admin/joining"] >= 1                                # the red count in the menu
    box = next(g for g in (await async_client.get("/api/v1/admin/inbox", headers=H(admin))).json()["data"]["groups"] if g["key"] == "joining")
    assert any(str(cafe.id) in i["href"] for i in box["items"])
    assert mine(await queue())["from"] == "sent"                                   # the intern pushed nothing
    r = await async_client.post(f"/api/v1/admin/acquisition/cafes/{cafe.id}/request-changes", headers=H(admin),
                                json={"notes": [{"field": "pricing", "message": "PS5 price looks wrong"}]})
    assert r.status_code == 200, r.text
    assert mine(await queue()) is None                                             # it's the owner's turn
    told = (await db_session.execute(select(Notification).where(Notification.user_id == intern.id))).scalars().all()
    assert any(n.title.startswith("Fix needed: call") and "PS5 price looks wrong" in n.message for n in told)
    fix = (await async_client.get(f"{A}/today", headers=H(intern))).json()["data"]["changesRequested"][0]
    assert fix["phone"] and fix["ownerFixed"] is False
    same = await _submit(db_session, async_client, token, {}, owner=owner)
    assert same.status_code == 422 and same.json()["error"]["code"] == "FIXES_LEFT"          # sending it back unchanged is not a fix
    assert mine(await queue()) is None
    note = (await async_client.get(f"{F}/{token}")).json()["data"]["notes"][0]["id"]
    assert (await _submit(db_session, async_client, token, {}, owner=owner, replies={note: "That is our real price"})).status_code == 200
    assert mine(await queue())["from"] == "fixed"
    assert (await async_client.get(f"{A}/today", headers=H(intern))).json()["data"]["changesRequested"][0]["ownerFixed"] is True
    left = (await db_session.execute(select(AcquisitionTask).where(AcquisitionTask.cafe_id == cafe.id, AcquisitionTask.status == "open"))).scalars().all()
    assert not left, [t.note for t in left]                                        # nothing left for the intern after the fix


async def test_owner_from_an_interns_link_goes_to_that_intern(db_session, async_client):
    admin, intern, other, _ = await _setup(db_session, async_client)
    owner = await _owner(db_session)
    r = await async_client.post("/api/v1/owner-apply", headers=H(owner), json={"cafeName": "Link Test Arena", "city": "Hyderabad", "by": str(intern.id)})
    assert r.status_code == 200, r.text
    rec = (await db_session.execute(select(AcquisitionRecord).where(AcquisitionRecord.claimant_user_id == owner.id))).scalar_one()
    assert rec.assigned_to == intern.id
    fake = await _owner(db_session)                                                 # a link with someone who isn't an intern gives nobody the café
    r = await async_client.post("/api/v1/owner-apply", headers=H(fake), json={"cafeName": "Other Test Arena", "city": "Hyderabad", "by": str(owner.id)})
    rec = (await db_session.execute(select(AcquisitionRecord).where(AcquisitionRecord.claimant_user_id == fake.id))).scalar_one()
    assert rec.assigned_to is None


async def test_exact_model_custom_thing_and_short_prices_reach_the_draft(db_session, async_client):
    """The owner picks the exact console, adds something we don't list, and gives 15/30-minute prices without ticking anything."""
    from app.services.listing_publisher import activity_fields, gaming_fields
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    items = [{"id": "a", "kind": "ps5", "qty": 2, "price": 150, "model": "ps5_slim_digital", "price15": 50, "price30": 80, "controllers": 2},
             {"id": "b", "kind": "xbox", "qty": 1, "price": 120, "name": "Series S"},
             {"id": "c", "kind": "ps4", "qty": 1, "price": 80, "model": "ps4_slim"},
             {"id": "d", "kind": "custom", "qty": 3, "price": 60, "name": "Dart board"},
             {"id": "e", "kind": "custom", "qty": 1, "price": 90}]
    r = await _submit(db_session, async_client, token, {"items": items, "games": ["GTA 6", "Tekken 8"], "specials": []})
    assert r.status_code == 200, r.text
    draft = (await _ws(async_client, cafe, intern))["effective"]
    by = {s["kind"]: s for s in draft["setups"]}
    slim = by["ps5_slim"]
    assert slim["name"] == "PS5 Slim Digital" and slim["shortPrices"] == {"15": 50, "30": 80} and "GTA 6" in slim["games"]
    assert "GTA 6" not in by["ps4"]["games"] and by["xbox_series_s"]["price"]["amount"] == 120
    f = gaming_fields(slim)
    assert (f["model"], f["price_15m"], f["price_30m"], f["min_booking_minutes"]) == ("PS5 Slim", 50, 80, 15)
    assert gaming_fields(by["ps4"])["model"] == "PS4 Slim"
    dart = [x for x in draft["activities"] if x.get("customName") == "Dart board"]
    assert len(dart) == 1 and dart[0]["quantity"] == 3 and activity_fields(dart[0])["price_per_hour"] == 60
    assert not [x for x in draft["activities"] if x.get("customName") == "Something else"]      # no name, not kept
