import pytest

from app.database import AsyncSessionLocal


@pytest.mark.asyncio
async def test_a_signed_in_gamer_asking_to_hold_a_slot_pings_the_admins_once_a_day():
    from sqlalchemy import func, select
    from app.models.notification import Notification
    from tests.test_drops import _cafe_with_rig, _client, _h, _user
    from app.models.user import UserRole
    owner, cafe, ps5 = await _cafe_with_rig(total=1)
    gamer, admin = await _user(), await _user(UserRole.ADMIN)
    body = {"sessionId": "s-hold-1", "eventType": "ui_action", "cafeId": str(cafe.id),
            "metadata": {"action": "wa_hold", "date": "2026-12-20", "time": "19:00", "reason": "pay_later"}}
    async with _client() as c:
        assert (await c.post("/api/v1/analytics/events", headers=_h(gamer), json=body)).status_code == 204
        assert (await c.post("/api/v1/analytics/events", headers=_h(gamer), json=body)).status_code == 204
        assert (await c.post("/api/v1/analytics/events", json=body)).status_code == 204   # signed out: logged, no ping
    async with AsyncSessionLocal() as db:
        n = (await db.execute(select(func.count()).select_from(Notification).where(
            Notification.user_id == admin.id, Notification.title.like("Booking help:%")))).scalar()
    assert n == 1
