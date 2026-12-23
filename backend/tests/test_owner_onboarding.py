"""Owner onboarding: sign in to send, self-apply, the fix-and-resubmit loop, approval hands the café to its owner, price shapes."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.models.acquisition import AcquisitionRecord, AcquisitionTask
from app.models.cafe import Cafe
from app.models.hardware_tier import HardwareTier
from app.models.notification import Notification
from app.models.user import User, UserRole
from app.models.user_role import UserRoleMapping
from tests.conftest import create_test_user
from tests.test_acquisition_api import A, ADM, H, _fresh, _lead, _ready_cafe, _setup, _ws
from tests.test_owner_form import F, _link, _owner, _submit

APPLY = "/api/v1/owner-apply"


async def _rec(db, cafe_id):
    return (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe_id).execution_options(populate_existing=True))).scalars().first()


async def _notes(db, user_id):
    return (await db.execute(select(Notification).where(Notification.user_id == user_id))).scalars().all()


# ------------------------------------------------------------------ sign in to send
async def test_submit_needs_sign_in_but_keeps_the_answers(db_session, async_client):
    admin, intern, _o, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    ans = {"items": [{"kind": "ps5", "qty": 2, "price": 150}], "ownerName": "Ravi", "whatsapp": "9876543210"}
    r = await async_client.post(f"{F}/{token}/submit", json={"answers": ans, "consent": True})
    assert r.status_code == 401 and r.json()["error"]["code"] == "SIGN_IN_TO_SUBMIT"
    again = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert again["answers"]["items"][0]["qty"] == 2 and again["submittedAt"] is None      # saved, not sent


async def test_first_signed_in_person_is_the_claimant_staff_and_second_person_are_not(db_session, async_client):
    admin, intern, _o, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    ans = {"items": [{"kind": "ps5", "qty": 2, "price": 150}]}
    # an intern filling it with the owner is not the owner
    assert (await _submit(db_session, async_client, token, ans, owner=intern)).status_code == 200
    assert (await _rec(db_session, cafe.id)).claimant_user_id is None
    first, second = await _owner(db_session), await _owner(db_session)
    assert (await _submit(db_session, async_client, token, ans, owner=first)).status_code == 200
    rec = await _rec(db_session, cafe.id)
    assert rec.claimant_user_id == first.id and rec.claimed_at is not None
    r = await _submit(db_session, async_client, token, ans, owner=second)
    assert r.status_code == 200 and r.json()["data"]["secondPerson"] is True
    rec = await _rec(db_session, cafe.id)
    assert rec.claimant_user_id == first.id                                    # never changes silently
    assert second.email in rec.research["ownerForm"]["otherSubmitters"]
    assert any("Two people applied" in n.title for n in await _notes(db_session, admin.id))


async def test_contact_details_are_needed_to_send_and_reach_the_draft(db_session, async_client):
    admin, intern, _o, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    o = await _owner(db_session)
    base = {"items": [{"kind": "ps5", "qty": 1, "price": 100}]}
    post = lambda a: async_client.post(f"{F}/{token}/submit", json={"answers": a, "consent": True}, headers=H(o))  # noqa: E731
    assert (await post({**base, "whatsapp": "9876543210"})).status_code == 422                       # no name
    assert (await post({**base, "ownerName": "Imran"})).status_code == 422                           # no WhatsApp
    assert (await post({**base, "ownerName": "Imran", "whatsapp": "9876543210", "phoneSame": False})).status_code == 422   # calling number missing
    r = await post({**base, "ownerName": "Imran", "ownerRole": "manager", "whatsapp": "9876543210", "phoneSame": False, "phone": "9123456780"})
    assert r.status_code == 200, r.text
    d = (await _rec(db_session, cafe.id)).draft
    assert d["ownerContact"] == {"name": "Imran", "role": "manager", "whatsapp": "+919876543210", "phone": "+919123456780"}
    assert d["profile"]["phone"] == "+919123456780" and d["profile"]["whatsapp"] == "+919876543210"


# ------------------------------------------------------------------ self apply
async def test_self_apply_makes_a_café_and_link_once_per_person(db_session, async_client):
    owner = await _owner(db_session)
    body = {"cafeName": "Pixel Den", "city": "Hyderabad", "area": "Madhapur"}
    r = await async_client.post(APPLY, json=body, headers=H(owner))
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["created"] is True and d["url"].startswith("/details/")
    cafe = (await db_session.execute(select(Cafe).where(Cafe.name == "Pixel Den"))).scalar_one()
    rec = await _rec(db_session, cafe.id)
    assert rec.source == "self" and rec.assigned_to is None and rec.claimant_user_id == owner.id
    assert cafe.is_lead_listing and not cafe.is_active
    # the owner's own link opens the form
    assert (await async_client.get(f"{F}/{d['url'].rsplit('/', 1)[1]}")).status_code == 200
    # applying again carries on with the same application (no duplicate)
    r2 = await async_client.post(APPLY, json={**body, "cafeName": "Another"}, headers=H(owner))
    assert r2.json()["data"]["url"] == d["url"] and r2.json()["data"]["created"] is False
    mine = (await async_client.get(f"{APPLY}/mine", headers=H(owner))).json()["data"]
    assert mine["cafeName"] == "Pixel Den" and mine["label"] == "Filling in" and mine["url"] == d["url"]


async def test_self_apply_refuses_a_live_café_and_a_claimed_one(db_session, async_client):
    live = await _lead(db_session, "Already Live", is_lead_listing=False)
    await db_session.commit()
    a, b = await _owner(db_session), await _owner(db_session)
    r = await async_client.post(APPLY, json={"cafeName": live.name, "city": live.city}, headers=H(a))
    assert r.status_code == 409 and r.json()["error"]["code"] == "ALREADY_LIVE"
    lead = await _lead(db_session, "Claimable Lead Cafe")
    await db_session.commit()
    ok = await async_client.post(APPLY, json={"cafeName": lead.name, "city": lead.city}, headers=H(a))
    assert ok.status_code == 200 and ok.json()["data"]["created"] is False                              # attaches to the lead
    assert (await _rec(db_session, lead.id)).claimant_user_id == a.id
    r = await async_client.post(APPLY, json={"cafeName": lead.name, "city": lead.city}, headers=H(b))
    assert r.status_code == 409 and r.json()["error"]["code"] == "ALREADY_CLAIMED"


async def test_rejected_owner_waits_before_applying_again(db_session, async_client):
    owner = await _owner(db_session)
    r = await async_client.post(APPLY, json={"cafeName": "Nope Cafe", "city": "Hyderabad"}, headers=H(owner))
    cafe = (await db_session.execute(select(Cafe).where(Cafe.name == "Nope Cafe"))).scalar_one()
    rec = await _rec(db_session, cafe.id)
    rec.review_state, rec.reviewed_at = "rejected", datetime.now(timezone.utc) - timedelta(days=3)
    await db_session.commit()
    r = await async_client.post(APPLY, json={"cafeName": "Second Try", "city": "Hyderabad"}, headers=H(owner))
    assert r.status_code == 409 and r.json()["error"]["code"] == "REAPPLY_WAIT"
    rec.reviewed_at = datetime.now(timezone.utc) - timedelta(days=40)
    await db_session.commit()
    assert (await async_client.post(APPLY, json={"cafeName": "Second Try", "city": "Hyderabad"}, headers=H(owner))).status_code == 200


# ------------------------------------------------------------------ the loop
async def _applied_and_sent(db_session, async_client):
    """A café an intern called, the owner filled and signed in, the intern checked and sent to the founder."""
    admin, intern, _o, (cafe,) = await _setup(db_session, async_client)
    await _ready_cafe(db_session, async_client, intern, cafe)
    token = await _link(async_client, cafe, intern)
    owner = await _owner(db_session)
    assert (await _submit(db_session, async_client, token, {"items": [{"kind": "ps5", "qty": 2, "price": 150}]}, owner=owner)).status_code == 200
    assert (await async_client.post(f"{A}/cafes/{cafe.id}/submit", headers=H(intern))).status_code == 200
    return admin, intern, owner, cafe, token


async def test_changes_asked_owner_is_told_sees_the_step_and_intern_gets_a_nudge_task(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/request-changes", headers=H(admin, True), json={"notes": [
        {"field": "pricing", "message": "PS5 price looks too low"}, {"field": "general", "message": "Add a clearer photo of the front"}]})
    assert r.status_code == 200, r.text
    mine = await _notes(db_session, owner.id)
    assert any("2 small fixes" in n.title and n.link == f"/details/{token}" for n in mine)
    d = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert d["reviewState"] == "changes_requested" and d["fixSteps"] == ["photos", "prices"]
    assert {(n["step"], n["message"]) for n in d["notes"]} == {("prices", "PS5 price looks too low"), ("photos", "Add a clearer photo of the front")}
    nudge = (await db_session.execute(select(AcquisitionTask).where(AcquisitionTask.cafe_id == cafe.id, AcquisitionTask.kind == "nudge_owner"))).scalars().one()
    due = nudge.due_at if nudge.due_at.tzinfo else nudge.due_at.replace(tzinfo=timezone.utc)
    assert timedelta(hours=23) < due - datetime.now(timezone.utc) <= timedelta(hours=24, minutes=1)
    # the intern's WhatsApp text lists the fixes
    msg = (await async_client.post(f"{A}/cafes/{cafe.id}/owner-form", headers=H(intern))).json()["data"]["message"]
    assert "1. PS5 price looks too low" in msg and "2. Add a clearer photo" in msg and token in msg
    # owner fixes one, says why not the other: nudge closes, intern hears "fixed it"
    fixed = {"items": [{"kind": "ps5", "qty": 2, "price": 180}]}
    r = await _submit(db_session, async_client, token, fixed, owner=owner)
    assert r.status_code == 422 and r.json()["error"]["code"] == "FIXES_LEFT" and "clearer photo" in r.json()["error"]["message"]
    photo = next(n["id"] for n in d["notes"] if n["step"] == "photos")
    assert (await _submit(db_session, async_client, token, fixed, owner=owner, replies={photo: "The front is being painted"})).status_code == 200
    await db_session.refresh(nudge)
    assert nudge.status == "done"
    assert any("fixed it" in n.title for n in await _notes(db_session, intern.id))


async def test_overdue_nudge_tells_the_intern_once(db_session, async_client, monkeypatch):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await async_client.post(f"{ADM}/cafes/{cafe.id}/request-changes", headers=H(admin, True), json={"notes": [{"field": "pricing", "message": "Check prices"}]})
    nudge = (await db_session.execute(select(AcquisitionTask).where(AcquisitionTask.cafe_id == cafe.id, AcquisitionTask.kind == "nudge_owner"))).scalars().one()
    nudge.due_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    await db_session.commit()
    import scripts.run_owner_nudges as run

    class _Ctx:
        async def __aenter__(self):
            return db_session

        async def __aexit__(self, *a):
            return False
    monkeypatch.setattr(run, "AsyncSessionLocal", lambda: _Ctx())
    await run.main()
    await run.main()                                                           # a second run does not repeat it
    got = [n for n in await _notes(db_session, intern.id) if n.title.startswith("Nudge the owner")]
    assert len(got) == 1


async def test_approval_hands_the_café_to_the_owner_and_can_be_undone(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    placeholder = await db_session.get(User, cafe.owner_id)
    placeholder.email = "pixel.hyderabad@khel-o.com"
    await db_session.commit()
    ver = (await _ws(async_client, cafe, admin))["record"]["draftVersion"]
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/publish", json={"draftVersion": ver, "ownerEmail": owner.email}, headers=H(admin, True))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["handedOver"] is True and r.json()["data"]["ownerEmail"] == owner.email
    live = await _fresh(db_session, cafe.id)
    assert live.owner_id == owner.id
    roles = (await db_session.execute(select(UserRoleMapping.role).where(UserRoleMapping.user_id == owner.id))).scalars().all()
    assert UserRole.CAFE_OWNER in roles and UserRole.GAMER in roles
    await db_session.refresh(placeholder)
    assert placeholder.is_active is False
    assert live.is_lead_listing is True                                        # going live is still the admin's separate button
    assert any("You're approved" in n.title and n.link == "/owner/dashboard" for n in await _notes(db_session, owner.id))
    rec = await _rec(db_session, cafe.id)
    assert rec.handed_over_at is not None
    mine = (await async_client.get(f"{APPLY}/mine", headers=H(owner))).json()["data"]
    assert mine["approved"] is True and mine["handedOver"] is True
    # undo
    assert (await async_client.post(f"{ADM}/cafes/{cafe.id}/take-back", headers=H(admin, True))).status_code == 200
    back = await _fresh(db_session, cafe.id)
    assert back.owner_id == placeholder.id
    await db_session.refresh(placeholder)
    assert placeholder.is_active is True
    roles = (await db_session.execute(select(UserRoleMapping.role).where(UserRoleMapping.user_id == owner.id))).scalars().all()
    assert UserRole.CAFE_OWNER not in roles


async def test_handover_is_blocked_when_the_owner_already_runs_another_café(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await _lead(db_session, "Their Other Cafe", owner_id=owner.id, is_lead_listing=False)
    await db_session.commit()
    ver = (await _ws(async_client, cafe, admin))["record"]["draftVersion"]
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/publish", json={"draftVersion": ver, "ownerEmail": owner.email}, headers=H(admin, True))
    assert r.status_code == 409 and r.json()["error"]["code"] == "CLAIMANT_OWNS_CAFE"
    assert (await _rec(db_session, cafe.id)).review_state != "published"        # nothing was published
    ok = await async_client.post(f"{ADM}/cafes/{cafe.id}/publish", json={"draftVersion": ver, "handOver": False}, headers=H(admin, True))
    assert ok.status_code == 200 and ok.json()["data"]["handedOver"] is False
    assert (await _fresh(db_session, cafe.id)).owner_id != owner.id


async def test_rejection_tells_the_owner(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/reject", json={"reason": "We could not verify the café", "notInterested": False}, headers=H(admin, True))
    assert r.status_code == 200, r.text
    assert any("can't list" in n.title for n in await _notes(db_session, owner.id))
    d = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert d["reviewState"] == "rejected" and "verify" in d["rejectionReason"]


async def test_device_status_is_remembered_for_the_intern(db_session, async_client):
    admin, intern, _o, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    r = await async_client.post(f"{F}/{token}/device", json={"installed": True, "alerts": True})
    assert r.status_code == 200 and r.json()["data"]["installedAt"] and r.json()["data"]["alertsOnAt"]
    st = (await _rec(db_session, cafe.id)).research["ownerForm"]
    assert st["installedAt"] and st["alertsOnAt"]


# ------------------------------------------------------------------ price shapes
async def test_short_prices_coop_and_time_slots_reach_the_tier_and_the_café(db_session, async_client):
    admin, intern, _o, (cafe,) = await _setup(db_session, async_client)
    await _ready_cafe(db_session, async_client, intern, cafe)
    token = await _link(async_client, cafe, intern)
    owner = await _owner(db_session)
    items = [{"id": "ps", "kind": "ps5", "qty": 2, "price": 140, "name": "Bean bag", "price15": 59, "price30": 89,
              "packages": [{"hours": 3, "price": 350}, {"hours": 11, "price": 1000}],
              "playerMode": "extra", "extraPlayer": 100, "coopMax": 3, "coop30": 180},
             {"id": "pc", "kind": "pc", "qty": 5, "price": 100, "gpu": "RX 7600"}]
    tp = {"on": True, "weekendDifferent": True, "slots": [{"start": "10:00", "end": "16:00"}, {"start": "17:00", "end": "23:00"}],
          "prices": {"ps": [{"weekday": 120, "weekend": 160}, {"weekday": 150, "weekend": 190}]}}
    bad = {**tp, "slots": [{"start": "10:00", "end": "16:00"}, {"start": "15:00", "end": "20:00"}]}
    r = await _submit(db_session, async_client, token, {"items": items, "timePrices": bad}, owner=owner)
    assert r.status_code == 422 and "overlaps" in r.json()["error"]["message"]
    r = await _submit(db_session, async_client, token, {"items": [{**items[0], "price30": 150}], "timePrices": tp}, owner=owner)
    assert r.status_code == 422 and "30 minute price" in r.json()["error"]["message"]
    r = await _submit(db_session, async_client, token, {"items": items, "timePrices": tp}, owner=owner)
    assert r.status_code == 200, r.text
    d = (await _rec(db_session, cafe.id)).draft
    ps = next(s for s in d["setups"] if s["kind"] == "ps5" and s["name"] == "Bean bag")
    assert ps["shortPrices"] == {"15": 59.0, "30": 89.0} and ps["coop"]["maxPlayers"] == 3 and ps["coop"]["extra"] == 100 and ps["coop"]["price30"] == 180
    assert {p["minutes"] for p in ps["packages"]} == {180, 660}
    assert d["timePrices"]["slots"][1] == {"start": "17:00", "end": "23:00"}
    # the founder publishes: tier, coop and the café's time prices
    assert (await async_client.post(f"{A}/cafes/{cafe.id}/submit", headers=H(intern))).status_code == 200
    ver = (await _ws(async_client, cafe, admin))["record"]["draftVersion"]
    pub = await async_client.post(f"{ADM}/cafes/{cafe.id}/publish", json={"draftVersion": ver, "ownerEmail": owner.email}, headers=H(admin, True))
    assert pub.status_code == 200, pub.text
    live = await _fresh(db_session, cafe.id)
    tiers = (await db_session.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe.id, HardwareTier.is_active == True).execution_options(populate_existing=True))).scalars().all()  # noqa: E712
    t = next(x for x in tiers if x.name == "Bean bag")
    assert (float(t.price_15m), float(t.price_30m), t.min_booking_minutes) == (59.0, 89.0, 15)
    assert t.coop_enabled and t.coop_max_players == 3 and float(t.coop_extra_player_price) == 100 and float(t.coop_price_30m) == 180
    assert t.length_prices == {"180": 350.0, "660": 1000.0} and t.max_booking_minutes == 660
    assert live.time_prices["weekendDifferent"] is True
    ty = live.time_prices["types"][0]
    assert ty["name"] == "PlayStation 5 (Bean bag)" and ty["rows"][0] == {"slot": 0, "weekday": 120.0, "weekend": 160.0}


# ------------------------------------------------------------------ admin sees them, old applicants come in
async def test_admin_overview_lists_self_applied_cafés_unassigned(db_session, async_client):
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    owner = await _owner(db_session)
    await db_session.commit()
    await async_client.post(APPLY, json={"cafeName": "Walk In Cafe", "city": "Hyderabad"}, headers=H(owner))
    ov = (await async_client.get(f"{ADM}/overview", headers=H(admin, True))).json()["data"]["attention"]["interested"]
    card = next(c for c in ov if c["name"] == "Walk In Cafe")
    assert card["source"] == "self" and card["unassigned"] is True and card["claimed"] is True and card["form"] == "not_sent"
    ws = (await async_client.get(f"{A}/cafes/{card['id']}", headers=H(admin, True))).json()["data"]
    assert ws["owner"]["claimantEmail"] == owner.email and ws["owner"]["source"] == "self"


async def test_backfill_brings_old_applicants_in_dry_run_writes_nothing(db_session, async_client):
    from app.models.cafe import VerificationStatus
    from app.services import owner_backfill
    owner = await _owner(db_session)
    old = await _lead(db_session, "Old Wizard Cafe", owner_id=owner.id, is_lead_listing=False, verification_status=VerificationStatus.PENDING)
    junk_owner = await _owner(db_session)
    await _lead(db_session, "test_cafe", owner_id=junk_owner.id, is_lead_listing=False, verification_status=VerificationStatus.DRAFT)
    await db_session.commit()
    lines = await owner_backfill.run(db_session, apply=False)
    assert any("ADD: Old Wizard Cafe" in l for l in lines) and any("SKIP" in l and "test_cafe" in l for l in lines)
    assert await _rec(db_session, old.id) is None                              # dry run wrote nothing
    await owner_backfill.run(db_session, apply=True)
    rec = await _rec(db_session, old.id)
    assert rec.source == "self" and rec.claimant_user_id == owner.id and rec.assigned_to is None and rec.interest == "interested"
    assert (await owner_backfill.run(db_session, apply=True)) == [l for l in lines if "SKIP" in l]          # idempotent


async def test_profile_status_says_with_khelo_once_the_form_is_sent(db_session, async_client):
    owner = await _owner(db_session)
    await db_session.commit()
    token = (await async_client.post(APPLY, json={"cafeName": "Label Cafe", "city": "Hyderabad"}, headers=H(owner))).json()["data"]["token"]
    assert (await async_client.get(f"{APPLY}/mine", headers=H(owner))).json()["data"]["label"] == "Filling in"
    assert (await _submit(db_session, async_client, token, {"items": [{"kind": "ps5", "qty": 2, "price": 150}]}, owner=owner)).status_code == 200
    assert (await async_client.get(f"{APPLY}/mine", headers=H(owner))).json()["data"]["label"] == "With KHEL-O"


# ------------------------------------------------------------------ locate from a Maps link
def test_maps_link_gives_name_and_coordinates():
    from app.services import owner_locate as ol
    u = "https://www.google.com/maps/place/Level+Up+Arena/@17.4948,78.3996,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x1!8m2!3d17.4951234!4d78.3999876"
    assert ol._place_name(u) == "Level Up Arena"
    assert ol._coords(u) == (17.4951234, 78.3999876)          # the pin beats the map centre
    assert ol._coords("https://www.google.com/maps?q=17.5,78.4") == (17.5, 78.4)
    assert ol._host_ok("https://maps.app.goo.gl/abc") and not ol._host_ok("https://evil.example.com/maps")


async def test_apply_keeps_the_real_pincode_and_point(db_session, async_client):
    owner = await _owner(db_session)
    await db_session.commit()
    r = await async_client.post(APPLY, json={"cafeName": "Pin Cafe", "city": "Hyderabad", "area": "Kukatpally", "pincode": "500072",
                                             "address": "Plot 4, KPHB Road", "lat": 17.49, "lng": 78.39}, headers=H(owner))
    assert r.status_code == 200, r.text
    cafe = (await db_session.execute(select(Cafe).where(Cafe.name == "Pin Cafe"))).scalar_one()
    assert cafe.pincode == "500072" and cafe.address_line1 == "Plot 4, KPHB Road" and float(cafe.latitude) == 17.49
