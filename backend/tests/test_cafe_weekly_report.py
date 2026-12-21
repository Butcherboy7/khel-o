"""Behaviour layer PR5: café weekly report (admin-only now, service reusable for owners later)."""
from datetime import date, datetime, time, timedelta, timezone
from uuid import uuid4

import pytest

from app.models.analytics_event import AnalyticsEvent
from app.models.booking import BookingStatus
from app.models.user import UserRole
from app.models.user_pref_answer import UserPrefAnswer
from app.services import cafe_weekly_report as cw
from tests.conftest import auth_headers, create_test_user
from tests.test_account_deletion import _booking, _cafe_with_tier

IST = cw.IST
WEEK = date(2026, 12, 14)          # a Monday
T = datetime(2026, 12, 16, 9, tzinfo=timezone.utc)   # Wednesday of that week


def test_week_helpers_and_hours():
    assert cw.week_start_of(date(2026, 12, 20)) == date(2026, 12, 14) and cw.week_start_of(WEEK) == WEEK
    last_complete = cw.week_start_of(None)          # no date = last COMPLETE week, always a Monday in the past
    assert last_complete.weekday() == 0 and last_complete < cw.week_start_of(datetime.now(IST).date())
    assert cw.open_hours(time(10), time(23)) == list(range(10, 23))
    assert cw.open_hours(time(18), time(2)) == [18, 19, 20, 21, 22, 23, 0, 1]   # past midnight
    assert cw.open_hours(None, None) == list(range(24))
    assert cw.booked_hours(time(22), time(1)) == [22, 23, 0]
    assert cw.booked_hours(time(10, 0), time(11, 30)) == [10, 11]


def test_underbooked_ranks_the_emptiest_prime_slots_first():
    grid = {(4, 20): 8.0, (4, 21): 4.0}                       # Fri 20:00 busy, 21:00 half, rest empty
    rows = cw.underbooked(grid, [19, 20, 21], capacity=2, weeks=4)
    assert rows[0]["avgSeatsBooked"] == 0 and rows[0]["day"] == "Mon" and rows[0]["hour"] == 19
    fri = {(r["day"], r["hour"]): r for r in cw.underbooked(grid, [20, 21], 2, 4)}
    assert all(r["avgSeatsBooked"] <= 8 for r in rows)
    busiest = [r for r in cw.underbooked(grid, [20], 2, 4) if r["day"] == "Fri"]
    assert not busiest or busiest[0]["avgSeatsBooked"] == 2.0 and busiest[0]["fillPct"] == 100.0
    assert ("Mon", 20) in fri


async def _world(db):
    owner = await create_test_user(db, role=UserRole.CAFE_OWNER)
    cafe, tier = await _cafe_with_tier(db, owner)
    cafe.opening_time, cafe.closing_time = time(10, 0), time(23, 0)
    cafe.name = "Weekly Arena"
    gamer = await create_test_user(db)
    await db.commit()
    return cafe, tier, gamer


def _ev(db, session, t, cafe_id=None, at=T, **meta):
    db.add(AnalyticsEvent(session_id=session, event_type=t, cafe_id=cafe_id, event_metadata=meta, created_at=at))


@pytest.mark.asyncio
async def test_report_numbers_for_the_week(db_session):
    cafe, tier, gamer = await _world(db_session)
    for s in ("a", "b", "c"):
        _ev(db_session, f"wk-{s}", "venue_viewed", cafe.id)
    _ev(db_session, "wk-a", "venue_viewed", cafe.id)                    # same session twice = one person
    _ev(db_session, "wk-a", "booking_flow_started", cafe.id)
    _ev(db_session, "wk-old", "venue_viewed", cafe.id, at=T - timedelta(days=7))
    _ev(db_session, "wk-s1", "search_performed", None, queryText="Valorant", city="Hyderabad", resultCount=0)
    _ev(db_session, "wk-s2", "search_performed", None, queryText="valorant ", city="hyderabad", resultCount=3)
    _ev(db_session, "wk-s3", "search_performed", None, queryText="pizza", city="Mumbai", resultCount=0)
    _ev(db_session, "wk-skip", "cafe_skipped", None, cafeIds=[str(cafe.id), str(uuid4())])
    b1 = _booking(gamer, cafe, tier, date(2026, 12, 17), BookingStatus.COMPLETED); b1.created_at = T
    b2 = _booking(gamer, cafe, tier, date(2026, 12, 18), BookingStatus.NO_SHOW); b2.created_at = T; b2.players_count = 4; b2.game = "Valorant"
    b3 = _booking(gamer, cafe, tier, date(2026, 12, 9), BookingStatus.COMPLETED); b3.created_at = T - timedelta(days=7)
    db_session.add_all([b1, b2, b3])
    db_session.add(UserPrefAnswer(user_id=gamer.id, question_key="games", answer=["valorant", "gta"], skipped=False))
    await db_session.commit()

    r = await cw.weekly_cafe_report(db_session, cafe.id, date(2026, 12, 18))      # any day in the week
    assert r["week"] == {"start": "2026-12-14", "end": "2026-12-20"} and r["cafe"]["name"] == "Weekly Arena"
    assert r["views"] == 3 and r["viewsLastWeek"] == 1 and r["startedBooking"] == 1
    assert r["bookingsMade"] == 2 and r["bookingsLastWeek"] == 1 and r["viewToBookPct"] == 66.7
    assert r["sessionsPlayed"] == 1 and r["noShows"] == 1 and r["skippedOnList"] == 1
    s = r["searchesInCity"]
    assert s["city"] == "Hyderabad" and s["total"] == 2 and s["top"][0] == {"label": "valorant", "count": 2} and s["noResults"] == [{"label": "valorant", "count": 1}]
    w = r["whoBooks"]
    assert {"label": "Valorant", "count": 1} in w["gamesTheySay"] and w["answeredBy"] == 1 and w["bookers"] == 1
    assert {"label": "3 to 4", "count": 1} in w["squadFromBookings"] and {"label": "Valorant", "count": 1} in w["gamesFromBookings"]
    assert r["emptySlots"] and r["emptySlots"][0]["avgSeatsBooked"] == 0
    csv_text = cw.report_csv(r)
    assert csv_text.splitlines()[0] == "section,label,value,extra" and "Weekly Arena" in csv_text and "empty_slot" in csv_text


@pytest.mark.asyncio
async def test_unknown_cafe_and_overview(db_session):
    assert await cw.weekly_cafe_report(db_session, uuid4(), WEEK) is None
    cafe, tier, gamer = await _world(db_session)
    _ev(db_session, "ov-1", "venue_viewed", cafe.id)
    await db_session.commit()
    ov = await cw.weekly_overview(db_session, WEEK)
    assert ov["week"]["start"] == "2026-12-14" and isinstance(ov["cafes"], list)


@pytest.mark.asyncio
async def test_endpoints_admin_only_and_csv(async_client, db_session):
    cafe, tier, gamer = await _world(db_session)
    admin = await create_test_user(db_session, email="wk-adm@khelo.test", role=UserRole.ADMIN)
    await db_session.commit()
    base = f"/api/v1/admin/behaviour/cafes/{cafe.id}/weekly"
    assert (await async_client.get(base)).status_code in (401, 403)
    assert (await async_client.get(base, headers=auth_headers(gamer))).status_code == 403
    h = auth_headers(admin, is_admin=True)
    r = await async_client.get(base + "?week=2026-12-14", headers=h)
    assert r.status_code == 200 and r.json()["data"]["cafe"]["name"] == "Weekly Arena"
    c = await async_client.get(base + ".csv?week=2026-12-14", headers=h)
    assert c.status_code == 200 and c.headers["content-type"].startswith("text/csv") and "weekly-arena-week-2026-12-14.csv" in c.headers["content-disposition"]
    assert (await async_client.get(f"/api/v1/admin/behaviour/cafes/{uuid4()}/weekly", headers=h)).status_code == 404
    assert (await async_client.get("/api/v1/admin/behaviour/cafes?week=2026-12-14", headers=h)).status_code == 200
