"""Source labels for traffic, sign-ups and bookings, and the profile back-fill from the analytics endpoint."""
from sqlalchemy import select

from app.models.analytics_event import AnalyticsEvent
from app.models.user import User, UserRole
from app.services.traffic_source import classify
from tests.conftest import auth_headers, create_test_user


def test_classify_sources():
    assert classify("chatgpt.com") == "ai_chatgpt"
    assert classify("direct", "chatgpt.com") == "ai_chatgpt"
    assert classify("perplexity.ai") == "ai_perplexity"
    assert classify("gemini.google.com") == "ai_gemini"
    assert classify("google.com") == "search"
    assert classify("com.google.android.googlequicksearchbox") == "search"
    assert classify("l.instagram.com") == "instagram"
    assert classify(None, "ig", "paid") == "paid_meta"
    assert classify(None, "whatsapp", "community") == "khelo_msg" or classify(None, "whatsapp", None) == "whatsapp"
    assert classify("direct", path="/s/abc123") == "slot_link"
    assert classify("direct") == "direct"
    assert classify("linkedin.com") == "jobs"


async def test_events_carry_source_and_fill_profile(db_session, async_client):
    u = await create_test_user(db_session, role=UserRole.GAMER)
    u.acquisition_source = None
    u.city = None
    await db_session.commit()
    h = auth_headers(u)
    ft = {"r": "chatgpt.com", "l": "/cafe/xqz", "s": None, "m": None, "c": None}
    r = await async_client.post("/api/v1/analytics/events", json={"sessionId": "s-ft-1", "eventType": "signin_completed", "metadata": {"ft": ft, "v": "abc"}}, headers=h)
    assert r.status_code == 204, r.text
    r = await async_client.post("/api/v1/analytics/events", json={"sessionId": "s-ft-1", "eventType": "city_selected", "metadata": {"city": "Hyderabad", "ft": ft}}, headers=h)
    assert r.status_code == 204, r.text
    fresh = (await db_session.execute(select(User).where(User.id == u.id).execution_options(populate_existing=True))).scalar_one()
    assert fresh.acquisition_source == "ai_chatgpt" and fresh.city == "Hyderabad"
    ev = (await db_session.execute(select(AnalyticsEvent).where(AnalyticsEvent.session_id == "s-ft-1"))).scalars().first()
    assert ev.event_metadata["fsrc"] == "ai_chatgpt" and ev.event_metadata["src"] == "ai_chatgpt"
