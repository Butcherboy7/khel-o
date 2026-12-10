"""/admin/pulse is a private founder feed: 404 for everyone not on the allow-list."""
import pytest
from httpx import ASGITransport, AsyncClient

from app.api.v1 import admin_pulse
from app.config import settings
from app.main import app
from app.models.user import UserRole

from tests.test_drops import _h, _user

URL = "/api/v1/admin/pulse"


async def _get(headers=None, params=None):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        return await c.get(URL, headers=headers or {}, params=params)


@pytest.fixture(autouse=True)
def _reset():
    admin_pulse._hits.clear()
    yield
    admin_pulse._hits.clear()


@pytest.mark.asyncio
async def test_allowed_admin_gets_feed_with_private_headers(monkeypatch):
    admin = await _user(UserRole.ADMIN)
    gamer = await _user(phone="9123456780")
    monkeypatch.setattr(settings, "PULSE_ALLOWED_USER_IDS", f"someone-else, {admin.id}")
    r = await _get(_h(admin))
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"items", "counts"} and len(body["items"]) <= 50
    assert set(body["counts"]) == {"bookingsToday", "cancellationsToday", "paymentsFailedToday",
                                   "revenueToday", "newUsersToday", "openTickets"}
    assert "no-store" in r.headers["cache-control"] and "private" in r.headers["cache-control"]
    text = r.text
    assert gamer.email not in text and "9123456780" not in text  # redacted: first name only
    newest = [i["createdAt"] for i in body["items"]]
    assert newest == sorted(newest, reverse=True)


@pytest.mark.asyncio
async def test_allow_list_accepts_email_too(monkeypatch):
    admin = await _user(UserRole.ADMIN)
    monkeypatch.setattr(settings, "PULSE_ALLOWED_USER_IDS", admin.email.upper())
    assert (await _get(_h(admin))).status_code == 200


@pytest.mark.asyncio
async def test_other_admin_gets_404(monkeypatch):
    mine, other = await _user(UserRole.ADMIN), await _user(UserRole.ADMIN)
    monkeypatch.setattr(settings, "PULSE_ALLOWED_USER_IDS", str(mine.id))
    assert (await _get(_h(other))).status_code == 404


@pytest.mark.asyncio
async def test_non_admins_and_anonymous_get_404(monkeypatch):
    owner, gamer = await _user(UserRole.CAFE_OWNER), await _user()
    monkeypatch.setattr(settings, "PULSE_ALLOWED_USER_IDS", f"{owner.id},{gamer.id}")  # listed, but not admins
    for hdr in (_h(owner), _h(gamer), {}, {"Authorization": "Bearer garbage"}):
        assert (await _get(hdr)).status_code == 404


@pytest.mark.asyncio
async def test_unset_env_var_denies_everyone(monkeypatch):
    admin = await _user(UserRole.ADMIN)
    monkeypatch.setattr(settings, "PULSE_ALLOWED_USER_IDS", "")
    assert (await _get(_h(admin))).status_code == 404


@pytest.mark.asyncio
async def test_rate_limited_and_limit_validated(monkeypatch):
    admin = await _user(UserRole.ADMIN)
    monkeypatch.setattr(settings, "PULSE_ALLOWED_USER_IDS", str(admin.id))
    monkeypatch.setattr(admin_pulse, "RATE_MAX", 2)
    assert (await _get(_h(admin))).status_code == 200
    assert (await _get(_h(admin), {"limit": 5})).status_code == 200
    assert (await _get(_h(admin))).status_code == 429
    admin_pulse._hits.clear()
    assert (await _get(_h(admin), {"limit": 500})).status_code == 422


def test_scrub_removes_contact_details():
    s = admin_pulse._scrub("call me 98765 43210 or a.b@x.com please")
    assert "98765" not in s and "@" not in s


@pytest.mark.asyncio
async def test_feed_shows_events_with_contact_details_redacted(monkeypatch):
    from uuid import uuid4
    from app.database import AsyncSessionLocal
    from app.models.support_ticket import SupportTicket

    admin, gamer = await _user(UserRole.ADMIN), await _user(phone="9000011111")
    async with AsyncSessionLocal() as db:
        db.add(SupportTicket(id=uuid4(), user_id=gamer.id, subject="Call 90000 11111 or mail ravi@x.com", description="d"))
        await db.commit()
    monkeypatch.setattr(settings, "PULSE_ALLOWED_USER_IDS", str(admin.id))
    r = await _get(_h(admin), {"limit": 50})
    data = r.json()
    kinds = {i["type"] for i in data["items"]}
    assert {"support_ticket", "new_user"} <= kinds
    assert data["counts"]["openTickets"] >= 1 and data["counts"]["newUsersToday"] >= 2
    assert "90000" not in r.text and "ravi@x.com" not in r.text and "Kumar" not in r.text
    assert all(i["link"].startswith("/admin/") for i in data["items"])
