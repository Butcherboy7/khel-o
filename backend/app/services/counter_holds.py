"""Event holds and the "set aside" list for the Counter.

A hold takes machines off the table for a stretch of time (an event, a private booking). It feeds the same
seat maths as online booking (counter_service.counter_intervals), so Khelo cannot sell those seats. A hold
never cancels anyone: it refuses, and says who is in the way, when a paid Khelo booking or a customer
already has those machines in that time.
"""
from __future__ import annotations

import uuid as _uuid
from datetime import date, timedelta
from typing import Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, NotFoundException
from app.core.time import now_ist
from app.models.booking import Booking, BookingStatus, SEAT_HOLDING_STATUSES
from app.models.counter import CounterHold, CounterSession
from app.models.hardware_tier import HardwareTier
from app.models.user import User
from app.services.counter_service import (
    DAY_MIN, effective_end_min, free_seats, held_released, link_overdue, lock_tier, _utc, paid_total, span, tier_machines, to_time,
)


def _t12(minute: int) -> str:
    minute = minute % DAY_MIN
    h, m = divmod(minute, 60)
    return f"{(h % 12) or 12}{'' if m == 0 else ':%02d' % m} {'AM' if h < 12 else 'PM'}"


async def create_holds(db: AsyncSession, cafe_id: UUID, user: User, *, items: list[dict], day: date,
                       from_min: int, to_min: int, reason: str, show_public: bool) -> dict:
    now = now_ist()
    reason = (reason or "").strip()
    if len(reason) < 2:
        raise BadRequestException("Give a short reason, for example Tekken night.", "NEED_REASON")
    if not items:
        raise BadRequestException("Pick at least one setup.", "NEED_SETUP")
    if day < now.date():
        raise BadRequestException("That day has passed.", "BAD_DATE")
    if day > now.date() + timedelta(days=180):
        raise BadRequestException("Holds can be made up to 6 months ahead.", "TOO_FAR")
    if not (0 <= from_min < DAY_MIN) or not (0 < to_min <= DAY_MIN) or to_min <= from_min:
        raise BadRequestException("The end time must be after the start time, on the same day.", "BAD_TIME")
    group = _uuid.uuid4()
    made: list[CounterHold] = []
    lost_online: dict[str, int] = {}
    problems: list[str] = []
    seen: set = set()
    for it in sorted(items, key=lambda x: str(x["tier_id"])):
        if it["tier_id"] in seen:
            continue
        seen.add(it["tier_id"])
        tier = await lock_tier(db, it["tier_id"])
        if tier.cafe_id != cafe_id:
            raise NotFoundException("That setup is not yours.")
        machines = await tier_machines(db, tier)
        working = [m for m in machines if not m["off"]]
        nos = it.get("machine_nos")
        if nos is not None:
            valid = {m["no"] for m in working}
            nos = sorted({int(n) for n in nos if int(n) in valid})
            if not nos:
                raise BadRequestException("Pick at least one working machine.", "NEED_MACHINE")
            if len(nos) == len(working):
                nos = None
        chosen = working if nos is None else [m for m in working if m["no"] in nos]
        chosen_nos = {m["no"] for m in chosen}
        # 1. customers and walk-ins on those exact machines
        busy = (await db.execute(select(CounterSession).where(
            CounterSession.tier_id == tier.id, CounterSession.session_date == day,
            CounterSession.status.in_(("held", "playing"))))).scalars().all()
        hit = False
        for r in busy:
            if held_released(r, now) or r.machine_no not in chosen_nos:
                continue
            rs_, re_ = span(r.start_time, r.end_time)
            if rs_ < to_min and effective_end_min(r, now) > from_min:
                lab = next((m["label"] for m in chosen if m["no"] == r.machine_no), tier.name)
                problems.append(f"{lab}: {r.guest_name or 'a customer'} {_t12(rs_)} to {_t12(re_)}")
                hit = True
        # 2. paid Khelo bookings are not tied to one machine, so check the seat count
        free = await free_seats(db, tier, day, from_min, to_min)
        if free < len(chosen):
            bks = (await db.execute(select(Booking, User.full_name).join(User, User.id == Booking.gamer_id).where(
                Booking.hardware_tier_id == tier.id, Booking.session_date == day,
                Booking.status.in_(SEAT_HOLDING_STATUSES)))).all()
            for b, gname in bks:
                bs, be = span(b.start_time, b.end_time)
                if bs < to_min and be > from_min:
                    problems.append(f"Khelo booking {(gname or 'customer').split(' ')[0]} {_t12(bs)} to {_t12(be)} ({tier.name})")
                    hit = True
            if not hit:
                problems.append(f"{tier.name}: not enough free machines in that time")
        made.append(CounterHold(
            group_id=group, cafe_id=cafe_id, tier_id=tier.id, machine_nos=nos, seats=len(chosen), hold_date=day,
            start_time=to_time(from_min), end_time=to_time(min(to_min, DAY_MIN - 1)), reason=reason[:80],
            show_public=bool(show_public), created_by=user.id))
        reserved = max(0, int(tier.total_seats or 0) - int(tier.app_bookable_seats or 0))
        lost_online[tier.name] = min(int(tier.app_bookable_seats or 0), max(0, len(chosen) - reserved))
    if problems:
        uniq = list(dict.fromkeys(problems))[:6]
        raise BadRequestException("Someone already has these machines in that time. " + "; ".join(uniq) +
                                  ". Move or finish them first, or pick another time.", "HOLD_CONFLICT")
    for h in made:
        db.add(h)
    await db.flush()
    return {"id": str(made[0].id), "online_seats_blocked": lost_online}


async def cancel_hold_group(db: AsyncSession, cafe_id: UUID, hold_id: UUID) -> None:
    h = (await db.execute(select(CounterHold).where(CounterHold.id == hold_id, CounterHold.cafe_id == cafe_id))).scalars().first()
    if not h:
        raise NotFoundException("Hold not found.")
    rows = (await db.execute(select(CounterHold).where(CounterHold.group_id == h.group_id, CounterHold.cafe_id == cafe_id))).scalars().all()
    for r in rows:
        r.status = "cancelled"


def _collapse_groups(rows: list[dict]) -> list[dict]:
    """A group is one reservation per machine. Show it as one row: a paid group is one booking, an unpaid group is
    the rows that share a customer, day, time and setup. `ids` lists every reservation behind a row."""
    out: list[dict] = []
    by_booking: dict = {}
    by_key: dict = {}
    for row in rows:
        row["ids"] = [row["id"]]
        row["count"] = 1
        if row["pay"]:
            k = row["pay"]["booking_id"]
            if k in by_booking:
                by_booking[k]["ids"].append(row["id"])
                continue
            by_booking[k] = row
        elif row["name"] or row["phone"]:
            k = (row["tier_id"], row["date"], row["from"], row["to"], row["name"], row["phone"])
            if k in by_key:
                g = by_key[k]
                g["ids"].append(row["id"])
                g["count"] += 1
                g["machine"] = f"{g['count']} machines"
                continue
            by_key[k] = row
        out.append(row)
    return out


async def upcoming_for_cafe(db: AsyncSession, cafe_id: UUID, today: date) -> dict:
    """Everything the café has set aside from today on: free reservations and event holds."""
    now = now_ist()
    tiers = {t.id: t for t in (await db.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe_id))).scalars().all()}
    labels: dict[UUID, dict[int, str]] = {}

    async def lab(tid: UUID, no: int) -> str:
        if tid not in labels:
            labels[tid] = {m["no"]: m["label"] for m in await tier_machines(db, tiers[tid])}
        return labels[tid].get(no, f"{tiers[tid].name} {no}")

    ress = (await db.execute(select(CounterSession).where(
        CounterSession.cafe_id == cafe_id, CounterSession.status == "held", CounterSession.session_date >= today)
        .order_by(CounterSession.session_date, CounterSession.start_time))).scalars().all()
    from app.services.counter_service import link_states
    linked = await link_states(db, ress)
    reservations = []
    for r in ress:
        if r.tier_id not in tiers:
            continue
        st, b = linked.get(r.id, ("none", None))
        if st == "gone":
            continue
        if st in ("none", "stale") and held_released(r, now):
            continue
        if st == "stale" and link_overdue(r):
            continue   # opened the link, never paid, and it has run out
        row = {
            "id": str(r.id), "tier_id": str(r.tier_id), "date": r.session_date.isoformat(), "from": r.start_time.strftime("%H:%M"),
            "to": r.end_time.strftime("%H:%M"), "minutes": r.planned_minutes, "machine": await lab(r.tier_id, r.machine_no),
            "setup": tiers[r.tier_id].name, "name": r.guest_name, "phone": r.guest_phone, "reserved_for": r.reserved_for,
            "paid": float(paid_total(r.payments)), "pay": None,
            "link_expires_at": _utc(r.pay_link_expires_at).isoformat() if r.pay_link_expires_at else None,
        }
        if st in ("paying", "paid") and b is not None:
            # The booking is the truth now: whatever length or time the customer chose shows here.
            g = await db.get(User, b.gamer_id)
            if g is not None:
                row["name"] = (g.full_name or "").strip() or row["name"]
                row["phone"] = g.phone_number or row["phone"]
            row["ref"] = b.booking_reference
            row.update({"date": b.session_date.isoformat(), "from": b.start_time.strftime("%H:%M"), "to": b.end_time.strftime("%H:%M"),
                        "minutes": int(round(float(b.duration_hours) * 60)), "machine": f"{b.seats_count or 1} seat" + ("s" if (b.seats_count or 1) > 1 else ""),
                        "pay": {"state": st, "reference": b.booking_reference, "amount": float(b.total_amount), "booking_id": str(b.id),
                                "started_at": b.created_at.isoformat() if b.created_at else None}})
        reservations.append(row)
    reservations = _collapse_groups(reservations)
    # Paid Khelo bookings coming up that are not behind one of the café's own reservations: who, when, how to reach them.
    tied = {b.id for _, b in linked.values() if b is not None}
    bks = (await db.execute(select(Booking, User).join(User, User.id == Booking.gamer_id).where(
        Booking.cafe_id == cafe_id, Booking.session_date >= today,
        Booking.status.in_((BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN, BookingStatus.ACTIVE)))
        .order_by(Booking.session_date, Booking.start_time).limit(60))).all()
    bookings = []
    for b, g in bks:
        if b.id in tied:
            continue
        if b.session_date == today and span(b.start_time, b.end_time)[1] <= now.hour * 60 + now.minute:
            continue   # already over today
        t = tiers.get(b.hardware_tier_id)
        bookings.append({
            "id": str(b.id), "ref": b.booking_reference, "date": b.session_date.isoformat(),
            "from": b.start_time.strftime("%H:%M"), "to": b.end_time.strftime("%H:%M"),
            "minutes": int(round(float(b.duration_hours) * 60)), "setup": t.name if t else "", "seats": b.seats_count or 1,
            "name": (g.full_name or "").strip() or None, "phone": g.phone_number, "amount": float(b.total_amount),
            "status": b.status.value if hasattr(b.status, "value") else str(b.status),
        })
    hs = (await db.execute(select(CounterHold).where(
        CounterHold.cafe_id == cafe_id, CounterHold.status == "active", CounterHold.hold_date >= today)
        .order_by(CounterHold.hold_date, CounterHold.start_time))).scalars().all()
    groups: dict[UUID, dict] = {}
    for h in hs:
        if h.tier_id not in tiers:
            continue
        g = groups.setdefault(h.group_id, {
            "id": str(h.id), "reason": h.reason, "show_public": h.show_public, "date": h.hold_date.isoformat(),
            "from": h.start_time.strftime("%H:%M"), "to": h.end_time.strftime("%H:%M"), "setups": []})
        machines = await tier_machines(db, tiers[h.tier_id])
        names = "all" if h.machine_nos is None else ", ".join(m["label"] for m in machines if m["no"] in h.machine_nos)
        g["setups"].append({"name": tiers[h.tier_id].name, "machines": names, "seats": h.seats})
    return {"reservations": reservations, "events": list(groups.values()), "bookings": bookings}


async def floor_marks(db: AsyncSession, tier_id: UUID, day: date, now_min: int) -> tuple[dict[int, dict], dict[int, int]]:
    """For the floor: which machines are on hold right now (machine -> {reason, until}) and, for the rest,
    the minute their next hold or reservation starts today (machine -> minute)."""
    from app.services.counter_service import active_holds
    machines = None
    on_hold: dict[int, dict] = {}
    next_start: dict[int, int] = {}
    for h in await active_holds(db, tier_id, day):
        if machines is None:
            t = (await db.execute(select(HardwareTier).where(HardwareTier.id == tier_id))).scalars().first()
            machines = await tier_machines(db, t)
        nos = [m["no"] for m in machines if not m["off"]] if h.machine_nos is None else list(h.machine_nos)
        hs, he = span(h.start_time, h.end_time)
        for n in nos:
            if hs <= now_min < he:
                on_hold[n] = {"reason": h.reason, "until": h.end_time.strftime("%H:%M")}
            elif hs > now_min:
                next_start[n] = min(next_start.get(n, DAY_MIN), hs)
    return on_hold, next_start
