"""Everything an intern can enter reaches the admin review view; the intern hears back on the founder's decisions."""
from datetime import datetime, timedelta, timezone

from tests.test_acquisition_api import A, ADM, H, _save, _setup, _ws

FUTURE = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()


async def test_every_intern_field_reaches_admin(db_session, async_client):
    admin, intern, _o, (c,) = await _setup(db_session, async_client)
    ver = (await _ws(async_client, c, intern))["record"]["draftVersion"]
    patch = {
        "profile": {"name": "Pixel Den", "addressLine1": "Plot 4, Main Rd", "area": "Kompally", "city": "Hyderabad", "state": "Telangana",
                    "pincode": "500014", "googleMapsUrl": "https://maps.app.goo.gl/xyz", "phone": "9876500001", "altPhone": "9876500002",
                    "whatsapp": "9876500003", "email": "den@cafe.in", "website": "pixelden.in", "instagram": "@Pixel.Den",
                    "openingTime": "10:00", "closingTime": "23:00", "weeklyOff": "Tuesday", "description": "Cosy den", "amenities": ["AC", "Parking"]},
        "setups": [{"key": "pc1", "kind": "pc", "name": "RTX 3060 PCs", "quantity": 10, "specs": {"gpu": "RTX 3060", "cpu": "i5", "ram": "16 GB"},
                    "refreshRateHz": 165, "screen": "27 inch", "games": ["Valorant", "GTA 5"], "premiumZone": True, "notes": "two near window",
                    "price": {"amount": 80, "unit": "per_setup_hour", "confirmed": True}, "packages": [{"minutes": 180, "amount": 200}]},
                   {"key": "ps1", "kind": "ps5", "name": "PS5", "quantity": 2, "controllers": 4, "playersPerSetup": 4, "isRoom": True,
                    "price": {"amount": 150, "unit": "per_setup_hour", "confirmed": False}}],
        "activities": [{"key": "a1", "taxonomyKey": "custom", "customName": "Snooker", "quantity": 1, "price": {"amount": 200, "unit": "per_hour"}}],
        "pricingExtras": {"weekend": "+20 Sat-Sun", "peak": "6-10 pm", "offPeak": "10-2 Rs60", "memberships": "999 for 15 hr",
                          "dayPass": "Rs499", "groupOffers": "5 friends 10% off", "taxesIncluded": "yes"},
        "ownerConfirmed": {"what": ["inventory", "pricing", "hours"]},
    }
    r = await _save(async_client, c, intern, ver, patch)
    assert r.status_code == 200, r.text
    r = await async_client.patch(f"{A}/cafes/{c.id}/internal", headers=H(intern), json={
        "leadOwnerName": "Ravi Kumar", "leadOwnerPhone": "9876500009", "leadIgFollowers": 2400, "leadNotes": "Owner busy evenings",
        "research": {"onboarding": {"wantsBookings": True, "ownerEmail": "ravi@gmail.com", "opsName": "Sai", "opsPhone": "9876500010"}},
        "ownerFeedbackAdd": {"tag": "low_weekday_footfall", "text": "Weekdays are empty"}})
    assert r.status_code == 200, r.text
    for body in [{"kind": "no_answer"}, {"kind": "call_back", "callbackAt": FUTURE, "note": "after 6"},
                 {"kind": "spoke_owner", "interest": "interested", "ownerName": "Ravi Kumar", "note": "likes the idea"}]:
        rr = await async_client.post(f"{A}/cafes/{c.id}/calls", json=body, headers=H(intern)); assert rr.status_code == 201, (body, rr.text)
    assert (await async_client.post(f"{A}/cafes/{c.id}/submit", headers=H(intern))).status_code == 200, "submit"

    # ---- what the admin's review page receives
    q = (await async_client.get(f"{ADM}/review", headers=H(admin, True))).json()["data"]["items"]
    assert str(c.id) in [i["id"] for i in q], "not in admin review queue"
    w = await _ws(async_client, c, admin)
    e, p = w["effective"], w["effective"]["profile"]
    got = {
        "name": p["name"], "address": p["addressLine1"], "area": p["area"], "pincode": p["pincode"], "maps": p["googleMapsUrl"],
        "phone": p["phone"], "altPhone": p.get("altPhone"), "whatsapp": p["whatsapp"], "cafeEmail": p.get("email"),
        "website": p.get("website"), "instagram": p.get("instagram"), "hours": (p["openingTime"], p["closingTime"]),
        "weeklyOff": p["weeklyOff"], "description": p["description"], "amenities": p["amenities"],
        "pcSpecs": e["setups"][0]["specs"], "refresh": e["setups"][0].get("refreshRateHz"), "screen": e["setups"][0].get("screen"),
        "games": e["setups"][0]["games"], "premium": e["setups"][0].get("premiumZone"), "setupNotes": e["setups"][0].get("notes"),
        "package": e["setups"][0]["packages"], "controllers": e["setups"][1].get("controllers"), "isRoom": e["setups"][1].get("isRoom"),
        "activity": (e["activities"][0]["customName"], e["activities"][0]["price"]),
        "pricingExtras": e["pricingExtras"], "ownerConfirmed": e["ownerConfirmed"],
        "owner": (w["internal"]["ownerName"], w["internal"]["ownerPhone"], w["internal"]["followers"], w["internal"]["notes"]),
        "onboarding": w["record"]["research"].get("onboarding"), "feedback": w["record"]["ownerFeedback"],
        "interest": w["record"]["interest"], "history": [(h["kind"], h["note"], h["meta"]) for h in w["history"]],
        "tasks": [(t["kind"], t["dueAt"]) for t in w["tasks"]], "reviewState": w["record"]["reviewState"],
    }
    missing = [k for k, v in got.items() if v in (None, "", [], {}, ())]
    assert not missing


async def test_intern_hears_back_on_decisions(db_session, async_client):
    from sqlalchemy import select
    from app.models.notification import Notification
    from tests.test_acquisition_api import _ready_cafe
    admin, intern, _o, cafes = await _setup(db_session, async_client, n=2)
    for c in cafes:
        await _ready_cafe(db_session, async_client, intern, c)
        assert (await async_client.post(f"{A}/cafes/{c.id}/submit", headers=H(intern))).status_code == 200
    c1, c2 = cafes
    r = await async_client.post(f"{ADM}/cafes/{c1.id}/request-changes", json={"notes": [{"field": "pricing", "message": "Add weekend price"}]}, headers=H(admin, True))
    assert r.status_code == 200
    assert (await async_client.post(f"{A}/cafes/{c1.id}/submit", headers=H(intern))).status_code == 200
    ver = (await _ws(async_client, c1, admin))["record"]["draftVersion"]
    assert (await async_client.post(f"{ADM}/cafes/{c1.id}/publish", json={"draftVersion": ver}, headers=H(admin, True))).status_code == 200
    assert (await async_client.post(f"{ADM}/cafes/{c2.id}/reject", json={"reason": "Closed down"}, headers=H(admin, True))).status_code == 200
    today = (await async_client.get(f"{A}/today", headers=H(intern))).json()["data"]
    res = {d["id"]: (d["result"], d["reason"]) for d in today["decisions"]}
    assert res == {str(c1.id): ("published", None), str(c2.id): ("rejected", "Closed down")}
    titles = (await db_session.execute(select(Notification.title).where(Notification.user_id == intern.id))).scalars().all()
    assert any(t.startswith("Fix needed") for t in titles) and any(t.startswith("Published") for t in titles) and any(t.startswith("Not published") for t in titles)
