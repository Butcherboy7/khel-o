"""Intern acquisition workspace, end to end through the API: assignment, drafts, calls, review, publish."""
import uuid
from datetime import datetime, timedelta

from app.core.time import IST

from sqlalchemy import select

from app.models.acquisition import AcquisitionRecord
from app.models.cafe import Cafe, VerificationStatus
from app.models.hardware_tier import HardwareTier
from app.models.user import UserRole
from app.services.storage_service import build_public_url
from tests.conftest import auth_headers, create_test_user

A = "/api/v1/acquisition"
ADM = "/api/v1/admin/acquisition"


async def _fresh(db, cafe_id):
    return (await db.execute(select(Cafe).where(Cafe.id == cafe_id).execution_options(populate_existing=True))).scalar_one()


async def _lead(db, name="Level 7 Gaming", **kw) -> Cafe:
    owner = await create_test_user(db, role=UserRole.CAFE_OWNER)
    await db.flush()
    f = dict(id=uuid.uuid4(), owner_id=owner.id, name=name, address_line1="Kompally", address_line2="Kompally", city="Hyderabad", state="Telangana",
             pincode="500014", phone_number="+919876543210", google_maps_url="https://maps.app.goo.gl/abc", verification_status=VerificationStatus.VERIFIED, is_active=True,
             is_lead_listing=True, amenities=[], photos=[], supported_games={}, menu_photos=[], house_rules=[], social_links={})
    f.update(kw)
    c = Cafe(**f)
    db.add(c)
    await db.commit()
    return c


async def _setup(db, async_client, n=1):
    admin = await create_test_user(db, role=UserRole.ADMIN)
    intern = await create_test_user(db, role=UserRole.INTERN)
    other = await create_test_user(db, role=UserRole.INTERN)
    cafes = [await _lead(db, f"Cafe {uuid.uuid4().hex[:5]}") for _ in range(n)]
    await db.commit()
    r = await async_client.post(f"{ADM}/assign", json={"cafeIds": [str(c.id) for c in cafes], "internId": str(intern.id)}, headers=auth_headers(admin, True))
    assert r.status_code == 200, r.text
    return admin, intern, other, cafes


def H(u, admin=False):
    return auth_headers(u, admin)


async def _ws(async_client, cafe, who):
    r = await async_client.get(f"{A}/cafes/{cafe.id}", headers=H(who))
    assert r.status_code == 200, r.text
    return r.json()["data"]


def _pc(price=80):
    return {"key": "pc1", "kind": "pc", "name": "RTX 3060 PCs", "quantity": 10, "specs": {"gpu": "RTX 3060", "ram": "16 GB"},
            "price": {"amount": price, "unit": "per_setup_hour", "confirmed": True}, "packages": [{"minutes": 180, "amount": 200}]}


async def _save(async_client, cafe, who, ver, patch):
    return await async_client.patch(f"{A}/cafes/{cafe.id}/draft", json={"draftVersion": ver, "patch": patch}, headers=H(who))


async def test_intern_only_sees_assigned_cafes(db_session, async_client):
    admin, intern, other, (c1, c2) = await _setup(db_session, async_client, 2)
    # unassign c2
    await async_client.post(f"{ADM}/assign", json={"cafeIds": [str(c2.id)], "internId": None}, headers=H(admin, True))
    mine = (await async_client.get(f"{A}/cafes", headers=H(intern))).json()["data"]
    assert [i["id"] for i in mine["items"]] == [str(c1.id)]
    assert (await async_client.get(f"{A}/cafes/{c2.id}", headers=H(intern))).status_code == 404
    assert (await async_client.get(f"{A}/cafes/{c1.id}", headers=H(other))).status_code == 404
    assert (await async_client.get(f"{A}/cafes/{c1.id}", headers=H(intern))).status_code == 200


async def test_intern_cannot_use_admin_endpoints(db_session, async_client):
    admin, intern, _o, (c,) = await _setup(db_session, async_client)
    for method, url, body in [("get", f"{ADM}/overview", None), ("post", f"{ADM}/cafes/{c.id}/publish", {"draftVersion": 0}),
                              ("post", f"{ADM}/assign", {"cafeIds": [str(c.id)]}), ("get", f"{ADM}/interns", None),
                              ("post", f"{ADM}/cafes/{c.id}/reject", {"reason": "no"})]:
        r = await getattr(async_client, method)(url, headers=H(intern), **({"json": body} if body is not None else {}))
        assert r.status_code == 403, (url, r.text)
    gamer = await create_test_user(db_session, role=UserRole.GAMER)
    await db_session.commit()
    assert (await async_client.get(f"{A}/today", headers=H(gamer))).status_code == 403


async def test_call_logging_moves_the_stage_and_makes_follow_ups(db_session, async_client):
    admin, intern, _o, (c,) = await _setup(db_session, async_client)
    r = await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "no_answer"}, headers=H(intern))
    assert r.status_code == 201 and r.json()["data"]["stage"] == "no_answer"
    r = await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "call_back"}, headers=H(intern))
    assert r.status_code == 422                                           # needs a time
    soon = (datetime.now(IST) + timedelta(days=3)).date()
    r = await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "call_back", "callbackAt": f"{soon.isoformat()}T18:00:00+05:30", "note": "after 6"}, headers=H(intern))
    d = r.json()["data"]
    assert d["stage"] == "call_back" and any(t["kind"] == "callback" for t in d["tasks"])
    ws = await _ws(async_client, c, intern)
    assert ws["internal"]["nextFollowUp"] == soon.isoformat()
    r = await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "spoke_owner", "interest": "interested", "ownerName": "Ravi"}, headers=H(intern))
    d = r.json()["data"]
    assert d["stage"] == "info_pending" and d["interest"] == "interested"
    assert not any(t["kind"] == "callback" for t in d["tasks"])            # the call-back is done now
    assert any(t["kind"] == "awaiting_photos" for t in d["tasks"])
    await db_session.refresh(c)
    assert c.lead_status == "interested" and c.lead_owner_name == "Ravi" and c.lead_last_contacted_at is not None


async def test_undo_only_by_author_within_a_minute(db_session, async_client):
    _a, intern, other, (c,) = await _setup(db_session, async_client)
    await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "no_answer"}, headers=H(intern))
    log = (await _ws(async_client, c, intern))["history"][0]
    assert (await async_client.delete(f"{A}/calls/{log['id']}", headers=H(other))).status_code == 404
    assert (await async_client.delete(f"{A}/calls/{log['id']}", headers=H(intern))).status_code == 200
    assert (await _ws(async_client, c, intern))["record"]["stage"] == "not_contacted"


async def test_wrong_number_and_secret_notes(db_session, async_client):
    _a, intern, _o, (c,) = await _setup(db_session, async_client)
    r = await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "wrong_number"}, headers=H(intern))
    assert r.status_code == 201
    assert (await _ws(async_client, c, intern))["record"]["research"]["phoneVerified"] is False
    r = await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "note", "note": "card 4111 1111 1111 1111"}, headers=H(intern))
    assert r.status_code == 422 and "NO_PAYMENT_DETAILS" in r.text


async def test_draft_autosave_conflict_and_validation(db_session, async_client):
    _a, intern, _o, (c,) = await _setup(db_session, async_client)
    r = await _save(async_client, c, intern, 0, {"setups": [_pc()]})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["draftVersion"] == 1
    stale = await _save(async_client, c, intern, 0, {"setups": [_pc(90)]})
    assert stale.status_code == 409 and stale.json()["error"]["details"][0]["draftVersion"] == 1
    bad = await _save(async_client, c, intern, 1, {"setups": [{**_pc(), "quantity": 0}]})
    assert bad.status_code == 422
    r = await _save(async_client, c, intern, 1, {"profile": {"phone": "9876500001", "instagram": "https://instagram.com/abc.gaming/"}})
    assert r.json()["data"]["draft"]["profile"]["instagram"] == "abc.gaming"
    assert (await _save(async_client, c, intern, 2, {"nope": 1})).status_code == 422
    foreign = await _save(async_client, c, intern, 2, {"photos": [{"url": "https://evil.example/x.jpg", "category": "exterior", "source": "owner_provided"}]})
    assert foreign.status_code == 422
    live = await db_session.get(Cafe, c.id)
    await db_session.refresh(live)
    assert live.phone_number == "+919876543210"                            # the live café is untouched until publish


async def _ready_cafe(db, async_client, intern, c, with_photos=True):
    url = lambda n: build_public_url(f"cafes/{c.id}/pending/{n}.jpg")
    patch = {"profile": {"openingTime": "10:00", "closingTime": "23:00", "phone": "9876500001"},
             "setups": [_pc(), {"key": "ps", "kind": "ps5", "quantity": 4, "playersPerSetup": 2, "games": ["GTA 6", "FC 26"],
                                "price": {"amount": 100, "unit": "per_person_hour", "confirmed": True}}],
             "activities": [{"key": "pool", "taxonomyKey": "pool", "quantity": 1, "attributes": {"players_max": 4},
                             "price": {"amount": 150, "unit": "per_hour", "confirmed": True}}],
             "ownerConfirmed": {"what": ["inventory", "pricing"]}}
    if with_photos:
        patch["photos"] = [{"url": url("a"), "category": "exterior", "source": "owner_provided", "cover": True, "order": 0},
                           {"url": url("b"), "category": "pc", "source": "owner_provided", "order": 1, "setupKey": "pc1"},
                           {"url": url("c"), "category": "playstation", "source": "permission_pending", "order": 2}]
    ver = (await _ws(async_client, c, intern))["record"]["draftVersion"]
    r = await _save(async_client, c, intern, ver, patch)
    assert r.status_code == 200, r.text
    await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "interested", "ownerName": "Ravi"}, headers=H(intern))


async def test_submit_review_publish_flow(db_session, async_client):
    admin, intern, _o, (c,) = await _setup(db_session, async_client)
    assert (await async_client.post(f"{A}/cafes/{c.id}/submit", headers=H(intern))).status_code == 422     # nothing yet
    await _ready_cafe(db_session, async_client, intern, c)
    ws = await _ws(async_client, c, intern)
    assert ws["readiness"]["basicReady"] and ws["permissions"]["canSubmit"]
    r = await async_client.post(f"{A}/cafes/{c.id}/submit", headers=H(intern))
    assert r.status_code == 200 and r.json()["data"]["stage"] == "ready_for_review"
    # read-only while waiting
    assert (await _save(async_client, c, intern, ws["record"]["draftVersion"], {"profile": {"phone": "9000000000"}})).status_code == 403
    # intern can still log calls
    assert (await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "note", "note": "thinking"}, headers=H(intern))).status_code == 201
    q = (await async_client.get(f"{ADM}/review", headers=H(admin, True))).json()["data"]["items"]
    assert [i["from"] for i in q if i["id"] == str(c.id)] == ["intern"]          # the queue also holds cafés other tests' owners sent
    diff = (await async_client.get(f"{ADM}/cafes/{c.id}/diff", headers=H(admin, True))).json()["data"]
    texts = " | ".join(d["text"] for d in diff["diff"])
    assert "10 × RTX 3060 PCs" in texts and "3 hr for ₹200" in texts and "held back" in texts

    # request changes -> intern fixes -> resubmits
    r = await async_client.post(f"{ADM}/cafes/{c.id}/request-changes", json={"notes": [{"field": "inventory", "message": "Add the PS5 games"}]}, headers=H(admin, True))
    assert r.status_code == 200 and r.json()["data"]["reviewState"] == "changes_requested"
    ws = await _ws(async_client, c, intern)
    assert ws["record"]["stage"] == "changes_requested" and ws["record"]["reviewNotes"][0]["message"] == "Add the PS5 games"
    assert (await async_client.post(f"{A}/cafes/{c.id}/submit", headers=H(intern))).status_code == 200

    # publish with a stale version is refused, the right one works
    stale = await async_client.post(f"{ADM}/cafes/{c.id}/publish", json={"draftVersion": 0}, headers=H(admin, True))
    assert stale.status_code == 409
    ver = (await _ws(async_client, c, admin))["record"]["draftVersion"]
    pub = await async_client.post(f"{ADM}/cafes/{c.id}/publish", json={"draftVersion": ver}, headers=H(admin, True))
    assert pub.status_code == 200, pub.text
    assert pub.json()["data"]["reviewState"] == "published"

    cafe = await _fresh(db_session, c.id)
    assert cafe.phone_number == "+919876500001" and cafe.opening_time.hour == 10 and cafe.lead_rigs_confirmed_at is not None
    assert [p["category"] for p in cafe.photos] == ["exterior", "equipment"]           # cover first; the pending one is held back
    assert cafe.supported_games["playstation"] == ["GTA 6", "FC 26"] and cafe.lead_games.get("gta6") == "yes"
    tiers = (await db_session.execute(select(HardwareTier).where(HardwareTier.cafe_id == c.id, HardwareTier.is_active == True).execution_options(populate_existing=True))).scalars().all()  # noqa: E712
    by = {t.name: t for t in tiers}
    pcs = by["RTX 3060 PCs"]
    assert pcs.total_seats == 10 and float(pcs.price_per_hour) == 80 and pcs.length_prices == {"180": 200.0} and pcs.specs["gpu"] == "RTX 3060" and len(pcs.photos) == 1
    ps = by["PlayStation 5"]
    assert ps.coop_enabled and ps.coop_max_players == 2 and float(ps.coop_extra_player_price) == 100 and ps.total_seats == 4
    pool = next(t for t in tiers if t.tier_type == "activity")
    assert pool.taxonomy_key == "pool" and pool.total_seats == 1 and float(pool.price_per_hour) == 150
    assert (await db_session.execute(select(AcquisitionRecord.stage).where(AcquisitionRecord.cafe_id == c.id))).scalar() == "published"

    # a second publish after editing switches a removed setup off but never deletes it
    ws = await _ws(async_client, c, intern)
    r = await _save(async_client, c, intern, ws["record"]["draftVersion"], {"setups": [ws["effective"]["setups"][0]]})
    assert r.status_code == 200 and r.json()["data"]["reviewState"] == "none"
    await async_client.post(f"{A}/cafes/{c.id}/submit", headers=H(intern))
    ver = (await _ws(async_client, c, admin))["record"]["draftVersion"]
    assert (await async_client.post(f"{ADM}/cafes/{c.id}/publish", json={"draftVersion": ver}, headers=H(admin, True))).status_code == 200
    allt = (await db_session.execute(select(HardwareTier).where(HardwareTier.cafe_id == c.id).execution_options(populate_existing=True))).scalars().all()
    assert len(allt) == 3 and len([t for t in allt if t.is_active and t.tier_type == "gaming"]) == 1


async def test_failed_publish_changes_nothing(db_session, async_client):
    admin, intern, _o, (c,) = await _setup(db_session, async_client)
    await _ready_cafe(db_session, async_client, intern, c, with_photos=False)
    rec = (await db_session.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == c.id))).scalars().first()
    rec.draft = {**rec.draft, "activities": [{**rec.draft["activities"][0], "attributes": {}}]}   # pool without players_max
    await db_session.commit()
    ver = (await _ws(async_client, c, admin))["record"]["draftVersion"]
    r = await async_client.post(f"{ADM}/cafes/{c.id}/publish", json={"draftVersion": ver}, headers=H(admin, True))
    assert r.status_code == 422
    assert (await _fresh(db_session, c.id)).phone_number == "+919876543210"
    assert (await db_session.execute(select(HardwareTier).where(HardwareTier.cafe_id == c.id))).scalars().first() is None


async def test_responses_never_carry_secrets(db_session, async_client):
    admin, intern, _o, (c,) = await _setup(db_session, async_client)
    await _ready_cafe(db_session, async_client, intern, c)
    blob = (await async_client.get(f"{A}/cafes/{c.id}", headers=H(intern))).text.lower()
    for bad in ("password", "temporarypassword", "gstin", "business_pan", "payout", "upi", "@test.com", "khel-o.com"):
        assert bad not in blob, bad
    assert "password" not in (await async_client.get(f"{A}/cafes", headers=H(intern))).text.lower()


async def test_live_cafe_is_read_only_and_new_cafe_is_hidden_until_published(db_session, async_client):
    admin, intern, _o, (c,) = await _setup(db_session, async_client)
    live = await _lead(db_session, "Already Live", is_lead_listing=False)
    await async_client.post(f"{ADM}/assign", json={"cafeIds": [str(live.id)], "internId": str(intern.id)}, headers=H(admin, True))
    ws = await _ws(async_client, live, intern)
    assert ws["permissions"]["canEdit"] is False and "manages its own page" in ws["permissions"]["readOnlyReason"]
    assert (await _save(async_client, live, intern, 0, {"profile": {"name": "X"}})).status_code == 403
    # an intern adds a brand-new café: hidden, assigned to her, duplicates are caught
    new = await async_client.post(f"{A}/cafes", json={"name": "Brand New Arena", "area": "Madhapur", "city": "Hyderabad", "phone": "9123456780"}, headers=H(intern))
    assert new.status_code == 201, new.text
    cid = uuid.UUID(new.json()["data"]["id"])
    cafe = await db_session.get(Cafe, cid)
    assert cafe.is_active is False and cafe.is_lead_listing is True
    again = await async_client.post(f"{A}/cafes", json={"name": "brand new arena", "area": "Madhapur", "city": "hyderabad"}, headers=H(intern))
    assert again.status_code == 409 and again.json()["error"]["details"][0]["name"] == "Brand New Arena"
    assert (await async_client.get(f"{A}/cafes/{cid}", headers=H(intern))).status_code == 200


async def test_today_next_and_tasks(db_session, async_client):
    _a, intern, _o, (c1, c2) = await _setup(db_session, async_client, 2)
    t = (await async_client.get(f"{A}/today", headers=H(intern))).json()["data"]
    assert t["assigned"] == 2 and t["notContacted"] == 2 and t["next"]["id"] in (str(c1.id), str(c2.id))
    first = t["next"]["id"]
    nxt = (await async_client.get(f"{A}/next", params={"after": first}, headers=H(intern))).json()["data"]["cafe"]
    assert nxt["id"] != first
    await async_client.post(f"{A}/cafes/{first}/calls", json={"kind": "no_answer"}, headers=H(intern))
    t = (await async_client.get(f"{A}/today", headers=H(intern))).json()["data"]
    assert t["stats"]["calls"] == 1 and t["stats"]["spoke"] == 0
    soon = (datetime.now(IST) + timedelta(hours=2)).isoformat()
    mk = await async_client.post(f"{A}/tasks", json={"cafeId": first, "kind": "callback", "dueAt": soon}, headers=H(intern))
    assert mk.status_code == 201
    from app.models.acquisition import AcquisitionTask          # a follow-up that went overdue
    task = await db_session.get(AcquisitionTask, uuid.UUID(mk.json()["data"]["id"]))
    task.due_at = datetime(2020, 1, 1, tzinfo=IST)
    await db_session.commit()
    tl = (await async_client.get(f"{A}/tasks", headers=H(intern))).json()["data"]
    assert tl["overdueCount"] == 1 and tl["groups"]["overdue"][0]["cafeName"]
    done = await async_client.patch(f"{A}/tasks/{mk.json()['data']['id']}", json={"status": "done"}, headers=H(intern))
    assert done.status_code == 200
    assert (await async_client.get(f"{A}/tasks", headers=H(intern))).json()["data"]["overdueCount"] == 0


async def test_admin_overview_interns_import_export(db_session, async_client):
    admin, intern, _o, (c,) = await _setup(db_session, async_client)
    await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "spoke_owner", "interest": "interested"}, headers=H(intern))
    ov = (await async_client.get(f"{ADM}/overview", params={"range": "all"}, headers=H(admin, True))).json()["data"]
    assert ov["funnel"]["total"] >= 1 and ov["funnel"]["reached"] >= 1 and ov["funnel"]["interested"] >= 1
    new = await async_client.post(f"{ADM}/interns", json={"fullName": "Shifa", "email": f"shifa{uuid.uuid4().hex[:4]}@example.com"}, headers=H(admin, True))
    assert new.status_code == 201 and new.json()["data"]["temporaryPassword"]
    ints = (await async_client.get(f"{ADM}/interns", headers=H(admin, True))).json()["data"]["items"]
    assert any(i["name"] == "Shifa" for i in ints)
    sid = new.json()["data"]["id"]
    # the new intern gets one practice café, hidden from the admin lists
    login_h = auth_headers(await db_session.get(type(intern), uuid.UUID(sid)))
    t = (await async_client.get(f"{A}/today", headers=login_h)).json()["data"]
    assert t["practiceCafeId"]
    csv_text = "Café Name,Area,City,Phone,Instagram,Priority\nBrand New Zone,Gachibowli,Hyderabad,9123456781,@newzone,1\n" \
               f"{c.name},Kompally,Hyderabad,,,\n,,,,,\n"
    prev = (await async_client.post(f"{ADM}/import", json={"csv": csv_text, "apply": False, "internId": sid}, headers=H(admin, True))).json()["data"]
    assert prev["counts"] == {"new": 1, "matched": 1, "skipped": 1}
    done = (await async_client.post(f"{ADM}/import", json={"csv": csv_text, "apply": True, "internId": sid}, headers=H(admin, True))).json()["data"]
    assert done["applied"]
    mine = (await async_client.get(f"{A}/cafes", headers=login_h)).json()["data"]
    assert len(mine["items"]) >= 3                                       # practice + 2 imported
    out = await async_client.get(f"{ADM}/export.csv", headers=H(admin, True))
    assert out.status_code == 200 and "Brand New Zone" in out.text
    assert (await async_client.patch(f"{ADM}/interns/{sid}", json={"isActive": False}, headers=H(admin, True))).status_code == 200
    assert (await async_client.get(f"{A}/today", headers=login_h)).status_code == 403


async def test_old_lead_desk_still_sees_the_cafe_and_its_stage(db_session, async_client):
    admin, intern, _o, (c,) = await _setup(db_session, async_client)
    await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "spoke_owner", "interest": "interested"}, headers=H(intern))
    desk = (await async_client.get("/api/v1/admin/lead-desk", headers=H(admin, True))).json()["data"]
    row = next(r for r in desk["items"] if r["id"] == str(c.id))
    assert row["leadStatus"] == "interested" and row["lastContactedAt"]


# ---------------------------------------------------------------- audit fixes (2026-12-04)
async def test_undo_puts_back_everything_the_call_changed(async_client, db_session):
    admin, intern, other, cafes = await _setup(db_session, async_client)
    c = cafes[0]
    r = await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "interested", "interest": "interested", "ownerName": "Ravi"}, headers=H(intern))
    d = r.json()["data"]
    assert d["interest"] == "interested" and any(t["kind"] == "awaiting_photos" for t in d["tasks"])
    u = await async_client.delete(f"{A}/calls/{d['logId']}", headers=H(intern))
    assert u.status_code == 200, u.text
    ws = (await async_client.get(f"{A}/cafes/{c.id}", headers=H(intern))).json()["data"]
    assert ws["record"]["interest"] is None and ws["record"]["stage"] == "not_contacted"
    assert ws["tasks"] == [] and ws["internal"]["ownerName"] is None and ws["internal"]["lastContactedAt"] is None
    assert all("_undo" not in (h.get("meta") or {}) for h in ws["history"])


async def test_notes_allow_phone_numbers_but_not_card_numbers(async_client, db_session):
    admin, intern, other, cafes = await _setup(db_session, async_client)
    c = cafes[0]
    ok = await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "note", "note": "Owner's own number +91 98765 43210"}, headers=H(intern))
    assert ok.status_code == 201, ok.text
    bad = await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "note", "note": "card 4111 1111 1111 1111"}, headers=H(intern))
    assert bad.status_code == 422


async def test_call_back_in_the_past_is_refused(async_client, db_session):
    admin, intern, other, cafes = await _setup(db_session, async_client)
    past = (datetime.now(IST) - timedelta(days=1)).isoformat()
    r = await async_client.post(f"{A}/cafes/{cafes[0].id}/calls", json={"kind": "call_back", "callbackAt": past}, headers=H(intern))
    assert r.status_code == 422 and "passed" in r.json()["error"]["message"]


async def test_half_typed_package_does_not_fail_the_save(async_client, db_session):
    admin, intern, other, cafes = await _setup(db_session, async_client)
    c = cafes[0]
    setup = {"key": "a1", "kind": "ps5", "name": "PS5", "quantity": 2, "price": {"amount": 100, "unit": "per_setup_hour"},
             "packages": [{"minutes": 180, "amount": 0}, {"minutes": 60, "amount": 90}, {"minutes": 240, "amount": 350}]}
    r = await async_client.patch(f"{A}/cafes/{c.id}/draft", json={"draftVersion": 0, "patch": {"setups": [setup]}}, headers=H(intern))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["draft"]["setups"][0]["packages"] == [{"minutes": 240, "amount": 350.0}]


async def test_photo_without_a_source_is_not_counted_or_published(async_client, db_session):
    from app.services.acquisition_readiness import photo_ok
    assert not photo_ok({"url": "x", "source": None}) and not photo_ok({"url": "x", "source": "permission_pending"})
    assert photo_ok({"url": "x", "source": "owner_provided"})


async def test_list_sorts_by_name_and_oldest_contact(async_client, db_session):
    admin, intern, other, cafes = await _setup(db_session, async_client, n=3)
    await async_client.post(f"{A}/cafes/{cafes[0].id}/calls", json={"kind": "no_answer"}, headers=H(intern))
    names = [i["name"] for i in (await async_client.get(f"{A}/cafes?sort=name", headers=H(intern))).json()["data"]["items"]]
    assert [n for n in names if not n.startswith("Practice")] == sorted([n for n in names if not n.startswith("Practice")], key=str.lower)
    oldest = (await async_client.get(f"{A}/cafes?sort=oldest_contact", headers=H(intern))).json()["data"]["items"]
    assert oldest[-1]["id"] == str(cafes[0].id)


async def test_duplicate_tells_the_intern_whose_cafe_it_is(async_client, db_session):
    admin, intern, other, cafes = await _setup(db_session, async_client)
    c = cafes[0]
    r = await async_client.post(f"{A}/cafes", json={"name": c.name, "area": "X", "city": c.city}, headers=H(other))
    assert r.status_code == 409
    d = r.json()["error"]["details"][0]
    assert d["mine"] is False and d["assignedToName"]


async def test_existing_gamer_account_can_become_an_intern(async_client, db_session):
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    gamer = await create_test_user(db_session, role=UserRole.GAMER)
    await db_session.commit()
    r = await async_client.post(f"{ADM}/interns", json={"fullName": "Shifa", "email": gamer.email}, headers=H(admin))
    assert r.status_code == 201, r.text
    assert r.json()["data"]["temporaryPassword"] is None and r.json()["data"]["existingAccount"] is True
    again = await async_client.post(f"{ADM}/interns", json={"fullName": "Shifa", "email": gamer.email}, headers=H(admin))
    assert again.status_code == 409


async def test_assign_rejects_bad_ids_and_inactive_interns(async_client, db_session):
    admin, intern, other, cafes = await _setup(db_session, async_client)
    bad = await async_client.post(f"{ADM}/assign", json={"cafeIds": ["nope"], "internId": str(intern.id)}, headers=H(admin))
    assert bad.status_code == 422
    await async_client.patch(f"{ADM}/interns/{intern.id}", json={"isActive": False}, headers=H(admin))
    off = await async_client.post(f"{ADM}/assign", json={"cafeIds": [str(cafes[0].id)], "internId": str(intern.id)}, headers=H(admin))
    assert off.status_code == 422


# ---- intern role-play pass (2026-12-04) ----------------------------------------------------------------------
def test_indian_numbers_in_every_shape():
    from app.schemas.acquisition import india_phone
    for raw in ("98765 43210", "098765 43210", "+91 98765-43210", "0091 9876543210", "919876543210"):
        assert india_phone(raw) == "+919876543210", raw
    assert india_phone("040 2345 6789") == "+914023456789"          # Hyderabad landline with STD code
    assert india_phone("0000000000") is None                        # the "no number yet" placeholder
    for bad in ("call owner", "12345", "98765"):
        try:
            india_phone(bad)
            raise AssertionError(bad)
        except ValueError:
            pass


def test_instagram_links_become_handles_and_bad_links_are_refused():
    from app.schemas.acquisition import clean_url, ig_handle
    assert ig_handle("https://www.instagram.com/Level7.Gaming/?igsh=xyz") == "level7.gaming"
    assert ig_handle(" @Level7.Gaming ") == "level7.gaming"
    assert clean_url("level7.in") == "https://level7.in"
    for bad in ("level7", "not a link"):
        try:
            clean_url(bad)
            raise AssertionError(bad)
        except ValueError:
            pass


async def test_add_cafe_takes_a_zero_prefixed_number_and_an_instagram_link(async_client, db_session):
    _a, intern, _o, _c = await _setup(db_session, async_client)
    r = await async_client.post(f"{A}/cafes", json={"name": "Respawn Lounge", "area": "Ameerpet", "city": "Hyderabad", "phone": "098480 11223",
                                                   "instagram": "https://instagram.com/respawn.hyd/?igsh=1"}, headers=H(intern))
    assert r.status_code == 201, r.text


async def test_maps_box_only_takes_google_maps_and_owner_email_is_checked(async_client, db_session):
    _a, intern, _o, (c,) = await _setup(db_session, async_client)
    ver = (await _ws(async_client, c, intern))["record"]["draftVersion"]
    r = await _save(async_client, c, intern, ver, {"profile": {"googleMapsUrl": "https://youtube.com/watch?v=1"}})
    assert r.status_code == 422 and "Google Maps" in r.json()["error"]["message"]
    r = await async_client.patch(f"{A}/cafes/{c.id}/internal", json={"research": {"onboarding": {"ownerEmail": "ravi.gmail"}}}, headers=H(intern))
    assert r.status_code == 422


async def test_a_new_number_after_wrong_number_clears_the_flag(async_client, db_session):
    _a, intern, _o, (c,) = await _setup(db_session, async_client)
    await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "wrong_number"}, headers=H(intern))
    ver = (await _ws(async_client, c, intern))["record"]["draftVersion"]
    r = await _save(async_client, c, intern, ver, {"profile": {"phone": "90000 11111"}})
    assert r.status_code == 200
    phone = next(x for x in r.json()["data"]["readiness"]["levels"]["basic"]["checks"] if x["key"] == "phone")
    assert phone["ok"]


async def test_renamed_cafe_shows_and_searches_by_its_new_name(async_client, db_session):
    _a, intern, _o, (c,) = await _setup(db_session, async_client)
    ver = (await _ws(async_client, c, intern))["record"]["draftVersion"]
    await _save(async_client, c, intern, ver, {"profile": {"name": "Respawn Esports"}})
    items = (await async_client.get(f"{A}/cafes?q=respawn", headers=H(intern))).json()["data"]["items"]
    assert [i["name"] for i in items] == ["Respawn Esports"]


async def test_follow_up_cannot_move_into_the_past(async_client, db_session):
    _a, intern, _o, (c,) = await _setup(db_session, async_client)
    soon = (datetime.now(IST) + timedelta(days=1)).isoformat()
    t = (await async_client.post(f"{A}/tasks", json={"cafeId": str(c.id), "kind": "callback", "dueAt": soon}, headers=H(intern))).json()["data"]
    past = (datetime.now(IST) - timedelta(days=2)).isoformat()
    r = await async_client.patch(f"{A}/tasks/{t['id']}", json={"dueAt": past}, headers=H(intern))
    assert r.status_code == 422


async def test_today_lists_what_the_founder_sent_back(async_client, db_session):
    admin, intern, _o, (c,) = await _setup(db_session, async_client)
    await _ready_cafe(db_session, async_client, intern, c)
    assert (await async_client.post(f"{A}/cafes/{c.id}/submit", headers=H(intern))).status_code == 200
    r = await async_client.post(f"{ADM}/cafes/{c.id}/request-changes", json={"notes": [{"field": "pricing", "message": "Add the weekend price"}]}, headers=H(admin, True))
    assert r.status_code == 200
    today = (await async_client.get(f"{A}/today", headers=H(intern))).json()["data"]
    assert today["changesRequested"][0]["id"] == str(c.id)
    assert today["changesRequested"][0]["notes"] == ["Add the weekend price"]


async def test_search_by_two_words_and_by_number_with_country_code(async_client, db_session):
    _a, intern, _o, (c,) = await _setup(db_session, async_client)
    ver = (await _ws(async_client, c, intern))["record"]["draftVersion"]
    await _save(async_client, c, intern, ver, {"profile": {"name": "Respawn Esports", "area": "Kompally", "phone": "98480 12345"}})
    for q in ("respawn kompally", "@respawn", "+91 98480 12345", "098480-12345", "12345"):
        items = (await async_client.get(f"{A}/cafes", params={"q": q}, headers=H(intern))).json()["data"]["items"]
        assert [i["name"] for i in items] == ["Respawn Esports"], q
    items = (await async_client.get(f"{A}/cafes", params={"q": "respawn gachibowli"}, headers=H(intern))).json()["data"]["items"]
    assert items == []


async def test_follow_ups_carry_the_cafe_phone(async_client, db_session):
    _a, intern, _o, (c,) = await _setup(db_session, async_client)
    ver = (await _ws(async_client, c, intern))["record"]["draftVersion"]
    await _save(async_client, c, intern, ver, {"profile": {"phone": "98480 12345"}})
    soon = (datetime.now(IST) + timedelta(hours=3)).isoformat()
    assert (await async_client.post(f"{A}/tasks", json={"cafeId": str(c.id), "kind": "callback", "dueAt": soon}, headers=H(intern))).status_code in (200, 201)
    groups = (await async_client.get(f"{A}/tasks", headers=H(intern))).json()["data"]["groups"]
    tasks = [t for g in groups.values() for t in g]
    assert tasks and tasks[0]["phone"].replace(" ", "").endswith("9848012345")


async def test_admin_activity_feed_shows_intern_notes(db_session, async_client):
    admin, intern, other, cafes = await _setup(db_session, async_client, 1)
    c = cafes[0]
    r = await async_client.post(f"{A}/cafes/{c.id}/calls", json={"kind": "interested", "interest": "interested", "note": "Has 12 PCs, wants evening crowd"}, headers=H(intern))
    assert r.status_code == 201, r.text
    r = await async_client.get(f"{ADM}/activity?days=7", headers=H(admin, True))
    assert r.status_code == 200, r.text
    items = r.json()["data"]["items"]
    assert any(i["cafeId"] == str(c.id) and i["kind"] == "interested" and "12 PCs" in i["note"] and i["internName"] for i in items)
    # an intern cannot read the admin feed
    assert (await async_client.get(f"{ADM}/activity", headers=H(intern))).status_code in (401, 403)
    # filtering by another intern hides it
    r = await async_client.get(f"{ADM}/activity?internId={other.id}", headers=H(admin, True))
    assert r.json()["data"]["items"] == []


async def test_interested_call_keeps_details_and_alerts_admin(db_session, async_client):
    from app.models.notification import Notification
    admin, intern, other, cafes = await _setup(db_session, async_client, 1)
    c = cafes[0]
    body = {"kind": "interested", "interest": "interested", "note": "Keen", "setups": "12 PCs, 3 PS5", "gta6": "yes",
            "photosBy": "Tomorrow", "founderCall": True}
    r = await async_client.post(f"{A}/cafes/{c.id}/calls", json=body, headers=H(intern))
    assert r.status_code == 201, r.text
    feed = (await async_client.get(f"{ADM}/activity?days=7", headers=H(admin, True))).json()["data"]["items"]
    it = next(i for i in feed if i["cafeId"] == str(c.id))
    assert it["setups"] == "12 PCs, 3 PS5" and it["gta6"] == "yes" and it["founderCall"] is True
    titles = (await db_session.execute(select(Notification.title).where(Notification.user_id == admin.id))).scalars().all()
    assert any(c.name in t for t in titles)


async def test_admin_priorities_lists_interested_cafe(db_session, async_client):
    import pytest
    admin, intern, other, cafes = await _setup(db_session, async_client, 1)
    if db_session.bind.dialect.name != "postgresql":
        r = await async_client.get("/api/v1/admin/priorities", headers=H(admin, True))
        assert r.status_code == 200 and r.json()["data"]["items"] == []
        pytest.skip("priority checks are Postgres SQL; verified against prod data")
    await async_client.post(f"{A}/cafes/{cafes[0].id}/calls", json={"kind": "interested", "interest": "interested", "note": "Keen"}, headers=H(intern))
    r = await async_client.get("/api/v1/admin/priorities", headers=H(admin, True))
    assert r.status_code == 200, r.text
    items = r.json()["data"]["items"]
    hot = next(i for i in items if i["key"] == "interested")
    assert any(row["label"] == cafes[0].name for row in hot["rows"])
    assert (await async_client.get("/api/v1/admin/priorities", headers=H(intern))).status_code in (401, 403)
