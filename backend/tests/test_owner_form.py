"""Café details form: intern makes a private link, owner fills it without login, submit fills the DRAFT only."""
from sqlalchemy import select

from app.models.acquisition import AcquisitionRecord, AcquisitionTask
from app.models.hardware_tier import HardwareTier
from app.services.storage_service import build_public_url
from tests.test_acquisition_api import A, H, _fresh, _save, _setup, _ws

F = "/api/v1/owner-form"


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
    assert again["items"] == [{"kind": "ps5", "qty": 3, "price": None, "perPerson": False, "controllers": None, "games": []}]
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
    r = await async_client.post(f"{F}/{token}/submit", json={"answers": answers, "consent": True})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["skipped"] == []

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
    r = await async_client.post(f"{F}/{token}/submit", json={"answers": {"items": [{"kind": "pc", "qty": 0}, {"kind": "ps5", "qty": 3}]}, "consent": True})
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
    r = await async_client.post(f"{F}/{token}/submit", json={"answers": {"items": [{"kind": "ps5", "qty": 1}], "whatsapp": "98765"}, "consent": True})
    assert r.status_code == 422 and "WhatsApp number" in r.json()["error"]["message"]
