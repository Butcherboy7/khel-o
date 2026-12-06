"""Kind reviews: the cuss-word block (nothing saved, only a count), sentiment labels, event reviews kept apart, admin insights and the ask list."""
import uuid

import pytest
from sqlalchemy import func, select, update

from app.models.booking import Booking, BookingStatus
from app.models.platform_setting import PlatformSetting
from app.models.review import Review
from app.models.review_extras import ReviewBlockedAttempt
from app.models.user import UserRole
from app.api.v1.admin_reviews import e164
from tests.conftest import auth_headers, create_test_user
from tests.test_growth_reports import _cafe


async def _walk_ins_allowed(db):
    await db.execute(update(PlatformSetting).values(reviews_require_booking=False))
    await db.commit()


@pytest.mark.parametrize("raw,want", [("9876543210", "+919876543210"), ("+91 98765 43210", "+919876543210"), ("09876543210", "+919876543210"),
                                      ("919876543210", "+919876543210"), ("+44 7700 900123", "+447700900123"), ("12345", None), ("", None), (None, None)])
def test_phone_normalisation(raw, want):
    assert e164(raw) == want


async def test_unkind_review_is_blocked_before_saving_and_counted_without_text(db_session, async_client):
    owner = await create_test_user(db_session, role=UserRole.CAFE_OWNER)
    gamer = await create_test_user(db_session, full_name="Riya Sharma")
    await db_session.commit()
    cafe, _ = await _cafe(db_session, owner, "Kind Cafe")
    await async_client.get("/api/v1/reviews/settings")
    await _walk_ins_allowed(db_session)
    h = auth_headers(gamer)

    r = await async_client.post("/api/v1/reviews", json={"cafeId": str(cafe.id), "rating": 1, "comment": "what a shit place"}, headers=h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "REVIEW_UNKIND"
    assert "Keep it kind" in r.json()["error"]["message"]
    assert r.json()["error"]["details"] == [{"start": 7, "end": 11}]
    assert (await db_session.scalar(select(func.count(Review.id)).where(Review.cafe_id == cafe.id))) == 0
    assert (await db_session.scalar(select(func.count(ReviewBlockedAttempt.id)).where(ReviewBlockedAttempt.cafe_id == cafe.id))) == 1

    ok = await async_client.post("/api/v1/reviews", json={"cafeId": str(cafe.id), "rating": 5, "comment": "Loved the setup, friendly staff"}, headers=h)
    assert ok.status_code == 201 and ok.json()["data"]["review"]["sentiment"] == "positive"
    rid = ok.json()["data"]["review"]["id"]
    bad_edit = await async_client.patch(f"/api/v1/reviews/{rid}", json={"comment": "chutiya staff"}, headers=h)
    assert bad_edit.status_code == 422 and bad_edit.json()["error"]["code"] == "REVIEW_UNKIND"
    good_edit = await async_client.patch(f"/api/v1/reviews/{rid}", json={"rating": 2, "comment": "dirty, slow and rude"}, headers=h)
    assert good_edit.json()["data"]["review"]["sentiment"] == "negative"


async def test_check_endpoint_returns_spans_and_stores_nothing(async_client):
    r = await async_client.post("/api/v1/reviews/check", json={"text": "ok but bsdk wifi"})
    assert r.json()["data"] == {"ok": False, "flags": [{"start": 7, "end": 11}]}
    assert (await async_client.post("/api/v1/reviews/check", json={"text": "great place"})).json()["data"]["ok"] is True


async def test_event_reviews_are_kept_apart_from_the_cafe_and_asks_work(db_session, async_client):
    owner = await create_test_user(db_session, role=UserRole.CAFE_OWNER)
    gamer = await create_test_user(db_session, full_name="Arjun Rao")
    gamer.phone_number = "9876500777"
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    cafe, tier = await _cafe(db_session, owner, "XQZ Gaming Cafe")
    cafe.slug = "xqz-hyderabad-gachibowli"
    await db_session.commit()
    await async_client.get("/api/v1/reviews/settings")
    await _walk_ins_allowed(db_session)
    h = auth_headers(gamer)

    r = await async_client.post("/api/v1/reviews", json={"subject": "valorant-5v5-xqz", "rating": 5, "comment": "Best tournament"}, headers=h)
    assert r.status_code == 201, r.text
    assert r.json()["data"]["review"]["subject"] == "valorant-5v5-xqz"
    # a café review by the same person is still allowed (different subject)
    assert (await async_client.post("/api/v1/reviews", json={"cafeId": str(cafe.id), "rating": 4, "comment": "Good café"}, headers=h)).status_code == 201
    assert (await async_client.post("/api/v1/reviews", json={"subject": "valorant-5v5-xqz", "rating": 3}, headers=h)).status_code == 409
    assert (await async_client.post("/api/v1/reviews", json={"subject": "nope", "rating": 3}, headers=h)).status_code == 422

    cafe_list = (await async_client.get(f"/api/v1/reviews/cafe/{cafe.id}")).json()["data"]
    assert cafe_list["total"] == 1 and cafe_list["items"][0]["comment"] == "Good café"
    ev = (await async_client.get("/api/v1/reviews/subject/valorant-5v5-xqz")).json()["data"]
    assert ev["total"] == 1 and ev["items"][0]["comment"] == "Best tournament" and ev["average"] == 5.0

    ah = auth_headers(admin, is_admin=True)
    ins = (await async_client.get("/api/v1/admin/review-insights?subject=valorant-5v5-xqz", headers=ah)).json()["data"]
    assert ins["counts"]["positive"] == 1 and ins["shareSlug"] == "valorant-5v5-xqz"

    # ask list: someone with a finished booking who has not reviewed shows as new, then asked
    other = await create_test_user(db_session, full_name="Meera K")
    other.phone_number = "9876500778"
    await db_session.commit()
    from datetime import date, time
    db_session.add(Booking(id=uuid.uuid4(), booking_reference=f"RV-{uuid.uuid4().hex[:8].upper()}", gamer_id=other.id, cafe_id=cafe.id,
                           hardware_tier_id=tier.id, session_date=date.today(), start_time=time(18, 0), end_time=time(19, 0), duration_hours=1.0,
                           base_amount=100.0, discount_amount=0.0, gateway_fee=0.0, convenience_fee=0.0, total_amount=100.0, status=BookingStatus.COMPLETED))
    await db_session.commit()
    rows = (await async_client.get(f"/api/v1/admin/review-asks?cafeId={cafe.id}", headers=ah)).json()["data"]["items"]
    assert [(x["name"], x["phone"], x["status"]) for x in rows] == [("Meera", "+919876500778", "new")]
    assert (await async_client.post("/api/v1/admin/review-asks", headers=ah, json={"cafeId": str(cafe.id), "userId": str(other.id), "phone": "+919876500778"})).status_code == 200
    rows = (await async_client.get(f"/api/v1/admin/review-asks?cafeId={cafe.id}", headers=ah)).json()["data"]["items"]
    assert rows[0]["status"] == "asked"


@pytest.mark.asyncio
async def test_ask_everyone_list_works_with_no_bookings(db_session):
    from app.api.v1.admin_reviews import review_asks_all
    r = await review_asks_all(db=db_session, _admin=None)
    assert r["data"]["items"] == []
