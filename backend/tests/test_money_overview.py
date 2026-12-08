import pytest

from app.services.admin_money_overview import money_overview


@pytest.mark.asyncio
async def test_empty_database_gives_zeros_not_errors(db_session):
    r = await money_overview(db_session, "all")
    assert r["totals"]["bookings"] == 0
    assert r["totals"]["pocket"] == 0
    assert r["series"], "at least one bucket so the chart has an axis"
    assert r["cash"]["inBankNow"] == 0


@pytest.mark.asyncio
async def test_ranges_and_bad_dates_do_not_crash(db_session):
    for k in ("7d", "30d", "90d", "all", "custom"):
        r = await money_overview(db_session, k)
        assert r["range"]["start"] <= r["range"]["end"]


@pytest.mark.asyncio
async def test_razorpay_cut_is_zero_before_4_dec_and_charged_after(db_session, async_client):
    """Razorpay charged nothing until the payments of 4 Dec 2026 (IST); tournament entries are pass-through, never profit."""
    import uuid
    from datetime import datetime, timezone
    from app.models.challenge import ChallengePayment
    from tests.test_challenges import _challenge, _player

    ch, _admin = await _challenge(async_client, db_session)
    user = await _player(db_session)
    for when, amt in ((datetime(2026, 12, 1, 6, 0, tzinfo=timezone.utc), 1000), (datetime(2026, 12, 6, 6, 0, tzinfo=timezone.utc), 1000)):
        db_session.add(ChallengePayment(
            challenge_id=uuid.UUID(ch["id"]), user_id=user.id, kind="solo", amount=amt, status="paid",
            razorpay_order_id=f"order_{uuid.uuid4().hex[:12]}", razorpay_payment_id="pay_x", expires_at=when, form={}, paid_at=when, created_at=when))
    await db_session.commit()

    r = await money_overview(db_session, "all")
    assert r["razorpayFeesFrom"] == "2026-12-04"
    a = r["allTime"]
    assert a["tournamentEntries"] == 2000
    assert a["tournamentRazorpay"] == 23.6          # only the 6 Dec payment: 1000 x 2.36%
    assert a["revenue"] == a["bookingsPocket"]      # entry money went out as prizes and venue costs
    assert r["totals"]["tournamentNet"] == 1976.4
