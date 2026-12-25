"""Live PC status from CafeSynk: who may see it, what is counted, and how failures look."""
from datetime import time, timedelta
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.payout_encryption import encrypt_bank_account_number as encrypt_secret
from app.core.time import now_ist
from app.main import app
from app.models.cafe import Cafe, VerificationStatus
from app.models.cafe_integration import CafeIntegration
from app.models.hardware_tier import HardwareTier
from app.services import cafesynk_client, pc_status
from tests.conftest import TestAsyncSessionLocal, auth_headers, create_test_user

PCS = [{"number": 2, "free": False}, {"number": 1, "free": True}, {"number": 27, "free": True}]


async def _setup(connected=True, **cafe_fields):
    async with TestAsyncSessionLocal() as db:
        owner = await create_test_user(db)
        user = await create_test_user(db)
        cafe = Cafe(id=uuid4(), owner_id=owner.id, name="Synk Cafe", slug=f"synk-{uuid4().hex[:8]}",
                    address_line1="1 Road", city="Hyderabad", state="Telangana",
                    pincode="500032", phone_number="9999999999", verification_status=VerificationStatus.VERIFIED, **cafe_fields)
        db.add(cafe)
        tier = HardwareTier(id=uuid4(), cafe_id=cafe.id, name="PC", price_per_hour=199, total_seats=42)
        db.add(tier)
        if connected:
            db.add(CafeIntegration(cafe_id=cafe.id, base_url="https://demo.cafesynk.com",
                                   api_key_encrypted=encrypt_secret("khl_test"), tier_id=tier.id))
        await db.commit()
        return cafe, tier, user


def _client():
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


def _fake(monkeypatch, result=PCS, error=None):
    calls = []

    async def fake(base_url, api_key):
        calls.append((base_url, api_key))
        if error:
            raise error
        return [dict(p) for p in result]

    monkeypatch.setattr(cafesynk_client, "get_pc_availability", fake)
    pc_status._recent.clear()
    return calls


@pytest.mark.asyncio
async def test_logged_out_is_refused_without_calling_cafesynk(monkeypatch):
    calls = _fake(monkeypatch)
    cafe, _, _ = await _setup()
    async with _client() as c:
        res = await c.get(f"/api/v1/cafes/{cafe.id}/pc-status")
    assert res.status_code == 401
    assert calls == []


@pytest.mark.asyncio
async def test_counts_free_pcs_and_keeps_the_key_private(monkeypatch):
    calls = _fake(monkeypatch)
    cafe, tier, user = await _setup()
    async with _client() as c:
        res = await c.get(f"/api/v1/cafes/{cafe.id}/pc-status", headers=auth_headers(user))
        detail = await c.get(f"/api/v1/cafes/{cafe.id}")
    data = res.json()["data"]
    assert (data["status"], data["free"], data["total"]) == ("ok", 2, 3)
    assert [p["number"] for p in data["pcs"]] == [1, 2, 27]
    assert res.headers["cache-control"] == "no-store"
    assert calls == [("https://demo.cafesynk.com", "khl_test")]
    assert detail.json()["data"]["cafe"]["livePcTierId"] == str(tier.id)
    assert "khl_test" not in res.text + detail.text


@pytest.mark.asyncio
async def test_failure_is_unavailable_not_zero(monkeypatch):
    _fake(monkeypatch, error=cafesynk_client.CafeSynkError("HTTP 500"))
    cafe, _, user = await _setup()
    async with _client() as c:
        data = (await c.get(f"/api/v1/cafes/{cafe.id}/pc-status", headers=auth_headers(user))).json()["data"]
    assert (data["status"], data["free"]) == ("unavailable", None)


@pytest.mark.asyncio
async def test_closed_cafe_is_not_called(monkeypatch):
    calls = _fake(monkeypatch)
    soon = (now_ist() + timedelta(hours=2)).time().replace(tzinfo=None, second=0, microsecond=0)
    later = time((soon.hour + 1) % 24, soon.minute)
    cafe, _, user = await _setup(opening_time=soon, closing_time=later)
    async with _client() as c:
        data = (await c.get(f"/api/v1/cafes/{cafe.id}/pc-status", headers=auth_headers(user))).json()["data"]
    assert data["status"] == "closed"
    assert calls == []


@pytest.mark.asyncio
async def test_unconnected_cafe_has_no_status(monkeypatch):
    _fake(monkeypatch)
    cafe, _, user = await _setup(connected=False)
    async with _client() as c:
        res = await c.get(f"/api/v1/cafes/{cafe.id}/pc-status", headers=auth_headers(user))
        detail = await c.get(f"/api/v1/cafes/{cafe.id}")
    assert res.status_code == 404
    assert detail.json()["data"]["cafe"]["livePcTierId"] is None


@pytest.mark.asyncio
async def test_one_user_cannot_hammer_refresh(monkeypatch):
    calls = _fake(monkeypatch)
    cafe, _, user = await _setup()
    async with _client() as c:
        for _ in range(pc_status.MAX_CALLS_PER_MINUTE + 3):
            await c.get(f"/api/v1/cafes/{cafe.id}/pc-status", headers=auth_headers(user))
    assert len(calls) == pc_status.MAX_CALLS_PER_MINUTE


def test_key_is_only_sent_to_cafesynk():
    assert cafesynk_client.check_base_url("https://x.cafesynk.com/v1") == "https://x.cafesynk.com"
    for bad in ("http://x.cafesynk.com", "https://evil.com", "https://cafesynk.com.evil.com"):
        with pytest.raises(cafesynk_client.CafeSynkError):
            cafesynk_client.check_base_url(bad)
