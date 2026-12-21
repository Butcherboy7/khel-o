"""Weekly summary for one café: what people did around it, in plain numbers.

Built as a plain function (café id + a week in, JSON out) with no admin
dependency, so an owner-facing page later is just another route that calls it
with the owner's own café. Weeks run Monday to Sunday, IST.

  views, started a booking, bookings made, sessions played / no-shows, how it
  compares to last week, which weekday+hour slots sit empty (last 4 weeks),
  what people searched in the café's city, and the squad size and games of the
  people who booked it (their own answers from the post-booking question, plus
  the player counts and games on the bookings).
"""
from __future__ import annotations

import csv
import io
import uuid
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.demo import not_demo_cafe
from app.models.analytics_event import AnalyticsEvent
from app.models.booking import Booking, BookingStatus
from app.models.cafe import Cafe, VerificationStatus
from app.models.hardware_tier import HardwareTier
from app.models.user_pref_answer import UserPrefAnswer
from app.services import nudge_service
from app.services.conversion_report import PAID_BOOKING

IST = timezone(timedelta(hours=5, minutes=30))
PLAYED = {BookingStatus.CHECKED_IN, BookingStatus.ACTIVE, BookingStatus.COMPLETED}
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
HISTORY_WEEKS = 4


def week_start_of(d: date | None) -> date:
    """Monday of the week containing d. With no date: the last COMPLETE week (the current one is barely started)."""
    if d is None:
        d = datetime.now(IST).date() - timedelta(days=7)
    return d - timedelta(days=d.weekday())


def _bounds(start: date) -> tuple[datetime, datetime]:
    lo = datetime.combine(start, time.min, tzinfo=IST).astimezone(timezone.utc)
    return lo, lo + timedelta(days=7)


def _pct(a: int, b: int) -> float | None:
    return round(100 * a / b, 1) if b else None


def open_hours(opening: time | None, closing: time | None) -> list[int]:
    """Hours (0-23) the café is open; handles closing after midnight. Unknown = all day."""
    if opening is None or closing is None:
        return list(range(24))
    start, end = opening.hour, closing.hour + (1 if closing.minute else 0)
    if closing <= opening:  # e.g. 10:00 -> 02:00
        end += 24
    return [h % 24 for h in range(start, min(end, start + 24))]


def booked_hours(start: time, end: time) -> list[int]:
    s, e = start.hour, end.hour + (1 if end.minute else 0)
    if end <= start:
        e += 24
    return [h % 24 for h in range(s, e)]


def underbooked(booked: dict[tuple[int, int], float], hours_open: list[int], capacity: int, weeks: int) -> list[dict[str, Any]]:
    """Open slots with the lowest fill. Evenings (16:00 on) and weekends are the ones worth filling."""
    rows = []
    for wd in range(7):
        for h in hours_open:
            prime = h >= 16 or wd >= 5
            if not prime:
                continue
            avg = booked.get((wd, h), 0.0) / weeks
            rows.append({"day": DAYS[wd], "hour": h, "avgSeatsBooked": round(avg, 2), "fillPct": _pct(round(avg * 100), capacity * 100) if capacity else None})
    rows.sort(key=lambda r: (r["avgSeatsBooked"], DAYS.index(r["day"]), r["hour"]))
    return rows[:8]


async def weekly_cafe_report(db: AsyncSession, cafe_id: uuid.UUID, week: date | None = None) -> dict[str, Any] | None:
    cafe = (await db.execute(select(Cafe).where(Cafe.id == cafe_id))).scalar_one_or_none()
    if cafe is None:
        return None
    start = week_start_of(week)
    lo, hi = _bounds(start)
    plo, phi = _bounds(start - timedelta(days=7))
    cid = str(cafe.id)

    async def sessions(event_type: str, a: datetime, b: datetime) -> int:
        return (await db.execute(
            select(func.count(func.distinct(AnalyticsEvent.session_id))).where(
                AnalyticsEvent.event_type == event_type, AnalyticsEvent.cafe_id == cafe.id, AnalyticsEvent.created_at >= a, AnalyticsEvent.created_at < b)
        )).scalar() or 0

    async def booked(a: datetime, b: datetime) -> list[Booking]:
        return list((await db.execute(
            select(Booking).where(Booking.cafe_id == cafe.id, Booking.status.in_(PAID_BOOKING), Booking.created_at >= a, Booking.created_at < b)
        )).scalars().all())

    views, prev_views = await sessions("venue_viewed", lo, hi), await sessions("venue_viewed", plo, phi)
    started = await sessions("booking_flow_started", lo, hi)
    made, prev_made = await booked(lo, hi), await booked(plo, phi)

    # sessions played that week (by session date), regardless of when they were booked
    week_days = [start + timedelta(days=i) for i in range(7)]
    played_rows = (await db.execute(
        select(Booking.status).where(Booking.cafe_id == cafe.id, Booking.session_date.in_(week_days), Booking.status.in_(PAID_BOOKING))
    )).scalars().all()

    skipped = 0
    for (meta,) in (await db.execute(
        select(AnalyticsEvent.event_metadata).where(AnalyticsEvent.event_type == "cafe_skipped", AnalyticsEvent.created_at >= lo, AnalyticsEvent.created_at < hi)
    )).all():
        skipped += int(cid in [str(x) for x in (meta or {}).get("cafeIds", [])])

    # empty slots: last 4 whole weeks of sessions
    hist_start = start - timedelta(days=7 * HISTORY_WEEKS)
    hist = (await db.execute(
        select(Booking.session_date, Booking.start_time, Booking.end_time, Booking.seats_count)
        .where(Booking.cafe_id == cafe.id, Booking.status.in_(PAID_BOOKING), Booking.session_date >= hist_start, Booking.session_date < start)
    )).all()
    grid: dict[tuple[int, int], float] = defaultdict(float)
    for d, s, e, seats in hist:
        for h in booked_hours(s, e):
            grid[(d.weekday(), h)] += seats or 1
    capacity = (await db.execute(
        select(func.coalesce(func.sum(HardwareTier.app_bookable_seats), 0)).where(HardwareTier.cafe_id == cafe.id, HardwareTier.is_active.is_(True))
    )).scalar() or 0
    empty = underbooked(grid, open_hours(cafe.opening_time, cafe.closing_time), int(capacity), HISTORY_WEEKS)

    # what was searched in their city this week
    city = (cafe.city or "").strip().lower()
    typed: Counter[str] = Counter()
    zero: Counter[str] = Counter()
    for (meta,) in (await db.execute(
        select(AnalyticsEvent.event_metadata).where(AnalyticsEvent.event_type == "search_performed", AnalyticsEvent.created_at >= lo, AnalyticsEvent.created_at < hi)
    )).all():
        m = meta or {}
        q = " ".join(str(m.get("queryText") or "").lower().split())[:60]
        if not q or str(m.get("city") or "").strip().lower() != city:
            continue
        typed[q] += 1
        if int(m.get("resultCount") or 0) == 0:
            zero[q] += 1

    # who books here: their own answers + what the bookings say
    since_hist = datetime.combine(hist_start, time.min, tzinfo=IST).astimezone(timezone.utc)
    gamers = set((await db.execute(
        select(Booking.gamer_id).where(Booking.cafe_id == cafe.id, Booking.status.in_(PAID_BOOKING), Booking.created_at >= since_hist)
    )).scalars().all())
    answers: dict[str, Counter[str]] = {"games": Counter(), "squad": Counter(), "food": Counter(), "time": Counter(), "length": Counter()}
    answered: set = set()
    if gamers:
        labels = {q["key"]: dict(q["options"]) for q in nudge_service.QUESTIONS}
        for uid, key, ans in (await db.execute(
            select(UserPrefAnswer.user_id, UserPrefAnswer.question_key, UserPrefAnswer.answer).where(UserPrefAnswer.user_id.in_(gamers), UserPrefAnswer.skipped.is_(False))
        )).all():
            answered.add(uid)
            for a in ans or []:
                answers.setdefault(key, Counter())[labels.get(key, {}).get(a, a)] += 1
    recent = (await db.execute(
        select(Booking.players_count, Booking.seats_count, Booking.game)
        .where(Booking.cafe_id == cafe.id, Booking.status.in_(PAID_BOOKING), Booking.created_at >= since_hist)
    )).all()
    squad: Counter[str] = Counter()
    games: Counter[str] = Counter()
    for players, seats, game in recent:
        n = players or seats or 1
        squad["Solo" if n == 1 else "2" if n == 2 else "3 to 4" if n <= 4 else "5 or more"] += 1
        if game and game.strip():
            games[game.strip()[:40]] += 1

    top = lambda c, n=8: [{"label": k, "count": v} for k, v in c.most_common(n)]  # noqa: E731
    return {
        "cafe": {"id": cid, "name": cafe.name, "city": cafe.city},
        "week": {"start": start.isoformat(), "end": (start + timedelta(days=6)).isoformat()},
        "views": views, "viewsLastWeek": prev_views,
        "startedBooking": started,
        "bookingsMade": len(made), "bookingsLastWeek": len(prev_made),
        "revenue": round(sum(float(b.total_amount or 0) for b in made), 2),
        "viewToBookPct": _pct(len(made), views),
        "sessionsPlayed": sum(1 for s in played_rows if s in PLAYED),
        "noShows": sum(1 for s in played_rows if s == BookingStatus.NO_SHOW),
        "skippedOnList": skipped,
        "emptySlots": empty,
        "capacitySeats": int(capacity),
        "searchesInCity": {"city": cafe.city, "top": top(typed, 10), "noResults": top(zero, 10), "total": sum(typed.values())},
        "whoBooks": {
            "basedOnWeeks": HISTORY_WEEKS, "bookings": len(recent),
            "squadFromBookings": top(squad), "gamesFromBookings": top(games),
            "gamesTheySay": top(answers["games"]), "squadTheySay": top(answers["squad"]),
            "snacksTheySay": top(answers["food"]), "whenTheySay": top(answers["time"]), "answeredBy": len(answered), "bookers": len(gamers),
        },
    }


async def weekly_overview(db: AsyncSession, week: date | None = None) -> dict[str, Any]:
    """One row per live café: views, started, bookings, last week's views. The index of the report."""
    start = week_start_of(week)
    lo, hi = _bounds(start)
    plo, phi = _bounds(start - timedelta(days=7))
    cafes = (await db.execute(
        select(Cafe.id, Cafe.name, Cafe.city).where(Cafe.is_active.is_(True), Cafe.verification_status == VerificationStatus.VERIFIED, not_demo_cafe()).order_by(Cafe.name)
    )).all()

    async def per_cafe(event_type: str, a: datetime, b: datetime) -> dict[str, int]:
        return {str(c): n for c, n in (await db.execute(
            select(AnalyticsEvent.cafe_id, func.count(func.distinct(AnalyticsEvent.session_id)))
            .where(AnalyticsEvent.event_type == event_type, AnalyticsEvent.cafe_id.is_not(None), AnalyticsEvent.created_at >= a, AnalyticsEvent.created_at < b)
            .group_by(AnalyticsEvent.cafe_id)
        )).all()}

    views, prev, started = await per_cafe("venue_viewed", lo, hi), await per_cafe("venue_viewed", plo, phi), await per_cafe("booking_flow_started", lo, hi)
    bookings = {str(c): n for c, n in (await db.execute(
        select(Booking.cafe_id, func.count()).where(Booking.status.in_(PAID_BOOKING), Booking.created_at >= lo, Booking.created_at < hi).group_by(Booking.cafe_id)
    )).all()}
    rows = [{"cafeId": str(i), "name": n, "city": c, "views": views.get(str(i), 0), "viewsLastWeek": prev.get(str(i), 0),
             "started": started.get(str(i), 0), "bookings": bookings.get(str(i), 0)} for i, n, c in cafes]
    rows.sort(key=lambda r: (-r["views"], -r["bookings"], r["name"]))
    return {"week": {"start": start.isoformat(), "end": (start + timedelta(days=6)).isoformat()}, "cafes": rows}


def report_csv(r: dict[str, Any]) -> str:
    """Flat CSV of one report: section, label, value, extra. Opens in Sheets as-is."""
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["section", "label", "value", "extra"])
    w.writerow(["cafe", r["cafe"]["name"], r["cafe"]["city"], f'{r["week"]["start"]} to {r["week"]["end"]}'])
    for k in ("views", "viewsLastWeek", "startedBooking", "bookingsMade", "bookingsLastWeek", "revenue", "viewToBookPct", "sessionsPlayed", "noShows", "skippedOnList"):
        w.writerow(["numbers", k, r[k], ""])
    for s in r["emptySlots"]:
        w.writerow(["empty_slot", f'{s["day"]} {s["hour"]:02d}:00', s["avgSeatsBooked"], f'fill {s["fillPct"]}%' if s["fillPct"] is not None else ""])
    for s in r["searchesInCity"]["top"]:
        w.writerow(["search", s["label"], s["count"], ""])
    for s in r["searchesInCity"]["noResults"]:
        w.writerow(["search_no_result", s["label"], s["count"], ""])
    for key in ("squadFromBookings", "gamesFromBookings", "gamesTheySay", "squadTheySay", "snacksTheySay", "whenTheySay"):
        for s in r["whoBooks"][key]:
            w.writerow([key, s["label"], s["count"], ""])
    return out.getvalue()
