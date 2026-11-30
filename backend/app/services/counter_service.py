"""The Counter: walk-ins, collecting money, the day's register and tally.

Rules this file keeps:
- A walk-in takes a seat from the same tier online booking sells from. The booking
  repository adds `online_pressure` to its overlap count, so the café's reserved walk-in
  machines (total_seats - app_bookable_seats) are used first and only the overflow
  reduces what customers can book on Khelo.
- Starting a walk-in locks the tier row (same lock the online path takes) and refuses when the
  peak load in that window, online + drops + other walk-ins + this one, would exceed the physical machines.
- Money: total sales = sum of bills + other sales. collected = cash + upi + card + khelo online.
  still_to_collect = bills - paid on them. The tally difference must be 0.
"""
from __future__ import annotations

import math
import uuid as _uuid
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Optional
from uuid import UUID

from sqlalchemy import select, func, and_, or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, NotFoundException
from app.core.time import IST, now_ist
from app.models.booking import Booking, BookingStatus, SEAT_HOLDING_STATUSES
from app.models.counter import CounterSession, CounterSale, CounterHold
from app.models.hardware_tier import HardwareTier
from app.models.hardware_tier_unit import HardwareTierUnit, UnitStatus
from app.models.user import User
from app.services import pricing_service

DAY_MIN = 24 * 60
MODES = ("cash", "upi", "card")
SALE_CATEGORIES = ("food", "drinks", "other")
OPEN_HOLD_MIN = 60          # an open session blocks online only this far ahead...
OPEN_ROLL_MIN = 30          # ...and the hold rolls forward this much while it keeps running
DAY_PASS_MIN = 11 * 60
OVERSTAY_GRACE_MIN = 5
HOLD_GRACE_MIN = 15         # a held walk-in or reservation frees its seat this long after the start time
RESERVE_LABELS = ("owner", "friend", "regular", "other")
MAX_AHEAD_DAYS = 30


# ---------------------------------------------------------------- small pure helpers
def minutes_of(t: time) -> int:
    return t.hour * 60 + t.minute


def to_time(minute: int) -> time:
    minute = max(0, min(minute, DAY_MIN - 1))
    return time(minute // 60, minute % 60)


def span(start: time, end: time) -> tuple[int, int]:
    s, e = minutes_of(start), minutes_of(end)
    if e <= s:
        e += DAY_MIN
    return s, e


def paid_total(payments: list) -> Decimal:
    return sum((Decimal(str(p.get("amt", 0))) for p in (payments or [])), Decimal("0"))


def round_up_minutes(m: float, step: int = 15) -> int:
    return max(step, int(math.ceil(m / step) * step))


def bill_for_minutes(tier: HardwareTier, minutes: int, controllers: int = 1) -> Decimal:
    """The café's own price for this length, from the same pricing the online booking uses."""
    players = max(1, controllers)
    coop = bool(getattr(tier, "coop_enabled", False)) and players > 1
    return pricing_service.base_price_for_minutes(tier, int(minutes), players=players, is_coop=coop, seats=1)


def _utc(dt: datetime) -> datetime:
    """Timestamps are stored in UTC; SQLite (tests) hands them back naive."""
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def played_minutes(s: CounterSession, at: datetime) -> float:
    if s.started_at is None:
        return 0.0
    end = _utc(s.ended_at or at)
    return max(0.0, (end - _utc(s.started_at)).total_seconds() / 60.0)


def bill_now(tier: HardwareTier, s: CounterSession, at: datetime) -> Decimal:
    """What this customer owes right now (after discount). Timed = the price they chose, and
    longer if they stayed past it. Open = time played, rounded up to 15 min. Day = the day pass."""
    if s.status == "held":
        base = bill_for_minutes(tier, s.planned_minutes or 60, s.controllers)
    elif s.status == "finished" and s.bill_amount is not None:
        return Decimal(str(s.bill_amount))
    elif s.kind == "day":
        base = bill_for_minutes(tier, DAY_PASS_MIN, s.controllers)
    elif s.kind == "open":
        base = bill_for_minutes(tier, round_up_minutes(played_minutes(s, at)), s.controllers)
    else:
        planned = s.planned_minutes or 60
        # Staying a few minutes over is free; past the grace the bill moves up in 15 minute steps.
        actual = played_minutes(s, at) if s.status in ("playing", "finished") else 0
        minutes = round_up_minutes(actual) if actual > planned + OVERSTAY_GRACE_MIN else planned
        base = bill_for_minutes(tier, max(planned, minutes), s.controllers)
    return max(Decimal("0"), base - Decimal(str(s.discount_amount or 0)))


def effective_end_min(s: CounterSession, now: datetime) -> int:
    """Where a seat is held until, in minutes from midnight of session_date. A running session that has
    outstayed its time keeps holding the seat; an open one holds a rolling window ahead of now."""
    _, e = span(s.start_time, s.end_time)
    if s.status != "playing":
        return e
    today = now.date()
    if s.session_date != today:
        return e
    now_min = minutes_of(now.timetz().replace(tzinfo=None))
    if s.kind == "open":
        return max(e, now_min + OPEN_HOLD_MIN)
    return max(e, now_min + 1)


def held_released(s: CounterSession, now: datetime) -> bool:
    """A held walk-in or reservation nobody came for. After the grace it stops blocking, so the seat
    goes back to Khelo booking instead of staying empty."""
    if s.status != "held":
        return False
    if s.session_date < now.date():
        return True
    if s.session_date > now.date():
        return False
    return minutes_of(now.timetz().replace(tzinfo=None)) > span(s.start_time, s.end_time)[0] + HOLD_GRACE_MIN


def hold_machine_nos(h: CounterHold, machines: list[dict]) -> list[int]:
    working = [m["no"] for m in machines if not m["off"]]
    return working if h.machine_nos is None else [n for n in h.machine_nos if n in {m["no"] for m in machines}]


async def active_holds(db: AsyncSession, tier_id: UUID, day: date) -> list[CounterHold]:
    return list((await db.execute(select(CounterHold).where(
        CounterHold.tier_id == tier_id, CounterHold.hold_date == day, CounterHold.status == "active"))).scalars().all())


def peak_load(intervals: list[tuple[int, int, int]], s: int, e: int) -> int:
    """Highest number of seats in use at any moment inside [s, e) given (start, end, seats) intervals."""
    points = {s}
    for a, b, _n in intervals:
        if s <= a < e:
            points.add(a)
    best = 0
    for p in points:
        best = max(best, sum(n for a, b, n in intervals if a <= p < b))
    return best


def setup_key(tier: HardwareTier) -> str:
    """Which sheet of the café's day workbook this setup belongs to: pc | ps5 | sim | hado | other."""
    text = f"{tier.name} {tier.model or ''} {tier.taxonomy_key or ''}".lower()
    plat = tier.platform.value if getattr(tier, "platform", None) else ""
    if "sim" in text or "racing" in text or "motion" in text:
        return "sim"
    if "vr" in text.split() or "hado" in text or "virtual" in text:
        return "hado"
    if plat == "playstation" or "ps5" in text or "playstation" in text:
        return "ps5"
    if plat == "pc" or "pc" in text.split() or "rtx" in text:
        return "pc"
    return "other"


# ---------------------------------------------------------------- database reads
async def tier_machines(db: AsyncSession, tier: HardwareTier) -> list[dict]:
    """The machines of a setup. Real units (when the owner made them) else numbered 1..total_seats."""
    res = await db.execute(select(HardwareTierUnit).where(HardwareTierUnit.tier_id == tier.id)
                           .order_by(HardwareTierUnit.created_at, HardwareTierUnit.label))
    units = list(res.scalars().all())
    if units:
        return [{"no": i + 1, "label": u.label, "off": u.status == UnitStatus.MAINTENANCE.value} for i, u in enumerate(units)]
    return [{"no": i + 1, "label": f"{tier.name} {i + 1}", "off": False} for i in range(int(tier.total_seats or 0))]


async def counter_intervals(db: AsyncSession, tier_id: UUID, day: date, now: datetime,
                            exclude: Optional[UUID] = None, machine_no: Optional[int] = None) -> list[tuple[int, int, int]]:
    stmt = select(CounterSession).where(
        CounterSession.tier_id == tier_id, CounterSession.session_date == day,
        CounterSession.status.in_(("held", "playing")))
    if machine_no is not None:
        stmt = stmt.where(CounterSession.machine_no == machine_no)
    rows = (await db.execute(stmt)).scalars().all()
    out = []
    for r in rows:
        if (exclude and r.id == exclude) or held_released(r, now):
            continue
        s, _ = span(r.start_time, r.end_time)
        out.append((s, effective_end_min(r, now), 1))
    for h in await active_holds(db, tier_id, day):
        hs, he = span(h.start_time, h.end_time)
        if machine_no is None:
            out.append((hs, he, int(h.seats)))
        elif h.machine_nos is None or machine_no in h.machine_nos:
            out.append((hs, he, 1))
    if day == now.date():
        # someone who sat down before midnight and is still playing keeps their machine and seat
        late = select(CounterSession).where(
            CounterSession.tier_id == tier_id, CounterSession.session_date < day, CounterSession.status == "playing")
        if machine_no is not None:
            late = late.where(CounterSession.machine_no == machine_no)
        for r in (await db.execute(late)).scalars().all():
            if exclude and r.id == exclude:
                continue
            out.append((0, minutes_of(now.timetz().replace(tzinfo=None)) + OPEN_HOLD_MIN, 1))
    return out


async def online_pressure(db: AsyncSession, tier_id: UUID, day: date, start: time, end: time) -> int:
    """Seats that walk-ins take away from ONLINE booking in this window: only what goes past the
    machines the café keeps for walk-ins. Called from BookingRepository.get_overlapping_bookings_count."""
    tier = (await db.execute(select(HardwareTier).where(HardwareTier.id == tier_id))).scalars().first()
    if not tier:
        return 0
    reserved = max(0, int(tier.total_seats or 0) - int(tier.app_bookable_seats or 0))
    s, e = span(start, end)
    intervals = await counter_intervals(db, tier_id, day, now_ist())
    if e > DAY_MIN:
        intervals += [(a + DAY_MIN, b + DAY_MIN, n) for a, b, n in await counter_intervals(db, tier_id, day + timedelta(days=1), now_ist())]
    inside = [(a, b, n) for a, b, n in intervals if a < e and b > s]
    if not inside:
        return 0
    return max(0, peak_load(inside, s, e) - reserved)


async def _other_load(db: AsyncSession, tier: HardwareTier, day: date, s: int, e: int,
                      exclude: Optional[UUID], now: datetime) -> int:
    """Peak seats used in [s,e) by online bookings + live drops + OTHER walk-ins."""
    from app.services import drop_service as dsvc
    ttl = now.astimezone(IST).replace(tzinfo=None)
    rows = (await db.execute(select(Booking).where(
        Booking.hardware_tier_id == tier.id, Booking.session_date == day,
        or_(Booking.status.in_(SEAT_HOLDING_STATUSES),
            and_(Booking.status == BookingStatus.PENDING_PAYMENT, Booking.created_at >= now - timedelta(minutes=15)))))).scalars().all()
    intervals = []
    for b in rows:
        bs, be = span(b.start_time, b.end_time)
        intervals.append((bs, be, int(b.seats_count or 1)))
    for ds, de, n, _t in await dsvc.dedicated_windows(db, tier.id, day):
        intervals.append((ds, de, n))
    intervals += await counter_intervals(db, tier.id, day, now, exclude=exclude)
    return peak_load(intervals, s, e)


async def free_seats(db: AsyncSession, tier: HardwareTier, day: date, s: int, e: int,
                     exclude: Optional[UUID] = None) -> int:
    machines = await tier_machines(db, tier)
    physical = sum(1 for m in machines if not m["off"])
    used = await _other_load(db, tier, day, s, e, exclude, now_ist())
    return physical - used


async def lock_tier(db: AsyncSession, tier_id: UUID) -> HardwareTier:
    tier = (await db.execute(select(HardwareTier).where(HardwareTier.id == tier_id).with_for_update())).scalars().first()
    if not tier:
        raise NotFoundException("That setup was not found.")
    return tier


async def hold_clash(db: AsyncSession, tier_id: UUID, day: date, machine_no: int, s: int, e: int) -> Optional[CounterHold]:
    for h in await active_holds(db, tier_id, day):
        if h.machine_nos is not None and machine_no not in h.machine_nos:
            continue
        hs, he = span(h.start_time, h.end_time)
        if hs < e and he > s:
            return h
    return None


# ---------------------------------------------------------------- commands
def _clean_phone(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    d = "".join(ch for ch in str(raw) if ch.isdigit())
    if len(d) > 10 and d.startswith("91"):
        d = d[2:]
    if len(d) > 10 and d.startswith("0"):
        d = d[1:]
    if len(d) != 10:
        raise BadRequestException("Phone needs 10 digits, or leave it empty.", "BAD_PHONE")
    return d


def _check_mode(mode: str) -> str:
    if mode not in MODES:
        raise BadRequestException("Choose cash, UPI or card.", "BAD_MODE")
    return mode


async def start_session(db: AsyncSession, cafe_id: UUID, user: User, *, tier_id: UUID, machine_no: int,
                        kind: str = "timed", minutes: Optional[int] = None, from_minute: Optional[int] = None,
                        day: Optional[date] = None, name: Optional[str] = None, phone: Optional[str] = None,
                        controllers: int = 1, pay_mode: Optional[str] = None, pay_amount: Optional[float] = None,
                        past_end_minute: Optional[int] = None, reserved_for: Optional[str] = None) -> CounterSession:
    now = now_ist()
    tier = await lock_tier(db, tier_id)
    if tier.cafe_id != cafe_id:
        raise NotFoundException("That setup is not yours.")
    machines = await tier_machines(db, tier)
    mach = next((m for m in machines if m["no"] == machine_no), None)
    if not mach or mach["off"]:
        raise BadRequestException("That machine is not working. Pick another.", "MACHINE_OFF")
    if kind not in ("timed", "open", "day"):
        raise BadRequestException("Unknown session type.", "BAD_KIND")
    day = day or now.date()
    now_min = minutes_of(now.timetz().replace(tzinfo=None))
    start_min = now_min if from_minute is None else int(from_minute)
    if start_min < 0 or start_min >= DAY_MIN:
        raise BadRequestException("Start time is not valid.", "BAD_TIME")
    is_past = day < now.date() or (day == now.date() and start_min < now_min - 1)
    is_future = day > now.date() or (day == now.date() and start_min > now_min + 1)
    reserved_for = (reserved_for or "").strip().lower() or None
    if reserved_for and reserved_for not in RESERVE_LABELS:
        raise BadRequestException("Say who the reservation is for.", "BAD_RESERVE")
    if day > now.date():
        # Later days: a free reservation for people the café knows. Paying customers book on Khelo.
        if day > now.date() + timedelta(days=MAX_AHEAD_DAYS):
            raise BadRequestException(f"You can reserve up to {MAX_AHEAD_DAYS} days ahead.", "TOO_FAR")
        if not reserved_for:
            raise BadRequestException("Say who the reservation is for: owner, friend or regular.", "NEED_RESERVE_LABEL")
        if kind == "open":
            raise BadRequestException("Pick a length for a reservation.", "OPEN_IN_FUTURE")
        if pay_mode:
            raise BadRequestException(
                "Take the money when they arrive. A customer who wants to pay ahead should book on Khelo, so share your Khelo link with them.",
                "NO_ADVANCE_PAY")
    else:
        reserved_for = reserved_for if is_future else None

    if kind == "day":
        mins = DAY_PASS_MIN
    elif kind == "open":
        mins = OPEN_HOLD_MIN
    else:
        mins = int(minutes or tier.default_booking_minutes or 60)
        floor_min = int(tier.min_booking_minutes or 15)
        if mins < min(floor_min, 15) or mins > 12 * 60:
            raise BadRequestException("That length is not allowed.", "BAD_LENGTH")
    if kind == "open" and is_past:
        raise BadRequestException("Writing in a finished customer needs an end time. Pick a length instead.", "OPEN_IN_PAST")
    end_min = start_min + mins
    if is_past and past_end_minute is not None:
        end_min = max(start_min + 5, int(past_end_minute))
        mins = end_min - start_min
    if end_min > DAY_MIN:
        end_min = DAY_MIN - 1

    clash_hold = await hold_clash(db, tier.id, day, machine_no, start_min, end_min)
    if clash_hold:
        raise BadRequestException(f"{mach['label']} is on hold for {clash_hold.reason} in that time. Pick another time or machine.", "ON_HOLD")
    free = await free_seats(db, tier, day, start_min, end_min)
    if free < 1:
        raise BadRequestException(
            "Starting here would leave a Khelo booking without a machine in that time. Pick a shorter time, or another setup.",
            "NO_SEAT")
    clash = await counter_intervals(db, tier.id, day, now, machine_no=machine_no)
    if any(a < end_min and b > start_min for a, b, _ in clash):
        raise BadRequestException(f"{mach['label']} is already taken in that time.", "MACHINE_BUSY")
    if reserved_for and day > now.date():
        # Reservations are for a few friends. Closing a whole setup is what an event hold is for, because
        # customers see the reason there instead of a silent sold-out.
        mine = (await db.execute(select(CounterSession).where(
            CounterSession.tier_id == tier.id, CounterSession.session_date == day, CounterSession.status == "held",
            CounterSession.reserved_for.isnot(None)))).scalars().all()
        overlap = sum(1 for r in mine if span(r.start_time, r.end_time)[0] < end_min and span(r.start_time, r.end_time)[1] > start_min)
        if overlap + 1 > max(1, int(tier.total_seats or 0) // 2):
            raise BadRequestException(
                "That is a lot of reservations at once. Keep some machines open for Khelo bookings. To close a whole setup for an event, use Hold for an event.",
                "TOO_MANY_RESERVED")

    status = "held" if is_future else ("finished" if is_past else "playing")
    s = CounterSession(
        cafe_id=cafe_id, tier_id=tier.id, machine_no=machine_no, guest_name=(name or "").strip()[:80] or None,
        guest_phone=_clean_phone(phone), session_date=day, start_time=to_time(start_min), end_time=to_time(end_min),
        kind=kind, status=status, planned_minutes=mins, controllers=max(1, int(controllers or 1)),
        discount_amount=0, payments=[], created_by=user.id, reserved_for=reserved_for)
    local = datetime.combine(day, to_time(start_min)).replace(tzinfo=IST)
    if status == "playing":
        s.started_at = now.astimezone(timezone.utc)
    elif status == "finished":
        s.started_at = local.astimezone(timezone.utc)
        s.ended_at = datetime.combine(day, to_time(end_min)).replace(tzinfo=IST).astimezone(timezone.utc)
        s.bill_amount = bill_for_minutes(tier, mins, s.controllers)
    db.add(s)
    await db.flush()
    if pay_mode:
        due = bill_now(tier, s, now) if status != "held" else bill_for_minutes(tier, mins, s.controllers)
        amt = Decimal(str(pay_amount)) if pay_amount is not None else due
        add_payment(s, _check_mode(pay_mode), amt, "start")
    return s


def add_payment(s: CounterSession, mode: str, amt: Decimal, stage: str) -> None:
    if amt <= 0:
        raise BadRequestException("Amount must be more than zero.", "BAD_AMOUNT")
    s.payments = list(s.payments or []) + [{"mode": mode, "amt": float(amt), "at": now_ist().isoformat(), "stage": stage}]


async def get_session(db: AsyncSession, cafe_id: UUID, sid: UUID) -> CounterSession:
    s = (await db.execute(select(CounterSession).where(CounterSession.id == sid, CounterSession.cafe_id == cafe_id))).scalars().first()
    if not s:
        raise NotFoundException("Entry not found.")
    return s


async def begin_held(db: AsyncSession, s: CounterSession) -> CounterSession:
    if s.status != "held":
        raise BadRequestException("This one is not waiting to start.", "NOT_HELD")
    tier = await lock_tier(db, s.tier_id)
    now = now_ist()
    now_min = minutes_of(now.timetz().replace(tzinfo=None))
    mins = s.planned_minutes or 60
    if any(a < now_min + mins and b > now_min for a, b, _ in await counter_intervals(db, tier.id, now.date(), now, exclude=s.id, machine_no=s.machine_no)):
        raise BadRequestException("That machine is being used right now. Move this customer to a free machine first.", "MACHINE_BUSY")
    if await free_seats(db, tier, now.date(), now_min, now_min + mins, exclude=s.id) < 1:
        raise BadRequestException("A Khelo booking needs a machine in that time, so this cannot start now.", "NO_SEAT")
    s.status = "playing"
    s.started_at = now.astimezone(timezone.utc)
    # keep the planned length from now on
    s.session_date = now.date()
    s.start_time = to_time(minutes_of(now.timetz().replace(tzinfo=None)))
    s.end_time = to_time(minutes_of(s.start_time) + mins)
    return s


async def extend_session(db: AsyncSession, s: CounterSession, minutes: int) -> CounterSession:
    if s.status != "playing" or s.kind == "open":
        raise BadRequestException("Only a timed session that is playing can be extended.", "NOT_EXTENDABLE")
    tier = await lock_tier(db, s.tier_id)
    start, end = span(s.start_time, s.end_time)
    now_min = minutes_of(now_ist().timetz().replace(tzinfo=None)) if s.session_date == now_ist().date() else end
    new_end = min(max(end, now_min) + int(minutes), DAY_MIN - 1)
    free = await free_seats(db, tier, s.session_date, end, new_end, exclude=s.id)
    if free < 1:
        raise BadRequestException("A Khelo booking needs this machine next. You cannot extend.", "NO_SEAT")
    s.end_time = to_time(new_end)
    s.planned_minutes = (s.planned_minutes or 60) + int(minutes)
    return s


async def end_session(db: AsyncSession, s: CounterSession, *, payments: list[dict], discount: float = 0,
                      reason: Optional[str] = None) -> CounterSession:
    if s.status not in ("playing",):
        raise BadRequestException("This one is not playing.", "NOT_PLAYING")
    tier = (await db.execute(select(HardwareTier).where(HardwareTier.id == s.tier_id))).scalars().first()
    now = now_ist()
    disc = Decimal(str(max(0.0, discount or 0)))
    s.discount_amount = disc
    s.discount_reason = (reason or "").strip()[:120] or None
    s.ended_at = now.astimezone(timezone.utc)
    s.status = "finished"
    # lock in the bill at this moment
    s.discount_amount = 0
    gross = bill_now(tier, s, now)
    if disc > gross:
        raise BadRequestException("Discount is more than the bill.", "BAD_DISCOUNT")
    s.discount_amount = disc
    s.bill_amount = gross - disc
    s.end_time = to_time(min(minutes_of(now.timetz().replace(tzinfo=None)), DAY_MIN - 1)) if s.session_date == now.date() else s.end_time
    for p in payments or []:
        add_payment(s, _check_mode(p["mode"]), Decimal(str(p["amt"])), "end")
    extra = paid_total(s.payments) - Decimal(str(s.bill_amount))
    if extra > 0:  # they had paid more than the final bill (discount or a shorter stay): the change goes back
        biggest = max(s.payments, key=lambda p: p["amt"])["mode"]
        s.payments = list(s.payments) + [{"mode": biggest, "amt": -float(extra), "at": now.isoformat(), "stage": "refund"}]
    return s


async def reopen_session(db: AsyncSession, s: CounterSession) -> CounterSession:
    """Undo for 'End': back to playing, and take back the money written at the end."""
    if s.status != "finished":
        raise BadRequestException("This one is not finished.", "NOT_FINISHED")
    tier = await lock_tier(db, s.tier_id)
    start, end = span(s.start_time, s.end_time)
    s.payments = [p for p in (s.payments or []) if p.get("stage") != "end"]
    s.status = "playing"
    s.ended_at = None
    s.bill_amount = None
    s.discount_amount = 0
    s.discount_reason = None
    s.end_time = to_time(min(DAY_MIN - 1, max(end, minutes_of(now_ist().timetz().replace(tzinfo=None)) + 1)))
    return s


async def collect(s: CounterSession, tier: HardwareTier, mode: str, amount: Optional[float] = None) -> Decimal:
    now = now_ist()
    due = bill_now(tier, s, now)
    owe = due - paid_total(s.payments)
    amt = Decimal(str(amount)) if amount is not None else owe
    if owe <= 0:
        raise BadRequestException("Nothing left to collect on this one.", "NOTHING_DUE")
    if amt > owe:
        raise BadRequestException("That is more than what is left to collect.", "TOO_MUCH")
    add_payment(s, _check_mode(mode), amt, "later" if s.status == "finished" else "during")
    return amt


# ---------------------------------------------------------------- the day
async def day_register(db: AsyncSession, cafe_id: UUID, day: date) -> dict:
    now = now_ist()
    tiers = {t.id: t for t in (await db.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe_id))).scalars().all()}
    sessions = (await db.execute(select(CounterSession).where(
        CounterSession.cafe_id == cafe_id, CounterSession.session_date == day,
        CounterSession.status != "cancelled").order_by(CounterSession.start_time))).scalars().all()
    sales = (await db.execute(select(CounterSale).where(
        CounterSale.cafe_id == cafe_id, CounterSale.sale_date == day, CounterSale.cancelled.is_(False))
        .order_by(CounterSale.created_at))).scalars().all()
    bookings = (await db.execute(
        select(Booking, User.full_name, User.phone_number).join(User, User.id == Booking.gamer_id).where(
            Booking.cafe_id == cafe_id, Booking.session_date == day,
            Booking.status.in_((BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN, BookingStatus.ACTIVE, BookingStatus.COMPLETED))
        ).order_by(Booking.start_time))).all()

    rows = []
    by = {"cash": Decimal(0), "upi": Decimal(0), "card": Decimal(0)}
    advance = Decimal(0)
    bills = Decimal(0)
    owed = Decimal(0)
    owed_finished = Decimal(0)
    for s in sessions:
        tier = tiers.get(s.tier_id)
        if not tier:
            continue
        due = bill_now(tier, s, now)
        paid = paid_total(s.payments)
        machines = await tier_machines(db, tier)
        label = next((m["label"] for m in machines if m["no"] == s.machine_no), f"{tier.name} {s.machine_no}")
        left = max(Decimal(0), due - paid)
        if s.status == "held":
            for p in s.payments or []:
                advance += Decimal(str(p["amt"]))
        else:
            bills += due
            owed += left
            if s.status == "finished":
                owed_finished += left
            for p in s.payments or []:
                by[p["mode"]] += Decimal(str(p["amt"]))
        modes = sorted({p["mode"] for p in (s.payments or [])})
        by_mode: dict = {}
        for p in s.payments or []:
            by_mode[p["mode"]] = by_mode.get(p["mode"], 0) + p["amt"]
        rows.append({
            "kind": "session", "id": str(s.id), "setup_key": setup_key(tier), "by_mode": by_mode, "status": s.status, "session_kind": s.kind,
            "from": s.start_time.strftime("%H:%M"), "to": None if s.status == "playing" and s.kind == "open" else s.end_time.strftime("%H:%M"),
            "minutes": int(round(played_minutes(s, now))) if s.status in ("playing", "finished") else (s.planned_minutes or 0),
            "machine": label, "setup": tier.name, "name": s.guest_name, "phone": s.guest_phone,
            "modes": modes, "amount": float(due), "paid": float(paid), "owes": float(left),
            "controllers": s.controllers, "source": "walkin",
            "released": held_released(s, now), "reserved_for": s.reserved_for,
        })
    khelo_total = Decimal(0)
    for b, gname, gphone in bookings:
        tier = tiers.get(b.hardware_tier_id)
        amt = Decimal(str(b.base_amount or 0)) - Decimal(str(b.discount_amount or 0))
        khelo_total += amt
        s_, e_ = span(b.start_time, b.end_time)
        rows.append({
            "kind": "khelo", "id": str(b.id), "setup_key": setup_key(tier) if tier else "other", "by_mode": {}, "status": b.status.value, "session_kind": "timed",
            "from": b.start_time.strftime("%H:%M"), "to": b.end_time.strftime("%H:%M"), "minutes": e_ - s_,
            "machine": None, "setup": tier.name if tier else "", "name": gname, "phone": gphone,
            "modes": ["khelo"], "amount": float(amt), "paid": float(amt), "owes": 0.0,
            "controllers": int(b.seats_count or 1), "source": "khelo", "reference": b.booking_reference,
        })
    sale_total = Decimal(0)
    sale_rows = []
    for x in sales:
        amt = Decimal(str(x.amount))
        sale_total += amt
        by[x.mode] += amt
        sale_rows.append({"id": str(x.id), "category": x.category, "amount": float(amt), "mode": x.mode, "note": x.note,
                          "at": x.created_at.astimezone(IST).strftime("%H:%M")})
    rows.sort(key=lambda r: (r["from"], r["kind"]))
    total = bills + khelo_total + sale_total
    collected = by["cash"] + by["upi"] + by["card"] + khelo_total
    tally = {
        "total": float(total), "cash": float(by["cash"]), "upi": float(by["upi"]), "card": float(by["card"]),
        "khelo": float(khelo_total), "still_to_collect": float(owed), "still_to_collect_finished": float(owed_finished),
        "advance_held": float(advance), "sales": float(sale_total),
        "difference": float(round(total - (collected + owed), 2)),
    }
    return {"date": day.isoformat(), "rows": rows, "sales": sale_rows, "tally": tally}


async def slot_map(db: AsyncSession, tier: HardwareTier, machine_no: int, day: date, minutes: int,
                   first: int = 10 * 60, last: int = 22 * 60 + 30, step: int = 30) -> list[dict]:
    """For the 'From what time?' strip: for every half hour, can this machine start a session of `minutes` there,
    and if not, why: Khelo (an online booking or drop needs the seat), Held (another held walk-in), Busy (someone is on it)."""
    from app.services import drop_service as dsvc
    now = now_ist()
    machines = await tier_machines(db, tier)
    physical = sum(1 for m in machines if not m["off"])
    rows = (await db.execute(select(Booking).where(
        Booking.hardware_tier_id == tier.id, Booking.session_date == day,
        or_(Booking.status.in_(SEAT_HOLDING_STATUSES),
            and_(Booking.status == BookingStatus.PENDING_PAYMENT, Booking.created_at >= now - timedelta(minutes=15)))))).scalars().all()
    online = [(*span(b.start_time, b.end_time), int(b.seats_count or 1)) for b in rows]
    online += [(ds, de, n) for ds, de, n, _t in await dsvc.dedicated_windows(db, tier.id, day)]
    cs_rows = (await db.execute(select(CounterSession).where(
        CounterSession.tier_id == tier.id, CounterSession.session_date == day,
        CounterSession.status.in_(("held", "playing"))))).scalars().all()
    walk = [(span(r.start_time, r.end_time)[0], effective_end_min(r, now), 1, r.machine_no, r.status)
            for r in cs_rows if not held_released(r, now)]
    for h in await active_holds(db, tier.id, day):
        hs, he = span(h.start_time, h.end_time)
        for n in hold_machine_nos(h, machines):
            walk.append((hs, he, 1, n, "event"))
    out = []
    for sm in range(first, last + 1, step):
        em = sm + minutes
        reason = None
        mine = [w for w in walk if w[3] == machine_no and w[0] < em and w[1] > sm]
        if mine:
            reason = "Event" if any(w[4] == "event" for w in mine) else ("Held" if all(w[4] == "held" for w in mine) else "Busy")
        else:
            on = peak_load([x for x in online if x[0] < em and x[1] > sm], sm, em)
            wk = peak_load([(a, b, n) for a, b, n, _m, _s in walk if a < em and b > sm], sm, em)
            if physical - on - wk < 1:
                reason = "Khelo" if on >= physical - wk and on > 0 else "Busy"
        past = day == now.date() and sm < minutes_of(now.timetz().replace(tzinfo=None)) - 29
        out.append({"minute": sm, "label": f"{sm // 60:02d}:{sm % 60:02d}", "ok": reason is None, "reason": reason, "past": past})
    return out
