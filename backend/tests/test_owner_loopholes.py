"""Owner onboarding, the ways it could go wrong: false fixes, the wrong owner, old links, silence, going live early."""
from datetime import datetime, timedelta, timezone

import pytest

from app.models.user import User, UserRole
from app.services import owner_reminders
from app.services.storage_service import build_public_url
from tests.test_acquisition_api import A, ADM, H, _fresh, _setup, _ws
from tests.test_owner_form import F, _link, _owner, _submit
from tests.test_owner_onboarding import APPLY, _applied_and_sent, _notes, _rec

PS5 = {"items": [{"id": "p5", "kind": "ps5", "qty": 2, "price": 150}]}


async def _ask(async_client, admin, cafe, *messages, field="general"):
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/request-changes", headers=H(admin, True), json={"notes": [{"field": field, "message": m} for m in messages]})
    assert r.status_code == 200, r.text


async def _mine(async_client, owner):
    return (await async_client.get(f"{APPLY}/mine", headers=H(owner))).json()["data"]


async def _publish(async_client, admin, cafe, **body):
    ver = (await _ws(async_client, cafe, admin))["record"]["draftVersion"]
    return await async_client.post(f"{ADM}/cafes/{cafe.id}/publish", json={"draftVersion": ver, **body}, headers=H(admin, True))


async def _placeholder(db_session, cafe):
    p = await db_session.get(User, cafe.owner_id)
    p.email = f"{cafe.id.hex[:8]}@khel-o.com"
    await db_session.commit()
    return p


# ------------------------------------------------------------------ "fixed" means fixed
async def test_owner_sees_the_same_step_everywhere_until_it_is_really_fixed(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    m = await _mine(async_client, owner)
    assert m["phase"] == "checking" and m["fixes"] == []
    await _ask(async_client, admin, cafe, "Please add: Price menu photo", "Please add: About your café")
    m = await _mine(async_client, owner)
    assert m["phase"] == "fix" and m["fixCount"] == 2 and m["askedAt"]

    menu = {"url": build_public_url(f"cafes/{cafe.id}/pending/menu.jpg"), "category": "price_menu"}
    r = await _submit(db_session, async_client, token, {**PS5, "photos": [menu]}, owner=owner)
    left = r.json()["error"]
    assert r.status_code == 422 and left["code"] == "FIXES_LEFT" and [x["message"] for x in left["details"]] == ["Please add: About your café"]
    assert (await _mine(async_client, owner))["phase"] == "fix"                       # still theirs to do
    kept = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert kept["answers"]["photos"] == [menu]                                        # and what they did add is kept

    r = await _submit(db_session, async_client, token, {**PS5, "photos": [menu], "description": "Two PS5s and a snack bar"}, owner=owner)
    assert r.status_code == 200, r.text
    m = await _mine(async_client, owner)
    assert m["phase"] == "checking_fixes" and m["fixes"] == [] and m["unsent"] is False
    form = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert form["notes"] == [] and form["fixesSent"] is True                          # nothing keeps asking them after they sent it
    await async_client.put(f"{F}/{token}", json={"answers": {**PS5, "description": "Edited after sending"}})
    assert (await _mine(async_client, owner))["unsent"] is True


async def test_the_fix_check_runs_before_asking_to_sign_in(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await _ask(async_client, admin, cafe, "PS5 price looks too low", field="pricing")
    body = lambda price: {"answers": {"ownerName": "Ravi", "whatsapp": "9876543210", "items": [{"id": "other", "kind": "ps5", "qty": 2, "price": price}]}, "consent": True}
    r = await async_client.post(f"{F}/{token}/submit", json=body(150))
    assert r.json()["error"]["code"] == "FIXES_LEFT"                                  # a new row id alone is not a change
    r = await async_client.post(f"{F}/{token}/submit", json=body(180))
    assert r.json()["error"]["code"] == "SIGN_IN_TO_SUBMIT"


# ------------------------------------------------------------------ who gets the café
async def test_the_founder_has_to_name_the_real_owner(db_session, async_client):
    admin, intern, first, cafe, token = await _applied_and_sent(db_session, async_client)
    await _placeholder(db_session, cafe)
    real = await _owner(db_session)
    assert (await _submit(db_session, async_client, token, PS5, owner=real)).json()["data"]["secondPerson"] is True
    assert (await _ws(async_client, cafe, admin))["owner"]["otherSubmitters"] == [real.email]

    assert (await _publish(async_client, admin, cafe)).json()["error"]["code"] == "CONFIRM_OWNER"
    assert (await _publish(async_client, admin, cafe, ownerEmail="stranger@example.com")).json()["error"]["code"] == "OWNER_CHANGED"
    assert (await _rec(db_session, cafe.id)).review_state != "published"
    r = await _publish(async_client, admin, cafe, ownerEmail=real.email)
    assert r.status_code == 200 and r.json()["data"]["ownerEmail"] == real.email
    assert (await _fresh(db_session, cafe.id)).owner_id == real.id
    assert (await _mine(async_client, real))["phase"] == "approved" and await _mine(async_client, first) is None


async def test_wrong_person_is_taken_off_and_the_real_owner_gets_it(db_session, async_client):
    admin, intern, wrong, cafe, token = await _applied_and_sent(db_session, async_client)
    placeholder = await _placeholder(db_session, cafe)
    assert (await _publish(async_client, admin, cafe, ownerEmail=wrong.email)).status_code == 200
    assert (await async_client.post(f"{ADM}/cafes/{cafe.id}/take-back", headers=H(admin, True))).status_code == 200
    assert (await _fresh(db_session, cafe.id)).owner_id == placeholder.id
    assert await _mine(async_client, wrong) is None

    form = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert form["canClaim"] is True
    assert (await async_client.post(f"{F}/{token}/claim")).status_code in (401, 403)
    assert (await async_client.post(f"{F}/{token}/claim", headers=H(intern))).json()["error"]["code"] == "STAFF_CANT_CLAIM"
    real, late = await _owner(db_session), await _owner(db_session)
    assert (await async_client.post(f"{F}/{token}/claim", headers=H(real))).status_code == 200
    # the real owner may well be the second to ask: they are listed too, and the founder picks
    assert (await async_client.post(f"{F}/{token}/claim", headers=H(late))).status_code == 200
    assert set((await _ws(async_client, cafe, admin))["owner"]["otherSubmitters"]) == {wrong.email, late.email}
    card = next(c for c in (await async_client.get(f"{ADM}/joining", headers=H(admin))).json()["data"]["cards"] if c["cafeId"] == str(cafe.id))
    assert "asked for their café dashboard" in card["text"]

    give = lambda who: async_client.post(f"{ADM}/cafes/{cafe.id}/give-dashboard", json={"ownerEmail": who}, headers=H(admin, True))
    assert (await async_client.post(f"{ADM}/cafes/{cafe.id}/give-dashboard", json={"ownerEmail": real.email}, headers=H(intern))).status_code == 403
    assert (await give("stranger@example.com")).json()["error"]["code"] == "OWNER_CHANGED"
    assert (await give(real.email)).status_code == 200
    assert (await _fresh(db_session, cafe.id)).owner_id == real.id
    assert (await give(wrong.email)).json()["error"]["code"] == "HAS_OWNER"
    assert any("dashboard is ready" in n.title for n in await _notes(db_session, real.id))


async def test_a_real_owners_cafe_can_never_be_claimed_from_a_link(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)      # its login is not a KHEL-O placeholder
    assert (await _publish(async_client, admin, cafe, handOver=False)).status_code == 200
    rec = await _rec(db_session, cafe.id)
    rec.claimant_user_id = None
    await db_session.commit()
    assert (await async_client.get(f"{F}/{token}")).json()["data"]["canClaim"] is False
    assert (await async_client.post(f"{F}/{token}/claim", headers=H(await _owner(db_session)))).status_code == 409


# ------------------------------------------------------------------ old links
async def test_the_form_closes_once_the_owner_runs_the_cafe(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await _placeholder(db_session, cafe)
    assert (await _publish(async_client, admin, cafe, ownerEmail=owner.email)).status_code == 200
    before = (await _rec(db_session, cafe.id)).draft_version
    for r in (await _submit(db_session, async_client, token, PS5, owner=owner), await async_client.put(f"{F}/{token}", json={"answers": PS5}),
              await async_client.post(f"{F}/{token}/photos/presign", json={"contentType": "image/jpeg"})):
        assert r.status_code == 409 and r.json()["error"]["code"] == "FORM_CLOSED"
    rec = await _rec(db_session, cafe.id)
    assert rec.review_state == "published" and rec.draft_version == before
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/request-changes", headers=H(admin, True), json={"notes": [{"field": "general", "message": "More photos"}]})
    assert r.json()["error"]["code"] == "CAFE_RUNS_ITSELF"
    assert (await async_client.get(f"{F}/{token}")).status_code == 200                # the link still opens, to say where to go


async def test_a_rejected_cafe_cannot_send_itself_back_but_the_founder_can_reopen_it(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await async_client.post(f"{ADM}/cafes/{cafe.id}/reject", json={"reason": "Photos are not of this café", "notInterested": False}, headers=H(admin, True))
    assert (await _submit(db_session, async_client, token, PS5, owner=owner)).json()["error"]["code"] == "FORM_REJECTED"
    m = await _mine(async_client, owner)
    assert m["phase"] == "rejected" and "Photos are not" in m["reason"]
    await _ask(async_client, admin, cafe, "Send real photos of your café")
    assert (await _mine(async_client, owner))["phase"] == "fix"


async def test_owner_cannot_open_bookings_before_khelo_does(db_session, async_client, monkeypatch):
    from app.services import owner_form as of, waitlist_mailer
    monkeypatch.setattr(waitlist_mailer, "schedule_launch_notifications", lambda cafe_id: None)       # a background job; its owner message is checked below
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await _placeholder(db_session, cafe)
    assert (await _publish(async_client, admin, cafe, ownerEmail=owner.email)).status_code == 200
    r = await async_client.post("/api/v1/owner/cafe/claim", headers=H(owner))
    assert r.status_code == 403 and r.json()["error"]["code"] == "KHELO_GOES_LIVE", r.text
    assert (await _fresh(db_session, cafe.id)).is_lead_listing is True
    st = (await async_client.get("/api/v1/owner/status", headers=H(owner))).json()["data"]
    assert st["cafe"]["isLeadListing"] is True
    assert (await async_client.patch(f"/api/v1/admin/cafes/{cafe.id}/go-live", headers=H(admin, True))).status_code == 200
    assert (await _mine(async_client, owner))["phase"] == "live"
    assert await of.ask_maps_website(db_session, await _fresh(db_session, cafe.id)) is True
    assert any("is live on KHEL-O" in n.title and "Players can book you now" in n.message for n in await _notes(db_session, owner.id))


# ------------------------------------------------------------------ nobody is forgotten, nobody is spammed
@pytest.fixture
def mail(monkeypatch):
    sent = []

    async def send(self, to, subject, body, ref):
        sent.append((to, subject, body))
        return True
    from app.services.notification_service import NotificationService
    monkeypatch.setattr(NotificationService, "_send_resend_email", send)
    return sent


async def test_reminders_day_1_and_3_then_the_founder_and_never_twice(db_session, async_client, mail):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    owner.email = f"ravi.{owner.id.hex[:6]}@gmail.com"
    await db_session.commit()
    await _ask(async_client, admin, cafe, "Please add: Price menu photo")
    assert [m[0] for m in mail] == [owner.email] and "Price menu photo" in mail[0][2]         # no alerts on their phone, so an email
    noon = datetime.now(timezone.utc).replace(hour=6, minute=30)                              # 12:00 in India
    rec = await _rec(db_session, cafe.id)
    rec.review_notes = [{**n, "at": noon.isoformat()} for n in rec.review_notes]              # asked at noon, whatever time the tests run
    await db_session.commit()

    async def at(days):
        return await owner_reminders.run(db_session, noon + timedelta(days=days))
    mine = lambda: _notes(db_session, owner.id)
    late = lambda ns: [n for n in ns if n.title == f"Call the owner: {cafe.name}"]
    assert (await owner_reminders.run(db_session, noon.replace(hour=20) + timedelta(days=2)))["owner"] == 0        # 1:30 at night
    assert (await at(1))["owner"] >= 1 and len([n for n in await mine() if "almost on KHEL-O" in n.title]) == 1
    await at(2)
    assert len([n for n in await mine() if "almost on KHEL-O" in n.title]) == 1
    await at(3)
    assert len([n for n in await mine() if "almost on KHEL-O" in n.title]) == 2 and not late(await _notes(db_session, admin.id))
    await at(4)
    await at(8)
    assert len([n for n in await mine() if "almost on KHEL-O" in n.title]) == 2
    assert len(late(await _notes(db_session, admin.id))) == 1
    assert len([m for m in mail if m[0] == owner.email]) == 3

    menu = {"url": build_public_url(f"cafes/{cafe.id}/pending/menu.jpg"), "category": "price_menu"}
    assert (await _submit(db_session, async_client, token, {**PS5, "photos": [menu]}, owner=owner)).status_code == 200
    n = len(await mine())
    await at(12)
    assert len(await mine()) == n                                                             # they did it: no more reminders


async def test_someone_who_started_and_left_gets_one_reminder(db_session, async_client, mail):
    owner = await _owner(db_session)
    await async_client.post(APPLY, json={"cafeName": "Half Done Arena", "city": "Hyderabad"}, headers=H(owner))
    noon = datetime.now(timezone.utc).replace(hour=6, minute=30)
    for d in (2, 3, 4):
        await owner_reminders.run(db_session, noon + timedelta(days=d))
    assert len([n for n in await _notes(db_session, owner.id) if n.title.startswith("Finish")]) == 1


# ------------------------------------------------------------------ found by the independent review
async def _self_apply(async_client, user, cafe):
    return await async_client.post(APPLY, json={"cafeName": cafe.name, "city": cafe.city}, headers=H(user))


async def test_typing_a_cafes_name_never_opens_someone_elses_form(db_session, async_client):
    admin, intern, _, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    await async_client.put(f"{F}/{token}", json={"answers": {**PS5, "ownerName": "Ravi", "whatsapp": "9876543210"}})      # the owner, not signed in yet
    stranger, ravi = await _owner(db_session), await _owner(db_session)
    r = await _self_apply(async_client, stranger, cafe)
    assert r.status_code == 409 and r.json()["error"]["code"] == "FORM_STARTED" and token not in r.text and "9876543210" not in r.text
    rec = await _rec(db_session, cafe.id)
    assert rec.claimant_user_id is None and rec.research["ownerForm"]["otherSubmitters"] == [stranger.email]
    assert any(cafe.name in n.title and stranger.email in n.message for n in await _notes(db_session, admin.id))
    assert (await _submit(db_session, async_client, token, PS5, owner=ravi)).json()["data"]["claimed"] is True


async def test_applying_for_a_published_cafe_reaches_the_founder(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await _placeholder(db_session, cafe)
    assert (await _publish(async_client, admin, cafe, handOver=False)).status_code == 200
    second = await _owner(db_session)
    assert (await _self_apply(async_client, second, cafe)).json()["error"]["code"] == "ALREADY_CLAIMED"
    card = next(c for c in (await async_client.get(f"{ADM}/joining", headers=H(admin))).json()["data"]["cards"] if c["cafeId"] == str(cafe.id))
    assert "asked for their café dashboard" in card["text"]
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/give-dashboard", json={"ownerEmail": second.email}, headers=H(admin, True))
    assert r.status_code == 200 and (await _fresh(db_session, cafe.id)).owner_id == second.id


async def test_a_fix_typed_before_the_request_still_counts(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    form = (await async_client.get(f"{F}/{token}")).json()["data"]["answers"]
    cheaper = {**form, "items": [{**i, "price": 111} for i in form["items"]]}
    await async_client.put(f"{F}/{token}", json={"answers": cheaper})                         # changed, not sent
    await _ask(async_client, admin, cafe, "PS5 price should be 111", field="pricing")
    r = await _submit(db_session, async_client, token, {"items": cheaper["items"]}, owner=owner)
    assert r.status_code == 200, r.text


def test_naming_a_setup_is_not_pricing_it():
    from types import SimpleNamespace
    from app.services import owner_form as of
    rec = SimpleNamespace(review_state="changes_requested", review_notes=[{"id": "1", "field": "pricing", "message": "Please add: PlayStation 5 price", "resolved": False}])
    left = lambda was, still: of.not_fixed(rec, None, {}, set(was), set(still), {})
    assert left(["PlayStation 5 price"], ["PlayStation 5 (Sofa) price"])
    assert not left(["PlayStation 5 price"], [])
    assert not left(["PlayStation 5 price", "PlayStation 5 (Pro) price"], ["PlayStation 5 (Pro) price"])


async def test_reopening_a_not_interested_cafe_puts_it_back_on_the_board(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await async_client.post(f"{ADM}/cafes/{cafe.id}/reject", json={"reason": "Not interested now", "notInterested": True}, headers=H(admin, True))
    await _ask(async_client, admin, cafe, "Please add: Price menu photo")
    rec = await _rec(db_session, cafe.id)
    assert rec.interest == "interested" and rec.rejection_reason is None
    assert any(c["cafeId"] == str(cafe.id) for c in (await async_client.get(f"{ADM}/joining", headers=H(admin))).json()["data"]["cards"])


async def test_nobody_can_reject_or_overwrite_a_cafe_its_owner_runs(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await _placeholder(db_session, cafe)
    assert (await _publish(async_client, admin, cafe, ownerEmail=owner.email)).status_code == 200
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/reject", json={"reason": "Stale page", "notInterested": False}, headers=H(admin, True))
    assert r.json()["error"]["code"] == "CAFE_RUNS_ITSELF"
    ver = (await _ws(async_client, cafe, admin))["record"]["draftVersion"]
    for who in (intern, admin):
        r = await async_client.patch(f"{A}/cafes/{cafe.id}/draft", json={"draftVersion": ver, "patch": {"profile": {"description": "Overwritten"}}}, headers=H(who, who is admin))
        assert r.status_code == 403, r.text
    assert (await _rec(db_session, cafe.id)).review_state == "published"


async def test_undoing_a_call_keeps_what_the_owner_sent_meanwhile(db_session, async_client):
    admin, intern, _, (cafe,) = await _setup(db_session, async_client)
    token = await _link(async_client, cafe, intern)
    log = (await async_client.post(f"{A}/cafes/{cafe.id}/calls", json={"kind": "no_answer"}, headers=H(intern))).json()["data"]
    log_id = log["logId"]
    owner = await _owner(db_session)
    assert (await _submit(db_session, async_client, token, PS5, owner=owner)).status_code == 200
    assert (await async_client.delete(f"{A}/calls/{log_id}", headers=H(intern))).status_code == 200
    assert (await _rec(db_session, cafe.id)).research["ownerForm"]["submittedAt"]
