import uuid
import pytest
from httpx import AsyncClient, ASGITransport

from app.config import settings
from app.main import app
from app.models.owner_payout_account import OwnerPayoutAccount
from tests.conftest import auth_headers
from tests.test_owner_payout_destination_api import _make_owner_with_cafe


def _url(owner_id, name="qr.png"):
    return f"https://{settings.AWS_S3_BUCKET}.s3.{settings.AWS_REGION}.amazonaws.com/cafes/{owner_id}/{name}"


@pytest.mark.asyncio
async def test_owner_saves_and_clears_payment_qr(db_session):
    owner, _cafe = await _make_owner_with_cafe(db_session)
    db_session.add(OwnerPayoutAccount(owner_id=owner.id, upi_vpa="shop@okaxis"))
    await db_session.commit()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        h = auth_headers(owner, is_admin=False)
        ok = await client.put("/api/v1/owner/payouts/payout-qr", json={"url": _url(owner.id)}, headers=h)
        assert ok.status_code == 200 and ok.json()["data"]["paymentQrUrl"] == _url(owner.id)
        got = await client.get("/api/v1/owner/payouts/destination", headers=h)
        assert got.json()["data"]["destination"]["paymentQrUrl"] == _url(owner.id)
        # An image from someone else's folder, or from outside KHEL-O, is refused.
        assert (await client.put("/api/v1/owner/payouts/payout-qr", json={"url": _url(uuid.uuid4())}, headers=h)).status_code == 400
        assert (await client.put("/api/v1/owner/payouts/payout-qr", json={"url": "https://evil.example/qr.png"}, headers=h)).status_code == 400
        cleared = await client.put("/api/v1/owner/payouts/payout-qr", json={"url": None}, headers=h)
        assert cleared.json()["data"]["paymentQrUrl"] is None


@pytest.mark.asyncio
async def test_qr_needs_a_payout_account_first(db_session):
    owner, _cafe = await _make_owner_with_cafe(db_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.put("/api/v1/owner/payouts/payout-qr", json={"url": _url(owner.id)}, headers=auth_headers(owner, is_admin=False))
        assert r.status_code == 400


@pytest.mark.asyncio
async def test_list_your_cafe_form_payload_lands_as_pending_with_qr_and_mixed_setups():
    """The shareable /list-your-cafe form posts the onboarding payload: a console, a snooker table and a custom
    setup, plus the QR. It must land as a pending café, with the QR kept on the owner's payout account."""
    from sqlalchemy import select
    from app.core.security import create_access_token, get_password_hash
    from app.database import AsyncSessionLocal
    from app.models.cafe import Cafe, VerificationStatus
    from app.models.hardware_tier import HardwareTier
    from app.models.user import User, UserRole

    async with AsyncSessionLocal() as db:
        owner = User(id=uuid.uuid4(), email=f"lyc_{uuid.uuid4().hex[:6]}@test.com", password_hash=get_password_hash("password123"),
                     full_name="Form Owner", role=UserRole.GAMER, is_active=True)
        db.add(owner)
        await db.commit()
        headers = {"Authorization": f"Bearer {create_access_token(subject=str(owner.id), role=owner.role.value)}"}
        qr = _url(owner.id)
        body = {
            "name": "Form Café", "addressLine1": "5 Form Street", "city": "Hyderabad", "state": "Telangana", "pincode": "500001",
            "phoneNumber": "+919000000031", "email": owner.email, "openingTime": "10:00:00", "closingTime": "23:00:00",
            "upiVpa": "formowner@okaxis", "confirmUpiVpa": "formowner@okaxis", "paymentQrUrl": qr, "photos": [],
            "hardwareTiers": [
                {"platform": "playstation", "model": "PS5", "totalSeats": 2, "appBookableSeats": 2, "hourlyRate": 120},
                {"tierType": "activity", "activityKind": "Snooker", "totalSeats": 1, "appBookableSeats": 1, "hourlyRate": 250},
                {"platform": "other", "model": "VR rig", "totalSeats": 1, "appBookableSeats": 1, "hourlyRate": 300},
            ],
        }
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
            res = await client.post("/api/v1/owner/onboarding/submit", json=body, headers=headers)
            assert res.status_code == 200, res.text
            cafe_id = uuid.UUID(res.json()["data"]["cafeId"])
        cafe = (await db.execute(select(Cafe).where(Cafe.id == cafe_id))).scalar_one()
        assert cafe.verification_status == VerificationStatus.PENDING
        assert len((await db.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe_id))).scalars().all()) == 3
        acct = (await db.execute(select(OwnerPayoutAccount).where(OwnerPayoutAccount.owner_id == owner.id))).scalar_one()
        assert acct.payment_qr_url == qr
        # A QR address that is not this owner's own upload is quietly not stored.
        body2 = {**body, "paymentQrUrl": "https://evil.example/x.png", "upiVpa": "formowner2@okaxis", "confirmUpiVpa": "formowner2@okaxis"}
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
            assert (await client.post("/api/v1/owner/onboarding/submit", json=body2, headers=headers)).status_code == 200
        await db.refresh(acct)
        assert acct.payment_qr_url == qr
