"""Admin > People: who dropped out, who is warm, one person's whole timeline.

Plain-language rows an admin can act on: ring them, ask what happened. Contact
details are masked here; revealing one is a separate, logged call
(api/v1/admin_behaviour.py).
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.demo import demo_cafe_ids, not_demo_user
from app.models.analytics_event import AnalyticsEvent
from app.models.booking import Booking
from app.models.cafe import Cafe
from app.models.tracking_consent import TrackingConsent
from app.models.user import User, UserRole
from app.services import person_facts
from app.services.conversion_report import PAID_BOOKING

CHASE_AFTER_DAYS = 14
NEW_SIGNUP_GRACE = timedelta(hours=2)
PAID_AROUND = timedelta(minutes=5)
# Events that say something about intent; page_exit/ui_action noise is skipped for "last step".
STEP_LABEL = {
    "page_view": "Looked at a page", "search_performed": "Searched", "venue_viewed": "Opened a café",
    "filter_applied": "Used a filter", "cafe_skipped": "Scrolled past cafés", "booking_flow_started": "Started a booking",
    "slot_selected": "Picked a time", "checkout_login_shown": "Asked to sign in at checkout", "payment_opened": "Opened payment",
    "payment_failed": "Payment failed", "payment_dismissed": "Closed payment", "booking_completed": "Paid",
    "booking_confirmed": "Booking confirmed", "visit_completed": "Played their session", "no_show": "Didn't show up",
    "booking_cancelled": "Cancelled a booking", "rating_submitted": "Rated a café", "booking_abandoned": "Left without paying",
    "slot_looking": "Looked at free times", "signin_completed": "Signed in", "app_opened": "Opened KHEL-O", "share_created": "Shared a link",
}
NOISE = {"page_exit", "ui_action", "cafe_skipped", "app_opened"}
ABANDON_STEP = {"started": "after starting a booking", "slot": "after picking a time", "login": "at the sign-in step", "payment": "at payment"}


def mask_phone(p: str | None) -> str | None:
    d = re.sub(r"\D", "", p or "")
    return f"{d[:2]}••••{d[-4:]}" if len(d) >= 8 else ("••••" if d else None)


def mask_email(e: str | None) -> str | None:
    if not e or "@" not in e:
        return None
    name, dom = e.split("@", 1)
    return f"{name[:1]}••••@{dom}"


def _aware(dt: datetime | None) -> datetime | None:
    return None if dt is None else (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc))


def _checkout(meta: dict[str, Any], cafe_name: str | None) -> str:
    """What was on their booking screen: setup, slot, players, price, and what stopped them."""
    n, h, total = meta.get("players"), meta.get("hours"), meta.get("total")
    bits = ["Left the booking screen" if meta.get("action") == "bk_left" else "On the booking screen", cafe_name, meta.get("tier"),
            " ".join(str(x) for x in (meta.get("date"), str(meta.get("time") or "")[:5]) if x),
            f"{h:g} hr" if isinstance(h, (int, float)) else None,
            f"{n} player{'s' if n != 1 else ''}" if isinstance(n, int) else None,
            f"₹{total:g}" if isinstance(total, (int, float)) else None,
            f"screen said: {str(meta['blocked']).replace('_', ' ')}" if meta.get("blocked") else None,
            f"saw error: {meta['error']}" if meta.get("error") else None]
    return " · ".join(str(b) for b in bits if b)


def describe(event_type: str, meta: dict[str, Any], cafe_name: str | None) -> str:
    base = STEP_LABEL.get(event_type, event_type.replace("_", " ").capitalize())
    at = f" · {cafe_name}" if cafe_name else ""
    if event_type == "page_view":
        return f"{base} · {meta.get('path', '')}"
    if event_type == "ui_action" and meta.get("action") in ("bk_state", "bk_left"):
        return _checkout(meta, cafe_name)
    if event_type == "ui_action" and str(meta.get("action") or "").endswith("_shown"):
        return "Was shown · " + str(meta["action"]).removesuffix("_shown").replace("_", " ")  # we did this, they didn't tap
    if event_type == "slot_looking":
        return " · ".join(str(x) for x in (base, cafe_name, meta.get("tier"), meta.get("date"), meta.get("time")) if x)
    if event_type == "ui_action":
        return "Tapped · " + (str(meta.get("action") or "something").replace("_", " "))
    if event_type == "page_exit":
        return f"Left {meta.get('path', 'a page')}".strip()
    if event_type == "search_performed":
        q = (meta.get("queryText") or "").strip()
        return f'{base} "{q}" · {int(meta.get("resultCount") or 0)} results' if q else f"{base} · {int(meta.get('resultCount') or 0)} results"
    if event_type == "filter_applied":
        return f"{base} · {meta.get('type')}: {meta.get('value')}"
    if event_type == "slot_selected":
        return f"{base} · {meta.get('time')} on {meta.get('date')}{at}"
    if event_type == "booking_abandoned":
        return f"{base} {ABANDON_STEP.get(meta.get('step'), '')}{at}".strip()
    if event_type == "booking_cancelled":
        return f"{base}{at}" + (f" · \"{meta['reason']}\"" if meta.get("reason") else "")
    if event_type == "rating_submitted":
        return f"{base}{at} · {meta.get('rating')}★"
    if event_type == "payment_failed" and meta.get("reason"):
        return f"{base}{at} · {meta['reason']}"
    return f"{base}{at}"


async def _cafe_names(db: AsyncSession) -> dict[str, str]:
    return {str(i): n for i, n in (await db.execute(select(Cafe.id, Cafe.name))).all()}


async def _last_events(db: AsyncSession, user_ids: list[uuid.UUID], names: dict[str, str]) -> dict[uuid.UUID, dict[str, Any]]:
    """Most recent meaningful thing each person did."""
    if not user_ids:
        return {}
    rows = (await db.execute(
        select(AnalyticsEvent.user_id, AnalyticsEvent.event_type, AnalyticsEvent.event_metadata, AnalyticsEvent.cafe_id, AnalyticsEvent.created_at)
        .where(AnalyticsEvent.user_id.in_(user_ids), AnalyticsEvent.created_at >= datetime.now(timezone.utc) - timedelta(days=120))
        .order_by(AnalyticsEvent.created_at.desc())
    )).all()
    out: dict[uuid.UUID, dict[str, Any]] = {}
    for uid, et, meta, cid, at in rows:
        row = out.setdefault(uid, {"lastActivityAt": _aware(at), "lastStep": None})
        if row["lastStep"] is None and et not in NOISE:
            row["lastStep"] = describe(et, meta or {}, names.get(str(cid)) if cid else None)
    return out


def _row(u: User, reason: str, extra: dict[str, Any]) -> dict[str, Any]:
    return {
        "userId": str(u.id), "name": u.full_name, "city": u.city, "signedUpAt": _aware(u.created_at).isoformat(),
        "reason": reason, "phone": mask_phone(u.phone_number), "email": mask_email(u.email), **extra,
    }


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


async def tracking_start(db: AsyncSession) -> datetime | None:
    """When sign-ups began carrying the activity notice. "Never searched" is only fair after this."""
    return _aware((await db.execute(select(func.min(TrackingConsent.created_at)).where(TrackingConsent.source == "signup"))).scalar())


async def dropouts(db: AsyncSession, days: int = 30, limit: int = 100, now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(timezone.utc)
    since = now - timedelta(days=days)
    names = await _cafe_names(db)
    rows: list[dict[str, Any]] = []

    # A) started a booking and never paid afterwards
    starts = (await db.execute(
        select(AnalyticsEvent.user_id, func.max(AnalyticsEvent.created_at), func.count())
        .where(AnalyticsEvent.event_type == "booking_flow_started", AnalyticsEvent.user_id.is_not(None), AnalyticsEvent.created_at >= since)
        .group_by(AnalyticsEvent.user_id)
    )).all()
    paid_at = dict((await db.execute(
        select(Booking.gamer_id, func.max(Booking.created_at))
        .where(Booking.status.in_(PAID_BOOKING), Booking.cafe_id.not_in(demo_cafe_ids())).group_by(Booking.gamer_id)
    )).all())
    stuck = {uid: (_aware(last), n) for uid, last, n in starts if not paid_at.get(uid) or _aware(paid_at[uid]) < _aware(last)}
    users = {u.id: u for u in (await db.execute(
        select(User).where(User.id.in_(list(stuck) or [uuid.uuid4()]), not_demo_user(), User.is_active.is_(True), User.deleted_at.is_(None))
    )).scalars().all()}
    last = await _last_events(db, list(users), names)
    abandon = {}
    for uid, meta, cid, at in (await db.execute(
        select(AnalyticsEvent.user_id, AnalyticsEvent.event_metadata, AnalyticsEvent.cafe_id, AnalyticsEvent.created_at)
        .where(AnalyticsEvent.event_type == "booking_abandoned", AnalyticsEvent.user_id.in_(list(users) or [uuid.uuid4()]))
        .order_by(AnalyticsEvent.created_at)
    )).all():
        abandon[uid] = (meta or {}, cid)
    for uid, u in users.items():
        meta, cid = abandon.get(uid, ({}, None))
        where = ABANDON_STEP.get(meta.get("step"), "")
        cafe = names.get(str(cid)) if cid else None
        reason = "Started a booking, never paid" + (f" ({cafe})" if cafe else "") + (f", stopped {where}" if where else "")
        l = last.get(uid, {})
        rows.append(_row(u, reason, {"kind": "started_booking", "tries": stuck[uid][1], "lastActivityAt": _iso(l.get("lastActivityAt") or stuck[uid][0]),
                                      "lastStep": l.get("lastStep")}))

    # B) signed up (after the notice went in) and never searched
    start = await tracking_start(db)
    if start is not None:
        searched = set((await db.execute(
            select(AnalyticsEvent.user_id).where(AnalyticsEvent.event_type == "search_performed", AnalyticsEvent.user_id.is_not(None)).distinct()
        )).scalars().all())
        cand = (await db.execute(
            select(User).where(User.created_at >= max(start, since), User.created_at <= now - NEW_SIGNUP_GRACE, User.role == UserRole.GAMER,
                               User.is_active.is_(True), User.deleted_at.is_(None), not_demo_user())
        )).scalars().all()
        cand = [u for u in cand if u.id not in searched and u.id not in stuck and not paid_at.get(u.id)]
        last2 = await _last_events(db, [u.id for u in cand], names)
        for u in cand:
            l = last2.get(u.id, {})
            rows.append(_row(u, "Signed up, never searched", {"kind": "never_searched", "tries": 0,
                                                                "lastActivityAt": _iso(l.get("lastActivityAt")), "lastStep": l.get("lastStep") or "Signed up"}))

    rows.sort(key=lambda r: r["lastActivityAt"] or r["signedUpAt"], reverse=True)
    return {"rows": rows[:limit], "total": len(rows), "days": days,
            "neverSearchedSince": _iso(start), "note": None if start else "No one has signed up under the activity notice yet, so 'never searched' is empty."}


async def warm(db: AsyncSession, limit: int = 100, order: str = "recent", chase_only: bool = False, now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(timezone.utc)
    names = await _cafe_names(db)
    agg = (await db.execute(
        select(Booking.gamer_id, func.count(), func.max(Booking.created_at))
        .where(Booking.status.in_(PAID_BOOKING), Booking.cafe_id.not_in(demo_cafe_ids())).group_by(Booking.gamer_id)
    )).all()
    users = {u.id: u for u in (await db.execute(
        select(User).where(User.id.in_([a[0] for a in agg] or [uuid.uuid4()]), not_demo_user(), User.is_active.is_(True), User.deleted_at.is_(None))
    )).scalars().all()}
    last = await _last_events(db, list(users), names)
    rows = []
    for uid, n, last_booking in agg:
        u = users.get(uid)
        if not u:
            continue
        l = last.get(uid, {})
        latest = max([d for d in (l.get("lastActivityAt"), _aware(last_booking)) if d])
        idle = (now - latest).days
        chase = idle >= CHASE_AFTER_DAYS
        if chase_only and not chase:
            continue
        rows.append(_row(u, f"{n} booking{'s' if n != 1 else ''}", {"kind": "warm", "bookings": n, "lastBookingAt": _iso(_aware(last_booking)),
                                                                       "lastActivityAt": latest.isoformat(), "lastStep": l.get("lastStep") or "Booked",
                                                                       "idleDays": idle, "chaseNow": chase}))
    rows.sort(key=lambda r: r["lastActivityAt"], reverse=(order != "idle"))
    return {"rows": rows[:limit], "total": len(rows), "chaseAfterDays": CHASE_AFTER_DAYS}


async def timeline(db: AsyncSession, user_id: uuid.UUID, limit: int = 400) -> dict[str, Any]:
    u = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if u is None:
        return {}
    names = await _cafe_names(db)
    ev = (await db.execute(
        select(AnalyticsEvent).where(AnalyticsEvent.user_id == user_id).order_by(AnalyticsEvent.created_at.desc()).limit(limit)
    )).scalars().all()
    paid = [(b_cafe, _aware(at)) for b_cafe, at in (await db.execute(
        select(Booking.cafe_id, Booking.created_at).where(Booking.gamer_id == user_id, Booking.status.in_(PAID_BOOKING)))).all()]
    items: list[dict[str, Any]] = []
    for e in ev:
        if e.event_type == "page_exit":
            continue
        meta = dict(e.event_metadata or {})
        # Around a booking they paid for, "left without paying" is false, and "full" only means their own booking filled it.
        if any(c == e.cafe_id and -timedelta(minutes=1) <= _aware(e.created_at) - at <= PAID_AROUND for c, at in paid):
            if e.event_type == "booking_abandoned":
                continue
            if any(c == e.cafe_id and _aware(e.created_at) >= at for c, at in paid):
                meta.pop("blocked", None)
        text = describe(e.event_type, meta, names.get(str(e.cafe_id)) if e.cafe_id else None)
        if items and items[-1]["text"] == text:   # the same tap ten times is one line, "×10"
            items[-1]["times"] += 1
            continue
        items.append({"at": _aware(e.created_at).isoformat(), "type": e.event_type, "text": text, "times": 1,
                      "device": e.device, "derived": bool((e.event_metadata or {}).get("derived"))})
    facts = (await person_facts.player_facts(db, [u.id])).get(u.id, {})
    owned = (await db.execute(select(Cafe.id).where(Cafe.owner_id == u.id, Cafe.is_lead_listing.is_(False)))).scalars().all()
    prefs = u.preferences or {}
    return {
        "user": {"userId": str(u.id), "name": u.full_name, "city": u.city, "signedUpAt": _aware(u.created_at).isoformat(), "phone": mask_phone(u.phone_number),
                 "email": mask_email(u.email), "source": u.acquisition_source, "campaign": u.acquisition_campaign,
                 "role": getattr(u.role, "value", u.role), "signIn": "Google" if u.google_id else "Email and password",
                 "favouriteGames": prefs.get("favoriteGames") or [], "activities": prefs.get("activities") or []},
        "facts": facts,
        "events": items,
        "bookings": await person_facts.bookings_of(db, u.id),
        "requests": await person_facts.requests_of(db, u.id),
        "alsoDid": await person_facts.also_did(db, u.id),
        "ownsCafes": list((await person_facts.cafe_contacts(db, owned)).values()),
    }
