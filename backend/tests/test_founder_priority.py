"""The founder's High priority list: what to ask, the exact message, ticks that stay, and it leaves once finished."""
from sqlalchemy import select

from app.models.acquisition import AcquisitionRecord
from app.models.notification import Notification
from app.services import founder_priority as pri
from tests.test_acquisition_api import A, H, _setup
from tests.test_owner_form import _link


async def _jobs(async_client, who):
    return (await async_client.get(f"{A}/owner-jobs", headers=H(who))).json()["data"]


async def _rec(db, cafe):
    return (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe.id).execution_options(populate_existing=True))).scalars().one()


async def test_priority_message_ticks_and_finish(db_session, async_client):
    admin, intern, other, (cafe, plain) = await _setup(db_session, async_client, 2)
    rec = await _rec(db_session, cafe)
    pri.set_ask(rec, "They need the new form.", ["Hours", "Price card"], "Hi, fill this: {link}")
    await db_session.commit()
    items = (await _jobs(async_client, intern))["items"]
    assert [j["id"] for j in items] == [str(cafe.id)] and items[0]["priority"]["ask"] == ["Hours", "Price card"]
    msg = (await async_client.post(f"{A}/cafes/{cafe.id}/message-owner", headers=H(intern))).json()["data"]
    assert msg["message"] == f"Hi, fill this: {msg['url']}"

    url = f"{A}/cafes/{cafe.id}/priority"
    assert (await async_client.put(url, json={"got": [0]}, headers=H(other))).status_code == 404
    assert (await async_client.put(url, json={"got": [0, 9], "note": "11 to 11"}, headers=H(intern))).json()["data"]["got"] == [0]
    p = (await _jobs(async_client, intern))["items"][0]["priority"]
    assert p["got"] == [0] and p["note"] == "11 to 11"
    assert (await async_client.put(url, json={"got": [0, 1], "note": "11 to 11", "done": True}, headers=H(intern))).status_code == 200
    assert all(not j["priority"] for j in (await _jobs(async_client, intern))["items"])
    assert (await async_client.put(url, json={"got": []}, headers=H(intern))).status_code == 404
    told = (await db_session.execute(select(Notification).where(Notification.user_id == admin.id))).scalars().all()
    assert any("all answers are in" in n.title and "11 to 11" in n.message for n in told)


async def test_done_needs_every_tick_and_hold_hides_the_cafe(db_session, async_client):
    _admin, intern, _other, (cafe, held) = await _setup(db_session, async_client, 2)
    pri.set_ask(await _rec(db_session, cafe), "Why", ["A", "B"], "Hi")
    r = await _rec(db_session, held)
    r.interest = "interested"
    pri.set_hold(r, "No price card yet.")
    await db_session.commit()
    res = await async_client.put(f"{A}/cafes/{cafe.id}/priority", json={"got": [1], "done": True}, headers=H(intern))
    assert res.status_code >= 400
    d = await _jobs(async_client, intern)
    assert [j["id"] for j in d["items"]] == [str(cafe.id)] and d["items"][0]["priority"]["got"] == []
    assert [(h["id"], h["why"]) for h in d["onHold"]] == [(str(held.id), "No price card yet.")]


async def test_said_yes_got_the_form_never_sent_it_is_a_call(db_session, async_client):
    _admin, intern, _other, (yes, unsure) = await _setup(db_session, async_client, 2)
    (await _rec(db_session, yes)).interest = "interested"
    await db_session.commit()
    for c in (yes, unsure):
        await _link(async_client, c, intern)
    jobs = {j["id"]: j for j in (await _jobs(async_client, intern))["items"]}
    assert jobs[str(yes.id)]["callNow"] and jobs[str(yes.id)]["sentAt"]
    assert not jobs[str(unsure.id)]["callNow"]


async def test_the_list_keeps_the_founders_order(db_session, async_client):
    _admin, intern, _other, cafes = await _setup(db_session, async_client, 3)
    for c in reversed(cafes):
        pri.set_ask(await _rec(db_session, c), "Why", ["A"], "Hi")
    await db_session.commit()
    assert [j["id"] for j in (await _jobs(async_client, intern))["items"]] == [str(c.id) for c in reversed(cafes)]


async def test_the_founder_can_add_a_cafe_nobody_has_spoken_to(db_session, async_client):
    _admin, intern, _other, (cafe,) = await _setup(db_session, async_client)
    await _link(async_client, cafe, intern)
    pri.set_call(await _rec(db_session, cafe))
    await db_session.commit()
    j = (await _jobs(async_client, intern))["items"][0]
    assert j["callNow"] and not j["saidYes"]
    (await _rec(db_session, cafe)).interest = "not_interested"          # they said no on the call: off the list
    await db_session.commit()
    assert (await _jobs(async_client, intern))["items"] == []
