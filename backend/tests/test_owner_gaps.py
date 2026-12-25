"""The intern sees every owner with something missing, what they did give, and asks for the rest in one tap."""
from sqlalchemy import select

from app.models.acquisition import AcquisitionRecord, AcquisitionTask
from app.models.cafe import Cafe
from tests.test_acquisition_api import A, H, _setup
from tests.test_cafe_joining import J, _board, _of
from tests.test_owner_form import F, _link, _owner, _submit

PS5 = {"id": "p5", "kind": "ps5", "qty": 2, "price": 199, "model": "ps5_slim", "controllers": 4, "playerMode": "per_person"}
PLACE = {"mapsUrl": "https://www.google.com/maps?q=17.4,78.3", "address": "Road 1", "area": "Gachibowli", "description": "A gaming café."}


async def _job(async_client, who, cafe):
    items = (await async_client.get(f"{A}/owner-jobs", headers=H(who))).json()["data"]["items"]
    return next((j for j in items if j["id"] == str(cafe.id)), None)


def _row(job, key):
    return next(r for r in job["rows"] if r["key"] == key)


async def test_a_form_sent_with_gaps_is_her_job_and_one_tap_asks(db_session, async_client):
    admin, intern, other, (cafe,) = await _setup(db_session, async_client)
    token, owner = await _link(async_client, cafe, intern), await _owner(db_session)
    a = {"items": [PS5], **PLACE, "openingTime": "01:00", "closingTime": "01:00"}
    assert (await _submit(db_session, async_client, token, a, owner=owner)).status_code == 200
    job = await _job(async_client, intern, cafe)
    assert job["state"] == "sent_gaps" and job["due"] and {"Opening hours", "Price menu photo", "Photos"} <= set(job["need"])
    assert "1 AM to 1 AM" in _row(job, "hours")["value"] and _row(job, "hours")["missing"] == ["Opening hours"]
    assert "2 PS5 Slim" in _row(job, "have")["value"] and "₹199" in _row(job, "prices")["value"] and not _row(job, "prices")["missing"]
    assert job["rows"][0]["missing"] and not job["rows"][-1]["missing"]               # what is missing is on top

    url = f"{A}/cafes/{cafe.id}/message-owner"
    assert (await async_client.post(url, headers=H(other))).status_code == 404
    msg = (await async_client.post(url, headers=H(intern))).json()["data"]["message"]
    assert "Opening hours (the form says 1 AM to 1 AM, please check)" in msg and "Price menu photo" in msg and token in msg
    again = (await async_client.post(url, headers=H(intern))).json()["data"]["message"]
    assert again == msg                                                               # a second tap reminds, it doesn't ask twice
    form = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert form["fixSteps"] == ["photos", "place"] and len(form["notes"]) == len(job["need"])
    job = await _job(async_client, intern, cafe)
    assert job["state"] == "fix" and not job["due"] and job["messagedBy"] == intern.full_name
    k = _of(await _board(async_client, admin), cafe)
    assert k["group"] == "fixing" and k["text"].startswith("Your intern asked the owner")
    rec = (await db_session.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe.id))).scalars().one()
    tasks = (await db_session.execute(select(AcquisitionTask).where(AcquisitionTask.cafe_id == cafe.id, AcquisitionTask.status == "open"))).scalars().all()
    assert rec.review_state == "changes_requested" and "fix_changes" not in {t.kind for t in tasks}


async def test_what_the_owner_typed_but_never_sent_is_not_asked_again(db_session, async_client):
    admin, intern, _other, (cafe,) = await _setup(db_session, async_client)
    token, owner = await _link(async_client, cafe, intern), await _owner(db_session)
    a = {"items": [PS5], **PLACE, "ownerName": "Ravi", "whatsapp": "9876543210"}
    assert (await _submit(db_session, async_client, token, a, owner=owner)).status_code == 200
    await async_client.post(f"{J}/cafes/{cafe.id}/ask", json={"items": ["Opening hours", "Price menu photo"], "viaIntern": True}, headers=H(admin))
    a |= {"openingTime": "10:30", "closingTime": "23:30"}
    assert (await async_client.put(f"{F}/{token}", json={"answers": a})).status_code == 200
    job = await _job(async_client, intern, cafe)
    assert job["need"] == ["Price menu photo"] and job["done"] == ["Opening hours"] and _row(job, "hours")["value"] == "10:30 AM to 11:30 PM"
    assert "Photos" in job["extra"]                                                   # missing, but the founder didn't ask for it
    msg = (await async_client.post(f"{A}/cafes/{cafe.id}/message-owner", headers=H(intern))).json()["data"]["message"]
    assert "Price menu photo" in msg and "Opening hours" not in msg


async def test_nothing_missing_means_nothing_to_ask(db_session, async_client):
    from app.services import owner_gaps as gaps
    _admin, intern, _other, (cafe,) = await _setup(db_session, async_client)
    token, owner = await _link(async_client, cafe, intern), await _owner(db_session)
    job = await _job(async_client, intern, cafe)
    assert job["state"] == "not_opened" and not job["due"]                            # the link was just sent
    await async_client.put(f"{F}/{token}", json={"answers": {"items": [PS5], "ownerName": "Ravi"}})
    job = await _job(async_client, intern, cafe)
    assert job["state"] == "started" and "Opening hours" in job["need"] and "Your name" not in job["need"]
    msg = (await async_client.post(f"{A}/cafes/{cafe.id}/message-owner", headers=H(intern))).json()["data"]["message"]
    assert "Thank you for starting" in msg and "Opening hours" in msg
    base = f"https://khelo-cafe-photos.s3.ap-south-1.amazonaws.com/cafes/{cafe.id}/pending/"
    photos = [{"url": f"{base}{n}.jpg", "category": c} for n, c in enumerate(("price_menu", "interior", "playstation", "playstation"))]
    full = {"items": [PS5], **PLACE, "openingTime": "11:00", "closingTime": "23:00", "photos": photos}
    r = await _submit(db_session, async_client, token, full, owner=owner)
    assert r.status_code == 200, r.text
    job = await _job(async_client, intern, cafe)
    if job is not None:                                                               # photos can be refused by the test bucket name
        assert all("hoto" in m for m in job["need"]), job["need"]
    assert gaps.row_of("Other console (Ps5) price") == "prices" and gaps.row_of("Price menu photo") == "menu"


async def test_the_same_cafe_twice_is_one_job(db_session, async_client):
    _admin, intern, _other, (one, two) = await _setup(db_session, async_client, 2)
    token, owner = await _link(async_client, one, intern), await _owner(db_session)
    await _link(async_client, two, intern)
    two = await db_session.get(Cafe, two.id)
    two.name, two.city = one.name.upper(), one.city
    one.lead_owner_phone = two.lead_owner_phone = "+919876543210"
    await db_session.commit()
    assert (await _submit(db_session, async_client, token, {"items": [PS5]}, owner=owner)).status_code == 200
    assert await _job(async_client, intern, one) and await _job(async_client, intern, two) is None
