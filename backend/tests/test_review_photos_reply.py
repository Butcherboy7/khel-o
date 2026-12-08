"""Review photos (our own uploads only, shown on the review) and the WhatsApp reply note kept beside the person asked."""
from sqlalchemy import update

from app.models.platform_setting import PlatformSetting
from app.models.user import UserRole
from app.services.storage_service import build_public_url
from tests.conftest import auth_headers, create_test_user
from tests.test_growth_reports import _cafe


async def test_review_keeps_up_to_three_own_photos_and_rejects_foreign_links(db_session, async_client):
    owner = await create_test_user(db_session, role=UserRole.CAFE_OWNER)
    gamer = await create_test_user(db_session, full_name="Photo Gamer")
    await db_session.commit()
    cafe, _ = await _cafe(db_session, owner, "Photo Cafe")
    await async_client.get("/api/v1/reviews/settings")
    await db_session.execute(update(PlatformSetting).values(reviews_require_booking=False))
    await db_session.commit()
    h = auth_headers(gamer)

    foreign = await async_client.post("/api/v1/reviews", headers=h, json={"cafeId": str(cafe.id), "rating": 5, "photos": ["https://evil.example/x.jpg"]})
    assert foreign.status_code == 422
    other_folder = await async_client.post("/api/v1/reviews", headers=h, json={"cafeId": str(cafe.id), "rating": 5, "photos": [build_public_url("community/a.jpg")]})
    assert other_folder.status_code == 422
    four = [build_public_url(f"reviews/{i}.jpg") for i in range(4)]
    assert (await async_client.post("/api/v1/reviews", headers=h, json={"cafeId": str(cafe.id), "rating": 5, "photos": four})).status_code == 422

    ok = await async_client.post("/api/v1/reviews", headers=h, json={"cafeId": str(cafe.id), "rating": 5, "comment": "Great GTA 6 setup", "photos": four[:2]})
    assert ok.status_code == 201 and ok.json()["data"]["review"]["photos"] == four[:2]
    listed = (await async_client.get(f"/api/v1/reviews/cafe/{cafe.id}")).json()["data"]["items"]
    assert listed[0]["photos"] == four[:2]


async def test_photo_upload_address_needs_sign_in(db_session, async_client):
    assert (await async_client.post("/api/v1/reviews/photos/presign", json={"contentType": "image/jpeg"})).status_code in (401, 403)


async def test_reply_note_is_saved_beside_the_asked_person(db_session, async_client):
    owner = await create_test_user(db_session, role=UserRole.CAFE_OWNER)
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    cafe, _ = await _cafe(db_session, owner, "Reply Cafe")
    ah = auth_headers(admin, is_admin=True)
    body = {"cafeId": str(cafe.id), "phone": "+919876500123"}

    # nothing to attach the reply to until they have been asked
    assert (await async_client.patch("/api/v1/admin/review-asks/reply", headers=ah, json={**body, "note": "loved it"})).status_code == 404
    assert (await async_client.post("/api/v1/admin/review-asks", headers=ah, json=body)).status_code == 200
    saved = await async_client.patch("/api/v1/admin/review-asks/reply", headers=ah, json={**body, "note": "  loved it, will bring friends  "})
    assert saved.status_code == 200 and saved.json()["data"]["replyNote"] == "loved it, will bring friends"
    assert (await async_client.patch("/api/v1/admin/review-asks/reply", headers=auth_headers(await create_test_user(db_session)), json={**body, "note": "x"})).status_code in (401, 403)
    cleared = await async_client.patch("/api/v1/admin/review-asks/reply", headers=ah, json={**body, "note": ""})
    assert cleared.json()["data"]["replyNote"] is None
