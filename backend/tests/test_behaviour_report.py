from datetime import date, datetime, timedelta, timezone

import pytest

from app.services.behaviour_report import BookingRow, build_behaviour, window
from app.services.conversion_report import Ev

T0 = datetime(2026, 12, 18, 14, tzinfo=timezone.utc)  # 19:30 IST
CAFES = {"c1": ("Alpha Arena", "Hyderabad"), "c2": ("Beta Zone", "Hyderabad")}


def ev(s, t, at=0, cafe=None, **meta):
    return Ev(s, t, T0 + timedelta(seconds=at), meta, None, cafe)


def events():
    return [
        ev("bot", "page_view", path="/x"), ev("bot", "page_exit", 1, path="/x", secs=1),
        ev("me", "page_view", path="/", internal=True),
        # a: searched, opened c1, started booking
        ev("a", "page_view", 0, path="/"), ev("a", "search_performed", 1, queryText="valorant", resultCount=0, city="Hyderabad"),
        ev("a", "filter_applied", 2, type="activity", value="pc_gaming"),
        ev("a", "venue_viewed", 3, cafe="c1"), ev("a", "booking_flow_started", 4, cafe="c1"),
        # b: only browsed, skipped c2
        ev("b", "page_view", 0, path="/"), ev("b", "cafe_skipped", 2, cafeIds=["c2"], where="explore"),
        ev("b", "page_exit", 20, path="/", secs=20),
        # c: opened c1 and c2 only
        ev("c", "page_view", 0, path="/cafe/c1"), ev("c", "venue_viewed", 1, cafe="c1"), ev("c", "venue_viewed", 2, cafe="c2"),
    ]


def test_funnel_counts_people_and_database_steps():
    bookings = [BookingRow("c1", True, True, T0), BookingRow("c1", True, False, T0), BookingRow("c2", False, False, T0)]
    r = build_behaviour(events(), bookings, signups=5, cafes=CAFES, days=30)
    f = {s["key"]: s for s in r["funnel"]}
    assert f["visit"]["people"] == 3          # bot and internal device left out
    assert f["search"]["people"] == 1
    assert f["cafe"]["people"] == 2
    assert f["start"]["people"] == 1
    assert f["paid"]["people"] == 2 and f["paid"]["fromDatabase"]
    assert f["showed"]["people"] == 1
    # search and café are both measured against visitors (a café can be opened without searching)
    assert f["search"]["fromPrevious"] == 33.3 and f["cafe"]["fromPrevious"] == 66.7 and f["cafe"]["lost"] == 1
    assert f["start"]["fromPrevious"] == 50.0   # 1 of the 2 who opened a café
    # paid (2) is bigger than started (1): no honest percentage, so it says so instead of 200%
    assert f["paid"]["notComparable"] and f["paid"]["fromPrevious"] is None
    assert not f["search"]["notComparable"] and not f["start"]["notComparable"]
    assert r["headline"] == {"visitors": 3, "signups": 5, "paid": 2, "showedUp": 1, "instantBounces": 1}


def test_cafes_viewed_vs_booked_and_skips():
    bookings = [BookingRow("c1", True, True, T0), BookingRow("c1", True, False, T0)]
    rows = {c["cafeId"]: c for c in build_behaviour(events(), bookings, signups=0, cafes=CAFES, days=30)["cafes"]}
    assert rows["c1"]["viewed"] == 2 and rows["c1"]["booked"] == 2 and rows["c1"]["started"] == 1
    assert rows["c2"]["viewed"] == 1 and rows["c2"]["booked"] == 0 and rows["c2"]["skipped"] == 1
    assert rows["c2"]["name"] == "Beta Zone" and rows["c2"]["viewToBook"] == 0.0


def test_hours_in_ist_areas_searches_filters():
    r = build_behaviour(events(), [BookingRow("c1", True, False, T0)], signups=0, cafes=CAFES, days=30)
    assert r["hours"][19]["sessions"] == 3 and r["hours"][19]["booked"] == 1
    assert {a["city"]: a["sessions"] for a in r["areas"]} == {"Hyderabad": 1, "Not known": 2}
    assert r["searches"]["zeroResults"][0]["query"] == "valorant"
    assert r["filters"] == [{"filter": "activity: pc_gaming", "people": 1}]


def test_empty_range_is_safe():
    r = build_behaviour([], [], signups=0, cafes={}, days=7)
    assert r["funnel"][0]["people"] == 0 and r["funnel"][1]["fromPrevious"] is None and r["cafes"] == []


def test_window_defaults_and_cap():
    s, e, lo, hi = window(date(2026, 12, 1), date(2026, 12, 7))
    assert (hi - lo) == timedelta(days=7)
    s2, e2, *_ = window(date(2020, 1, 1), date(2026, 12, 7))
    assert (e2 - s2).days == 179
    s3, e3, *_ = window(date(2026, 12, 9), date(2026, 12, 1))
    assert s3 < e3


@pytest.mark.asyncio
async def test_endpoint_admin_only_and_runs(async_client, db_session):
    from tests.conftest import auth_headers, create_test_user
    from app.models.user import UserRole
    gamer = await create_test_user(db_session)
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    assert (await async_client.get("/api/v1/admin/analytics/behaviour")).status_code in (401, 403)
    assert (await async_client.get("/api/v1/admin/analytics/behaviour", headers=auth_headers(gamer))).status_code == 403
    r = await async_client.get("/api/v1/admin/analytics/behaviour?from=2026-12-01&to=2026-12-31", headers=auth_headers(admin, is_admin=True))
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["from"] == "2026-12-01" and len(d["funnel"]) == 6 and len(d["hours"]) == 24


def test_quick_answers_count_each_browser_once_and_drop_junk():
    more = [
        ev("a", "ui_action", 5, action="quick_answer", q="game", a="gta6"),
        ev("a", "ui_action", 6, action="quick_answer", q="game", a="valorant"),   # changed their mind: latest wins
        ev("b", "ui_action", 5, action="quick_answer", q="game", a="gta6"),
        ev("c", "ui_action", 5, action="quick_answer", q="game", a="<script>"),
        ev("c", "ui_action", 6, action="quick_answer", q="nonsense", a="gta6"),
        ev("me", "ui_action", 5, action="quick_answer", q="game", a="gta6", internal=True),
    ]
    quick = build_behaviour(events() + more, [], signups=0, cafes=CAFES, days=30)["quickAnswers"]
    assert [q["key"] for q in quick] == ["game"] and quick[0]["people"] == 2
    got = {a["answer"]: a["people"] for a in quick[0]["answers"]}
    assert got["GTA 6"] == 1 and got["Valorant"] == 1
