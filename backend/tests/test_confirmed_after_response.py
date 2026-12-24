"""Paying must feel instant: the customer gets "confirmed" first, and the email, phone alerts and bells go out
after. A provider that is slow or down must never delay or fail a payment that already went through."""
import hashlib
import hmac
import json
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.config import settings
from app.core.time import now_ist
from app.main import app
from app.models.booking import Booking, BookingStatus
from app.models.notification import Notification
from app.models.payment import Payment, PaymentStatus
from app.services.notification_service import NotificationService
from app.services.payment_service import PaymentService
from tests.conftest import TestAsyncSessionLocal, auth_headers
from tests.test_launch_invariants import _booking_with_fee, _make_gamer, _make_owner_and_cafe


@pytest.fixture
def log(monkeypatch):
    """What happened, in order: 'response' when the last byte is sent, 'email' when the mail goes out."""
    events = []

    async def email(self, db, booking_id):
        events.append(f"email:{booking_id}")

    monkeypatch.setattr(NotificationService, "send_booking_confirmation", email)
    return events


async def _post(log, path, **kw):
    async def watched(scope, receive, send):
        async def seen(message):
            await send(message)
            if message["type"] == "http.response.body" and not message.get("more_body"):
                log.append("response")
        await app(scope, receive, seen)

    async with AsyncClient(transport=ASGITransport(app=watched), base_url="http://test") as c:
        return await c.post(path, **kw)


async def _waiting_booking(db):
    owner, cafe, tier = await _make_owner_and_cafe(db, "fast")
    gamer = await _make_gamer(db)
    b, fee = _booking_with_fee(cafe, tier, gamer.id, BookingStatus.PENDING_PAYMENT, now_ist().date())
    db.add_all([b, fee])
    await db.flush()
    pay = Payment(id=uuid4(), booking_id=b.id, razorpay_order_id=f"order_{uuid4().hex[:12]}",
                  amount=float(b.total_amount), currency="INR", status=PaymentStatus.CREATED)
    db.add(pay)
    await db.commit()
    return owner, gamer, b, pay


def _verify_body(pay):
    pid = f"pay_{uuid4().hex[:12]}"
    sig = hmac.new(settings.RAZORPAY_KEY_SECRET.encode(), f"{pay.razorpay_order_id}|{pid}".encode(), hashlib.sha256).hexdigest()
    return {"razorpayOrderId": pay.razorpay_order_id, "razorpayPaymentId": pid, "razorpaySignature": sig}


def _webhook(pay, monkeypatch):
    monkeypatch.setattr(settings, "RAZORPAY_WEBHOOK_SECRET", "whsec_test")
    raw = json.dumps({"event": "payment.captured", "payload": {"payment": {"entity": {
        "id": f"pay_{uuid4().hex[:12]}", "order_id": pay.razorpay_order_id}}}}).encode()
    sig = hmac.new(b"whsec_test", raw, hashlib.sha256).hexdigest()
    return {"content": raw, "headers": {"X-Razorpay-Signature": sig, "Content-Type": "application/json"}}


async def _after(booking_id, *user_ids):
    async with TestAsyncSessionLocal() as db:
        booking = await db.get(Booking, booking_id)
        bells = [len((await db.execute(select(Notification).where(
            Notification.user_id == u, Notification.notification_type == "booking_confirmed"))).scalars().all()) for u in user_ids]
    return booking.status, bells


@pytest.mark.asyncio
async def test_customer_hears_confirmed_before_the_messages_go_out(db_session, log):
    owner, gamer, b, pay = await _waiting_booking(db_session)
    res = await _post(log, "/api/v1/payments/verify", json=_verify_body(pay), headers=auth_headers(gamer))
    assert res.status_code == 200, res.text
    assert log == ["response", f"email:{b.id}"]
    assert await _after(b.id, gamer.id, owner.id) == (BookingStatus.CONFIRMED, [1, 1])


@pytest.mark.asyncio
async def test_webhook_answers_first_and_a_repeat_sends_nothing_again(db_session, log, monkeypatch):
    owner, gamer, b, pay = await _waiting_booking(db_session)
    first = _webhook(pay, monkeypatch)
    assert (await _post(log, "/api/v1/payments/webhook", **first)).status_code == 200
    assert log == ["response", f"email:{b.id}"]
    # Razorpay repeats itself, and the browser's own call lands late.
    assert (await _post(log, "/api/v1/payments/webhook", **first)).json()["status"] == "already_processed"
    assert (await _post(log, "/api/v1/payments/verify", json=_verify_body(pay), headers=auth_headers(gamer))).status_code == 200
    assert log.count(f"email:{b.id}") == 1
    assert await _after(b.id, gamer.id, owner.id) == (BookingStatus.CONFIRMED, [1, 1])


@pytest.mark.asyncio
async def test_one_broken_message_stops_neither_the_payment_nor_the_others(db_session, log, monkeypatch):
    owner, gamer, b, pay = await _waiting_booking(db_session)

    async def broken(*_a, **_k):
        raise RuntimeError("push provider is down")

    monkeypatch.setattr("app.services.payment_service.CafeNotifier.notify_cafe", broken)
    monkeypatch.setattr(PaymentService, "_alert_admins_paid", broken)
    res = await _post(log, "/api/v1/payments/verify", json=_verify_body(pay), headers=auth_headers(gamer))
    assert res.status_code == 200, res.text
    assert log == ["response", f"email:{b.id}"]
    assert await _after(b.id, gamer.id) == (BookingStatus.CONFIRMED, [1])


@pytest.mark.asyncio
async def test_a_forged_payment_sends_nothing(db_session, log):
    owner, gamer, b, pay = await _waiting_booking(db_session)
    res = await _post(log, "/api/v1/payments/verify", json={**_verify_body(pay), "razorpaySignature": "forged"}, headers=auth_headers(gamer))
    assert res.status_code != 200
    assert log == ["response"]
    assert await _after(b.id, gamer.id, owner.id) == (BookingStatus.PENDING_PAYMENT, [0, 0])
