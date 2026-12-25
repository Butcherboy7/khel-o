"""Cafés joining: one list, each café once, what is missing, and the next step."""
import uuid

from sqlalchemy import select

from app.models.acquisition import AcquisitionRecord
from app.models.cafe import Cafe, VerificationStatus
from app.models.owner_intro import OwnerIntro
from app.models.push_subscription import PushSubscription
from tests.test_acquisition_api import A, H, _setup
from tests.test_owner_form import F, _link, _owner, _submit

J = "/api/v1/admin/acquisition"


async def _board(async_client, admin):
    r = await async_client.get(f"{J}/joining", headers=H(admin))
    assert r.status_code == 200, r.text
    return r.json()["data"]


def _of(board, cafe):
    hit = [k for k in board["cards"] if k["cafeId"] == str(cafe.id)]
    assert len(hit) <= 1                                       # never the same café twice
    return hit[0] if hit else None


async def _alerts_on(db_session, user):
    db_session.add(PushSubscription(user_id=user.id, endpoint=f"https://push.test/{uuid.uuid4()}", p256dh_key="k", auth_key="a"))
    await db_session.commit()


async def test_a_cafe_moves_through_the_steps(db_session, async_client):
    admin, intern, _other, (cafe,) = await _setup(db_session, async_client)
    assert _of(await _board(async_client, admin), cafe) is None                    # not interested yet: not on the list
    rec = (await db_session.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe.id))).scalars().one()
    rec.interest, rec.stage = "maybe", "info_pending"                              # "call me tomorrow" is not a yes
    await db_session.commit()
    assert _of(await _board(async_client, admin), cafe) is None
    rec.interest = "interested"
    await db_session.commit()
    k = _of(await _board(async_client, admin), cafe)
    assert k["group"] == "send_form" and "nobody has sent" in k["text"]
    before = (await _board(async_client, admin))["needYou"]

    token = await _link(async_client, cafe, intern)
    k = _of(await _board(async_client, admin), cafe)
    assert k["group"] == "waiting" and "hasn't opened" in k["text"]
    assert (await _board(async_client, admin))["needYou"] == before - 1             # sending it clears it from your count
    await async_client.get(f"{F}/{token}")
    assert "opened the form" in _of(await _board(async_client, admin), cafe)["text"]

    owner = await _owner(db_session)
    assert (await _submit(db_session, async_client, token, {}, owner=owner)).status_code == 200
    k = _of(await _board(async_client, admin), cafe)
    assert k["group"] == "check" and k["signedIn"] and k["alertsOn"] is False
    assert "Photos" in k["nice"] and not any("spoken" in m for m in k["must"] + k["nice"])
    counts = (await async_client.get("/api/v1/admin/inbox/badges", headers=H(admin))).json()["data"]["counts"]
    assert counts["/admin/joining"] == (await _board(async_client, admin))["needYou"]
    assert "/admin/leads" not in counts and "/admin/verification-queue" not in counts


async def test_ask_for_what_is_missing(db_session, async_client):
    admin, intern, _other, (cafe,) = await _setup(db_session, async_client)
    token, owner = await _link(async_client, cafe, intern), await _owner(db_session)
    early = await async_client.post(f"{J}/cafes/{cafe.id}/ask", json={"items": ["Photos"]}, headers=H(admin))
    assert early.status_code == 422                                                # not our turn yet
    assert (await _submit(db_session, async_client, token, {}, owner=owner)).status_code == 200
    await _alerts_on(db_session, owner)
    r = await async_client.post(f"{J}/cafes/{cafe.id}/ask", json={"items": ["Opening hours", "Price menu photo"]}, headers=H(admin))
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert "Opening hours" in d["message"] and "Price menu photo" in d["message"] and token in d["message"] and d["pushed"] is True
    form = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert form["fixSteps"] == ["photos", "place"]                                 # the owner lands on the right screens
    k = _of(await _board(async_client, admin), cafe)
    assert k["group"] == "fixing" and len(k["must"]) == 2 and k["messagedBy"] == admin.full_name


async def test_everyone_is_told_the_same_exact_list(db_session, async_client):
    from app.models.notification import Notification
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token, owner = await _link(async_client, cafe, intern), await _owner(db_session)
    await _submit(db_session, async_client, token, {}, owner=owner)
    await _alerts_on(db_session, owner)
    early = await async_client.post(f"{A}/cafes/{cafe.id}/nudge", headers=H(intern))
    assert early.json()["error"]["code"] == "NOTHING_TO_NUDGE"                      # the owner did their part: nothing to nudge about
    await async_client.post(f"{J}/cafes/{cafe.id}/ask", json={"items": ["Opening hours"]}, headers=H(admin))

    async def got(user):
        rows = (await db_session.execute(select(Notification).where(Notification.user_id == user.id))).scalars().all()
        return " | ".join(f"{n.title} {n.message}" for n in rows)
    assert "Opening hours" in await got(owner) and "Opening hours" in await got(intern)
    fix_note = next(m for m in (await got(intern)).split(" | ") if m.startswith("Fix needed"))
    assert "Price menu photo" not in await got(owner) + fix_note                    # missing too, but it wasn't asked for
    mine = (await async_client.get("/api/v1/owner-apply/mine", headers=H(owner))).json()["data"]
    assert mine["fixes"] == ["Please add: Opening hours"]                           # what the owner's own screen shows
    row = next(c for c in (await async_client.get(f"{A}/today", headers=H(intern))).json()["data"]["changesRequested"] if c["id"] == str(cafe.id))
    assert row["notes"] == ["Opening hours"] and row["alertsOn"] is True

    r = await async_client.post(f"{A}/cafes/{cafe.id}/nudge", headers=H(intern))    # the intern's own reminder
    assert r.status_code == 200, r.text
    assert "almost on KHEL-O Still needed: Opening hours" in await got(owner)
    assert (await async_client.post(f"{A}/cafes/{cafe.id}/nudge", headers=H(other))).status_code == 404
    r = await async_client.post(f"{J}/cafes/{cafe.id}/nudge-intern", headers=H(admin))
    assert r.status_code == 200 and "Ask them for: Opening hours" in r.json()["data"]["text"]
    assert (await async_client.post(f"{J}/cafes/{cafe.id}/nudge-intern", headers=H(intern))).status_code == 403


async def test_nudge_needs_notifications_and_is_once_a_day(db_session, async_client):
    admin, intern, _other, (cafe,) = await _setup(db_session, async_client)
    url = f"{J}/cafes/{cafe.id}/nudge"
    r = await async_client.post(url, headers=H(admin))
    assert r.json()["error"]["code"] == "OWNER_NOT_SIGNED_IN"
    token, owner = await _link(async_client, cafe, intern), await _owner(db_session)
    await _submit(db_session, async_client, token, {}, owner=owner)
    assert (await async_client.post(url, headers=H(admin))).json()["error"]["code"] == "ALERTS_OFF"
    await _alerts_on(db_session, owner)
    await async_client.post(f"{J}/cafes/{cafe.id}/ask", json={"items": ["Photos"]}, headers=H(admin))
    from app.models.notification import Notification
    bells = lambda: db_session.execute(select(Notification).where(Notification.user_id == owner.id, Notification.dedupe_key.like("join-nudge%")))
    for _ in range(2):
        assert (await async_client.post(url, headers=H(admin))).status_code == 200
    assert len((await bells()).scalars().all()) == 1
    assert (await async_client.post(url, headers=H(intern))).status_code == 403


async def test_old_application_and_introduction_are_one_card(db_session, async_client):
    admin, _intern, _other, _ = await _setup(db_session, async_client)
    owner = await _owner(db_session)
    tag = uuid.uuid4().hex[:6]
    cafe = Cafe(id=uuid.uuid4(), owner_id=owner.id, name=f"Zolt{tag} Arena | Gaming Hub", address_line1="Road 1", city="Bengaluru", state="Karnataka", pincode="560001",
                phone_number="+919876543210", verification_status=VerificationStatus.PENDING, is_active=True, is_lead_listing=False)
    db_session.add(cafe)
    for name in (f"Zolt{tag} Arena", f"Lonely{tag} Cafe"):
        db_session.add(OwnerIntro(cafe_name=name, owner_name="Ravi", owner_phone="+919876500000", relation="regular", submitted_by_user_id=owner.id))
    await db_session.commit()
    b = await _board(async_client, admin)
    k = _of(b, cafe)
    assert k["kind"] == "application" and k["group"] == "check" and k["intro"]["ownerName"] == "Ravi"
    assert any("photos" in m.lower() for m in k["nice"]) and k["must"]             # says what the application lacks
    assert [x["group"] for x in b["cards"] if tag in x["name"]].count("intro") == 1   # only the café we don't have


async def test_founder_hands_it_to_the_intern_who_messages_the_owner(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token, owner = await _link(async_client, cafe, intern), await _owner(db_session)
    await _submit(db_session, async_client, token, {}, owner=owner)
    jobs = lambda who: async_client.get(f"{A}/owner-jobs", headers=H(who))
    job = next(j for j in (await jobs(intern)).json()["data"]["items"] if j["id"] == str(cafe.id))
    assert job["state"] == "sent_gaps" and "Opening hours" in job["need"]           # she sees the gaps without waiting for the founder
    r = await async_client.post(f"{J}/cafes/{cafe.id}/ask", json={"items": ["Opening hours"], "viaIntern": True}, headers=H(admin))
    assert r.status_code == 200, r.text
    k = _of(await _board(async_client, admin), cafe)
    assert k["group"] == "fixing" and k["messagedAt"] is None                       # asked, but nobody has messaged the owner yet
    job = next(j for j in (await jobs(intern)).json()["data"]["items"] if j["id"] == str(cafe.id))
    assert job["must"] == ["Opening hours"] and job["phone"] and job["messagedAt"] is None
    assert str(cafe.id) not in {j["id"] for j in (await jobs(other)).json()["data"]["items"]}
    r = await async_client.post(f"{A}/cafes/{cafe.id}/message-owner", headers=H(intern))
    assert r.status_code == 200 and "Opening hours" in r.json()["data"]["message"] and token in r.json()["data"]["message"]
    assert _of(await _board(async_client, admin), cafe)["messagedBy"] == intern.full_name   # the founder sees it was done
    assert (await async_client.post(f"{A}/cafes/{cafe.id}/message-owner", headers=H(other))).status_code == 404


async def test_a_cafe_with_no_intern_lands_on_the_list_of_whoever_it_is_sent_to(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    await _link(async_client, cafe, intern)
    rec = (await db_session.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe.id))).scalars().one()
    rec.assigned_to = None
    await db_session.commit()
    hand = lambda who, by: async_client.post(f"{J}/cafes/{cafe.id}/hand-to/{who.id}", headers=H(by))
    assert (await hand(other, other)).status_code == 403
    assert (await hand(admin, admin)).status_code == 404                            # not an intern
    assert (await hand(other, admin)).json()["data"]["internId"] == str(other.id)
    assert str(cafe.id) in {j["id"] for j in (await async_client.get(f"{A}/owner-jobs", headers=H(other))).json()["data"]["items"]}
    assert (await hand(intern, admin)).json()["data"]["internId"] == str(other.id)  # never taken from someone already on it


async def test_founder_saves_an_interns_number(db_session, async_client):
    admin, intern, _other, _ = await _setup(db_session, async_client)
    url = f"{J}/interns/{intern.id}/phone"
    assert (await async_client.put(url, json={"phone": "12345678"}, headers=H(admin))).status_code == 422
    assert (await async_client.put(url, json={"phone": "9876512345"}, headers=H(intern))).status_code == 403
    assert (await async_client.put(f"{J}/interns/{admin.id}/phone", json={"phone": "9876512345"}, headers=H(admin))).status_code == 404
    assert (await async_client.put(url, json={"phone": "98765 12345"}, headers=H(admin))).status_code == 200
    me = next(i for i in (await _board(async_client, admin))["interns"] if i["id"] == str(intern.id))
    assert me["phone"] == "+919876512345" and me["alertsOn"] is False


async def test_a_cafe_that_said_yes_and_applied_is_one_card(db_session, async_client):
    admin, _intern, _other, (lead,) = await _setup(db_session, async_client)
    rec = (await db_session.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == lead.id))).scalars().one()
    rec.interest = "interested"
    owner = await _owner(db_session)
    app = Cafe(id=uuid.uuid4(), owner_id=owner.id, name=lead.name.upper(), address_line1="Road 1", city=lead.city, state="Telangana", pincode="500001",
               phone_number="+919876543210", verification_status=VerificationStatus.PENDING, is_active=True, is_lead_listing=False)
    db_session.add(app)
    await db_session.commit()
    b = await _board(async_client, admin)
    assert _of(b, app)["group"] == "check" and _of(b, lead) is None


async def test_owner_who_filled_the_form_counts_as_contact():
    from app.services import acquisition_readiness as rd
    def spoke(research):
        return next(c for c in rd.evaluate({}, set(), {"research": research})["levels"]["basic"]["checks"] if c["key"] == "spoke")["ok"]
    assert spoke({"ownerForm": {"submittedAt": "2026-12-22T10:00:00+00:00"}}) and not spoke({"ownerForm": {"openedAt": "x"}}) and not spoke({})


async def test_founder_types_a_request_and_sees_what_the_owner_changed(db_session, async_client):
    admin, intern, _other, (cafe,) = await _setup(db_session, async_client)
    token, owner = await _link(async_client, cafe, intern), await _owner(db_session)
    ps5 = {"id": "p5", "kind": "ps5", "qty": 6, "price": 100, "model": "ps5_slim_digital", "name": "Sofa / recliner"}
    rig = {"id": "rg", "kind": "racing", "qty": 2, "price": 200}
    assert (await _submit(db_session, async_client, token, {"items": [ps5, rig]}, owner=owner)).status_code == 200
    k = _of(await _board(async_client, admin), cafe)
    assert k["setups"] == {"total": 8, "lines": ["6 PS5 Slim Digital (Sofa / recliner)", "2 Racing simulator"], "unsure": True}
    assert any("Racing simulators" in m for m in k["nice"]) and k["changes"] is None

    own = "How many consoles in total, with the racing seats?"
    ask = lambda **b: async_client.post(f"{J}/cafes/{cafe.id}/ask", json=b, headers=H(admin))
    assert (await ask(items=[], note="  ")).status_code == 422
    r = await ask(items=[], note=own)
    assert r.status_code == 200 and own in r.json()["data"]["message"]
    form = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert form["fixSteps"] == ["have"] and form["notes"][0]["message"] == own       # their words, not "Please add"
    assert form["answers"]["items"][0]["qty"] == 6                                   # and everything they filled is still there to edit
    assert (await ask(items=[], note="Send PS5 photos too")).status_code == 200      # one more thing while waiting
    assert len(_of(await _board(async_client, admin), cafe)["must"]) == 2

    ps5["qty"], rig["runsOn"] = 4, ["ps5", "junk"]
    form = (await async_client.get(f"{F}/{token}")).json()["data"]
    photo = next(n["id"] for n in form["notes"] if n["step"] == "photos")
    assert (await _submit(db_session, async_client, token, {"items": [ps5, rig]}, owner=owner, replies={photo: "Tomorrow, the lights are off"})).status_code == 200
    k = _of(await _board(async_client, admin), cafe)
    assert k["group"] == "check" and k["asked"] == [own, "Send PS5 photos too"] and k["setups"]["total"] == 4 and k["setups"]["unsure"] is False
    assert k["replies"] == [{"ask": "Send PS5 photos too", "reply": "Tomorrow, the lights are off"}]
    assert k["changes"][0]["before"].startswith("6 PS5 Slim Digital") and k["changes"][0]["after"].startswith("4 PS5 Slim Digital") and len(k["changes"]) == 2

    assert (await ask(items=["Opening hours"])).status_code == 200                   # a second round never repeats what they already did
    assert _of(await _board(async_client, admin), cafe)["must"] == ["Opening hours"]


def test_photos_are_asked_for_each_kind_they_have():
    from app.services.owner_form import missing
    a = {"items": [{"kind": k, "qty": 2, "price": 1} for k in ("pc", "ps5", "ps4", "racing")], "photos": [{"category": "interior"}, {"category": "pc"}]}
    out = missing(a)
    assert "PS5 and PS4 photos" in out and "Racing simulator photos" in out and "PC photos" not in out and "Photos" not in out
    assert "Photos" in missing({**a, "photos": []}) and "PS5 and PS4 photos" not in missing({**a, "photos": []})
