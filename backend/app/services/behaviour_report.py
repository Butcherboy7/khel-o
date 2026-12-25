"""People funnel for Admin > Analytics > Behaviour.

One report for a date range: how many people got from first visit to showing up,
which cafés are looked at but not booked, when and where activity happens, and
what people search for. Event steps count people (browser sessions, bots and our
own devices left out); paid and showed-up come from the database, never from a
browser event.

`build_behaviour` is pure (rows in, dict out) so it is tested without a database.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.demo import demo_cafe_ids, not_demo_user
from app.models.analytics_event import AnalyticsEvent
from app.models.booking import Booking, BookingStatus
from app.models.cafe import Cafe
from app.models.drop import DropReservation
from app.models.user import User
from app.services.conversion_report import (
    PAID_BOOKING, PAID_DROP, Ev, Session, _collapse_searches, _pct, real_sessions,
)

IST = timezone(timedelta(hours=5, minutes=30))
SHOWED_UP_BOOKING = {BookingStatus.CHECKED_IN, BookingStatus.ACTIVE, BookingStatus.COMPLETED}
SHOWED_UP_DROP = {"checked_in"}
MAX_DAYS = 180


@dataclass
class BookingRow:
    cafe_id: str | None
    paid: bool
    showed_up: bool
    at: datetime


# The one-tap questions on Explore and the city pages (frontend/src/lib/quickAsk.ts holds the same keys).
QUICK_QUESTIONS: dict[str, tuple[str, dict[str, str]]] = {
    "game": ("What do you play most?", {"gta6": "GTA 6", "valorant": "Valorant", "eafc": "EA FC", "cod": "Call of Duty", "other": "Something else"}),
    "squad": ("How many of you usually play?", {"1": "Just me", "2": "2 of us", "3_4": "3 or 4", "5_plus": "5 or more"}),
    "budget": ("What feels fair for an hour?", {"u100": "Under ₹100", "100_150": "₹100 to ₹150", "150_200": "₹150 to ₹200", "200_plus": "Over ₹200"}),
    "time": ("When do you usually play?", {"weekday_eve": "Weekday evenings", "weekend_day": "Weekend days", "weekend_night": "Weekend nights", "late": "Late night"}),
    "drink": ("What do you drink while you play?", {"energy": "Energy drink", "chai_coffee": "Chai or coffee", "cold": "Cold drink", "nothing": "Nothing"}),
    "own": ("What do you have at home?", {"ps5": "PS5", "xbox": "Xbox", "pc": "Gaming PC", "none": "None of these"}),
}


def _saw_cafe(s: Session) -> bool:
    return s.has("venue_viewed") or any(str(v.meta.get("path", "")).startswith("/cafe/") for v in s.views)


def _session_city(s: Session) -> str:
    for e in s.events:
        c = e.meta.get("city")
        if isinstance(c, str) and c.strip():
            return c.strip()
    return "Not known"


def build_behaviour(
    events: Iterable[Ev],
    bookings: list[BookingRow],
    *,
    signups: int,
    cafes: dict[str, tuple[str, str]],
    days: int,
) -> dict[str, Any]:
    real, bots = real_sessions(events)
    n = len(real)

    searched = sum(1 for s in real if s.has("search_performed"))
    opened = sum(1 for s in real if _saw_cafe(s))
    started = sum(1 for s in real if s.has("booking_flow_started") or s.has("ui_action", "drop_block_selected"))
    paid = sum(1 for b in bookings if b.paid)
    showed = sum(1 for b in bookings if b.showed_up)
    # Searching is one way to reach a café, not a gate: people also open one from the
    # list or a link. So "Searched" and "Opened a café" are both measured against
    # visitors, and the booking steps against the step they follow ("of" says which).
    steps = [
        {"key": "visit", "label": "Visited KHEL-O", "people": n, "of": None},
        {"key": "search", "label": "Searched", "people": searched, "of": "visit"},
        {"key": "cafe", "label": "Opened a café", "people": opened, "of": "visit"},
        {"key": "start", "label": "Started a booking", "people": started, "of": "cafe"},
        {"key": "paid", "label": "Paid", "people": paid, "of": "start", "fromDatabase": True},
        {"key": "showed", "label": "Showed up", "people": showed, "of": "paid", "fromDatabase": True},
    ]
    by_key = {st["key"]: st for st in steps}
    for st in steps:
        parent = by_key.get(st["of"]) if st["of"] else None
        # A step bigger than the one above it (bookings made before the browser tracked that step, or by a
        # route we do not watch) has no honest percentage: say so instead of showing 300%.
        st["notComparable"] = bool(parent and st["people"] > parent["people"])
        st["fromPrevious"] = None if st["notComparable"] else (_pct(st["people"], parent["people"]) if parent else None)
        st["lost"] = max(0, parent["people"] - st["people"]) if parent else 0

    # ---- cafés: looked at vs booked ------------------------------------
    viewed: dict[str, set[str]] = defaultdict(set)
    began: dict[str, set[str]] = defaultdict(set)
    skipped: Counter[str] = Counter()
    for s in real:
        for e in s.events:
            if e.type == "venue_viewed" and e.cafe:
                viewed[e.cafe].add(s.id)
            elif e.type == "booking_flow_started" and e.cafe:
                began[e.cafe].add(s.id)
            elif e.type == "cafe_skipped":
                for cid in (e.meta.get("cafeIds") or [])[:20]:
                    skipped[str(cid)] += 1
    paid_by: Counter[str] = Counter(b.cafe_id for b in bookings if b.paid and b.cafe_id)
    showed_by: Counter[str] = Counter(b.cafe_id for b in bookings if b.showed_up and b.cafe_id)
    ids = set(viewed) | set(paid_by) | set(skipped)
    cafe_rows = []
    for cid in ids:
        name, city = cafes.get(cid, ("(unknown café)", ""))
        v = len(viewed.get(cid, ()))
        cafe_rows.append({
            "cafeId": cid, "name": name, "city": city,
            "viewed": v, "started": len(began.get(cid, ())), "booked": paid_by.get(cid, 0),
            "showedUp": showed_by.get(cid, 0), "skipped": skipped.get(cid, 0),
            "viewToBook": _pct(paid_by.get(cid, 0), v),
        })
    cafe_rows.sort(key=lambda r: (-r["viewed"], -r["booked"]))

    # ---- when and where ------------------------------------------------
    hour_sessions: Counter[int] = Counter()
    for s in real:
        hour_sessions[s.views[0].at.astimezone(IST).hour] += 1
    hour_paid: Counter[int] = Counter(b.at.astimezone(IST).hour for b in bookings if b.paid)
    hours = [{"hour": h, "sessions": hour_sessions.get(h, 0), "booked": hour_paid.get(h, 0)} for h in range(24)]

    by_city: dict[str, dict[str, int]] = defaultdict(lambda: {"sessions": 0, "started": 0})
    for s in real:
        row = by_city[_session_city(s)]
        row["sessions"] += 1
        row["started"] += int(s.has("booking_flow_started") or s.has("ui_action", "drop_block_selected"))
    areas = sorted(({"city": k, **v, "startRate": _pct(v["started"], v["sessions"])} for k, v in by_city.items()), key=lambda r: -r["sessions"])

    # ---- searches and filters ------------------------------------------
    typed: Counter[str] = Counter()
    zero: dict[str, dict[str, Any]] = {}
    for s in real:
        for e in _collapse_searches([e for e in s.events if e.type == "search_performed"]):
            q = " ".join(e.meta["queryText"].strip().lower().split())[:60]
            typed[q] += 1
            if int(e.meta.get("resultCount") or 0) == 0:
                z = zero.setdefault(q, {"query": q, "times": 0, "cities": set()})
                z["times"] += 1
                if e.meta.get("city"):
                    z["cities"].add(str(e.meta["city"]))
    zero_rows = sorted(({**z, "cities": sorted(z["cities"])} for z in zero.values()), key=lambda r: -r["times"])[:20]
    filters: Counter[str] = Counter()
    for s in real:
        seen: set[str] = set()
        for e in s.events:
            if e.type == "filter_applied" and e.meta.get("type"):
                seen.add(f"{e.meta['type']}: {e.meta.get('value')}")
        filters.update(seen)

    # ---- one-tap questions ----------------------------------------------
    # One answer per browser per question (the latest). Unknown keys are dropped: the endpoint is open to anyone.
    said: dict[tuple[str, str], str] = {}
    for s in sorted(real, key=lambda s: s.views[0].at):
        for e in s.events:
            if e.type == "ui_action" and e.meta.get("action") == "quick_answer":
                qk, a = str(e.meta.get("q")), str(e.meta.get("a"))
                if a in QUICK_QUESTIONS.get(qk, ("", {}))[1]:
                    said[(s.id, qk)] = a
    per_q: dict[str, Counter[str]] = defaultdict(Counter)
    for (_, qk), a in said.items():
        per_q[qk][a] += 1
    quick = [
        {"key": k, "question": text, "people": sum(per_q[k].values()),
         "answers": [{"answer": label, "people": per_q[k][a], "share": _pct(per_q[k][a], sum(per_q[k].values()))} for a, label in opts.items()]}
        for k, (text, opts) in QUICK_QUESTIONS.items() if per_q[k]
    ]

    return {
        "quickAnswers": quick,
        "days": days,
        "headline": {"visitors": n, "signups": signups, "paid": paid, "showedUp": showed, "instantBounces": len(bots)},
        "funnel": steps,
        "cafes": cafe_rows[:40],
        "hours": hours,
        "areas": areas[:15],
        "searches": {"top": [{"query": q, "times": c} for q, c in typed.most_common(20)], "zeroResults": zero_rows},
        "filters": [{"filter": k, "people": c} for k, c in filters.most_common(15)],
    }


def window(start: date | None, end: date | None) -> tuple[date, date, datetime, datetime]:
    """Inclusive IST dates -> UTC bounds. Default: the last 30 days, never more than 180."""
    end = end or datetime.now(IST).date()
    start = start or end - timedelta(days=29)
    if start > end:
        start, end = end, start
    if (end - start).days >= MAX_DAYS:
        start = end - timedelta(days=MAX_DAYS - 1)
    lo = datetime.combine(start, time.min, tzinfo=IST).astimezone(timezone.utc)
    hi = datetime.combine(end + timedelta(days=1), time.min, tzinfo=IST).astimezone(timezone.utc)
    return start, end, lo, hi


async def behaviour_report(db: AsyncSession, start: date | None = None, end: date | None = None) -> dict[str, Any]:
    start, end, lo, hi = window(start, end)
    rows = (await db.execute(
        select(AnalyticsEvent.session_id, AnalyticsEvent.event_type, AnalyticsEvent.created_at,
               AnalyticsEvent.event_metadata, AnalyticsEvent.user_id, AnalyticsEvent.cafe_id)
        .where(AnalyticsEvent.created_at >= lo, AnalyticsEvent.created_at < hi)
    )).all()
    events = [Ev(r[0], r[1], r[2], r[3] or {}, str(r[4]) if r[4] else None, str(r[5]) if r[5] else None) for r in rows]

    brows = (await db.execute(
        select(Booking.cafe_id, Booking.status, Booking.created_at)
        .where(Booking.created_at >= lo, Booking.created_at < hi, Booking.cafe_id.not_in(demo_cafe_ids()))
    )).all()
    bookings = [
        BookingRow(str(r[0]), r[1] in PAID_BOOKING, r[1] in SHOWED_UP_BOOKING, r[2])
        for r in brows
    ]
    drows = (await db.execute(
        select(DropReservation.status, DropReservation.created_at)
        .where(DropReservation.created_at >= lo, DropReservation.created_at < hi, DropReservation.source == "online")
    )).all()
    bookings += [BookingRow(None, r[0] in PAID_DROP, r[0] in SHOWED_UP_DROP, r[1]) for r in drows]

    signups = len((await db.execute(
        select(User.id).where(User.created_at >= lo, User.created_at < hi, not_demo_user(), User.deleted_at.is_(None))
    )).all())
    cafes = {str(r[0]): (r[1], r[2]) for r in (await db.execute(select(Cafe.id, Cafe.name, Cafe.city))).all()}
    report = build_behaviour(events, bookings, signups=signups, cafes=cafes, days=(end - start).days + 1)
    report["from"], report["to"] = start.isoformat(), end.isoformat()
    return report
