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
from contextvars import ContextVar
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


def _rated(tier: HardwareTier, s: CounterSession, base: Decimal) -> Decimal:
    """The same bill at this customer's agreed hourly price (every length and extra time scales with it)."""
    rate = getattr(s, "rate_per_hour", None)
    full = Decimal(str(tier.price_per_hour or 0))
    if rate is None or full <= 0:
        return base
    return (base * Decimal(str(rate)) / full).quantize(Decimal("1"))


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
        base = _rated(tier, s, bill_for_minutes(tier, s.planned_minutes or 60, s.controllers))
    elif s.status == "finished" and s.bill_amount is not None:
        return Decimal(str(s.bill_amount))
    elif s.kind == "day":
        base = _rated(tier, s, bill_for_minutes(tier, DAY_PASS_MIN, s.controllers))
    elif s.kind == "open":
        base = _rated(tier, s, bill_for_minutes(tier, round_up_minutes(played_minutes(s, at)), s.controllers))
    else:
        planned = s.planned_minutes or 60
        # Staying a few minutes over is free; past the grace the bill moves up in 15 minute steps.
        actual = played_minutes(s, at) if s.status in ("playing", "finished") else 0
        minutes = round_up_minutes(actual) if actual > planned + OVERSTAY_GRACE_MIN else planned
        base = _rated(tier, s, bill_for_minutes(tier, max(planned, minutes), s.controllers))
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
        lb = leave_by_min(s, now_min)
        if lb is not None:
            return lb      # they said when they leave: Khelo can sell the machine from then on
        return max(e, now_min + OPEN_HOLD_MIN)
    return max(e, now_min + 1)


def leave_by_min(s: CounterSession, now_min: int) -> Optional[int]:
    """The minute an open customer said they would leave, while that time is still ahead. Once it has passed
    it counts as unknown again (they are still here), so the café is asked once more."""
    if s.leave_by is None:
        return None
    lb = minutes_of(s.leave_by)
    return lb if lb > now_min else None


def held_released(s: CounterSession, now: datetime) -> bool:
    """A held walk-in or reservation nobody came for. After the grace it stops blocking, so the seat
    goes back to Khelo booking instead of staying empty."""
    if s.status != "held":
        return False
    exp = getattr(s, "pay_link_expires_at", None)
    if exp is not None and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp is not None and not s.linked_booking_id and datetime.now(timezone.utc) > exp:
        return True   # the pay link ran out and nobody started paying: the seat goes back to Khelo
    if s.session_date < now.date():
        return True
    if s.session_date > now.date():
        return False
    return minutes_of(now.timetz().replace(tzinfo=None)) > span(s.start_time, s.end_time)[0] + HOLD_GRACE_MIN


def link_overdue(s: CounterSession, now_utc: Optional[datetime] = None) -> bool:
    """The pay link sent for this reservation has run out of time."""
    exp = getattr(s, "pay_link_expires_at", None)
    if exp is None:
        return False
    return (now_utc or datetime.now(timezone.utc)) > _utc(exp)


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
    seats = int(tier.total_seats or 0)
    if seats > 0 and len(units) > seats:
        # More machine records than the seats the owner set (Setups & prices). Khelo sells `total_seats`, so the
        # Counter never shows more machines than that, or a walk-in could take a seat Khelo already promised.
        units = units[:seats]
    if units:
        return [{"no": i + 1, "label": u.label, "off": u.status == UnitStatus.MAINTENANCE.value} for i, u in enumerate(units)]
    return [{"no": i + 1, "label": f"{tier.name} {i + 1}", "off": False} for i in range(int(tier.total_seats or 0))]


# The reservation a customer is paying for right now: while that booking is being made it must not count against itself.
HOLD_EXCLUDE: ContextVar[Optional[frozenset]] = ContextVar("counter_hold_exclude", default=None)
# ...and the same customer's earlier unfinished booking for that reservation, which the new attempt replaces.
BOOKING_EXCLUDE: ContextVar[Optional[UUID]] = ContextVar("counter_booking_exclude", default=None)
PAY_WINDOW = timedelta(minutes=15)


def link_state(b: Optional[Booking], now_utc: Optional[datetime] = None, was_paid: bool = False) -> str:
    """What a reservation's linked Khelo booking means for it:
    paying = booking started, payment window still open  | paid = confirmed (or played)
    gone   = the customer cancelled or never came        | stale = abandoned or failed: the reservation holds the seat again."""
    now_utc = now_utc or datetime.now(timezone.utc)
    if b is None:
        return "stale"
    if b.status in SEAT_HOLDING_STATUSES or b.status == BookingStatus.COMPLETED:
        return "paid"
    if b.status == BookingStatus.PENDING_PAYMENT:
        return "paying" if now_utc - _utc(b.created_at) < PAY_WINDOW else "stale"
    if b.status in (BookingStatus.CANCELLED, BookingStatus.NO_SHOW):
        return "gone" if was_paid else "stale"   # paid then cancelled: the seat goes back to Khelo. Never paid: the café's reservation holds again.
    return "stale"


async def link_states(db: AsyncSession, sessions) -> dict[UUID, tuple[str, Booking]]:
    """session id -> (state, booking) for the reservations that have a linked booking."""
    ids = {s.linked_booking_id for s in sessions if getattr(s, "linked_booking_id", None)}
    if not ids:
        return {}
    from app.models.payment import Payment, PaymentStatus
    bs = {b.id: b for b in (await db.execute(select(Booking).where(Booking.id.in_(ids)))).scalars().all()}
    ended = [i for i, b in bs.items() if b.status in (BookingStatus.CANCELLED, BookingStatus.NO_SHOW)]
    was_paid = set()
    if ended:
        was_paid = set((await db.execute(select(Payment.booking_id).where(
            Payment.booking_id.in_(ended), Payment.status.in_((PaymentStatus.CAPTURED, PaymentStatus.REFUNDED))))).scalars().all())
    now_utc = datetime.now(timezone.utc)
    return {s.id: (link_state(bs.get(s.linked_booking_id), now_utc, s.linked_booking_id in was_paid), bs.get(s.linked_booking_id))
            for s in sessions if getattr(s, "linked_booking_id", None)}


async def claim_hold(db: AsyncSession, hold_id: UUID, cafe_id: UUID, tier_id: UUID,
                     gamer_id: Optional[UUID] = None) -> tuple[Optional[CounterSession], Optional[UUID]]:
    """The café's reservation behind a pay link, if it can still be used for this booking.
    The same customer trying again (they closed the payment window and reopened the link) takes it over
    from their own unfinished booking; someone else cannot take a reservation that is being paid for."""
    s = (await db.execute(select(CounterSession).where(
        CounterSession.id == hold_id, CounterSession.cafe_id == cafe_id, CounterSession.tier_id == tier_id,
        CounterSession.status == "held"))).scalars().first()
    if not s or held_released(s, now_ist()):
        return None, None
    st = (await link_states(db, [s])).get(s.id)
    if st and st[0] == "paid":
        return None, None
    if st and st[0] == "paying":
        if not (gamer_id and st[1] is not None and st[1].gamer_id == gamer_id):
            return None, None
        return s, st[1].id
    return s, None


async def claim_holds(db: AsyncSession, raw: str, cafe_id: UUID, tier_id: UUID,
                      gamer_id: Optional[UUID] = None) -> tuple[list[CounterSession], Optional[UUID]]:
    """A pay link can carry several reservations (a group: one machine each). Every id that can still be used is
    claimed; an invented, used or expired one is just ignored."""
    out: list[CounterSession] = []
    replaced: Optional[UUID] = None
    seen: set = set()
    for part in str(raw or "").split(",")[:12]:
        try:
            hid = UUID(part.strip())
        except ValueError:
            continue
        if hid in seen:
            continue
        seen.add(hid)
        s, rep = await claim_hold(db, hid, cafe_id, tier_id, gamer_id)
        if s is not None:
            out.append(s)
            replaced = replaced or rep
    return out, replaced


async def counter_intervals(db: AsyncSession, tier_id: UUID, day: date, now: datetime,
                            exclude: Optional[UUID] = None, machine_no: Optional[int] = None) -> list[tuple[int, int, int]]:
    stmt = select(CounterSession).where(
        CounterSession.tier_id == tier_id, CounterSession.session_date == day,
        CounterSession.status.in_(("held", "playing")))
    if machine_no is not None:
        stmt = stmt.where(CounterSession.machine_no == machine_no)
    rows = (await db.execute(stmt)).scalars().all()
    linked = await link_states(db, rows)
    skip_hold = HOLD_EXCLUDE.get()
    out = []
    for r in rows:
        if (exclude and r.id == exclude) or held_released(r, now):
            continue
        if skip_hold and r.id in skip_hold:
            continue
        if r.id in linked and linked[r.id][0] != "stale":
            continue  # the Khelo booking holds the seat now (or the customer cancelled: it is free)
        if r.id in linked and link_overdue(r):
            continue  # they opened the link, never paid, and the link has run out: the seat is free again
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


def walkin_reserve(tier: HardwareTier) -> int:
    """Machines the café keeps for walk-ins: they never reduce what Khelo customers can book."""
    return max(0, int(tier.total_seats or 0) - int(tier.app_bookable_seats or 0))


async def public_load_segments(db: AsyncSession, tier: HardwareTier, day: date, now: Optional[datetime] = None) -> list[tuple[int, int, int]]:
    """What the Counter takes away from Khelo customers on this day, as (start, end, seats) segments.
    One source of truth with the booking guard (online_pressure): the same intervals (walk-ins playing, reservations,
    event holds) minus the machines kept for walk-ins. Both the slot list and the booking guard read the same rule,
    so a time the customer is shown as free is a time they can actually pay for."""
    now = now or now_ist()
    intervals = await counter_intervals(db, tier.id, day, now)
    if not intervals:
        return []
    reserve = walkin_reserve(tier)
    points = sorted({0, DAY_MIN} | {max(0, min(DAY_MIN, x)) for a_, b_, _n in intervals for x in (a_, b_)})
    out: list[tuple[int, int, int]] = []
    for lo, hi in zip(points, points[1:]):
        load = sum(n for a_, b_, n in intervals if a_ <= lo < b_)
        lost = max(0, load - reserve)
        if not lost:
            continue
        if out and out[-1][1] == lo and out[-1][2] == lost:
            out[-1] = (out[-1][0], hi, lost)
        else:
            out.append((lo, hi, lost))
    return out


async def tiers_busy_today(db: AsyncSession, tier_ids: list, day: date) -> set:
    """Which of these setups have anything on the Counter today (so the café list only does the maths for those)."""
    if not tier_ids:
        return set()
    a = (await db.execute(select(CounterSession.tier_id).where(
        CounterSession.tier_id.in_(tier_ids),
        or_(and_(CounterSession.session_date == day, CounterSession.status.in_(("held", "playing"))),
            and_(CounterSession.session_date < day, CounterSession.status == "playing"))).distinct())).scalars().all()
    b = (await db.execute(select(CounterHold.tier_id).where(
        CounterHold.tier_id.in_(tier_ids), CounterHold.hold_date == day, CounterHold.status == "active").distinct())).scalars().all()
    return set(a) | set(b)


async def public_lost_now(db: AsyncSession, tier: HardwareTier, now: Optional[datetime] = None) -> int:
    """Seats the Counter is using this minute that Khelo customers cannot book."""
    now = now or now_ist()
    now_min = minutes_of(now.timetz().replace(tzinfo=None))
    return max((n for a_, b_, n in await public_load_segments(db, tier, now.date(), now) if a_ <= now_min < b_), default=0)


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
    """Every change that takes a seat locks the setup's row first, so two phones starting the same machine at the
    same moment are handled one after the other. Postgres: SELECT ... FOR UPDATE. SQLite (the test database) ignores
    FOR UPDATE, so there a no-op write takes the database write lock instead and the same rule is really tested."""
    if db.bind is not None and db.bind.dialect.name == "sqlite":
        from sqlalchemy import text
        await db.execute(text("UPDATE hardware_tiers SET total_seats = total_seats WHERE id = :i"), {"i": tier_id.hex})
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
                        past_end_minute: Optional[int] = None, reserved_for: Optional[str] = None,
                        rate: Optional[float] = None, rate_reason: Optional[str] = None) -> CounterSession:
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
        reserved_for = reserved_for or "other"  # a name is optional; the entry is still a reservation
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
    # Players on one machine only change the price when the setup sells co-op, and never past its limit.
    controllers = min(max(1, int(controllers or 1)), int(tier.coop_max_players or 2)) if tier.coop_enabled else 1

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
    if is_past:
        # Writing in from the notebook: the same line typed twice would count the money twice.
        done = (await db.execute(select(CounterSession).where(
            CounterSession.tier_id == tier.id, CounterSession.session_date == day, CounterSession.machine_no == machine_no,
            CounterSession.status == "finished"))).scalars().all()
        dup = next((r for r in done if span(r.start_time, r.end_time)[0] < end_min and span(r.start_time, r.end_time)[1] > start_min), None)
        if dup:
            a_, b_ = span(dup.start_time, dup.end_time)
            raise BadRequestException(
                f"{mach['label']} already has a customer from {_clock(a_)} to {_clock(b_)}{f' ({dup.guest_name})' if dup.guest_name else ''}. "
                "Check Today's list: it may already be written in.", "ALREADY_WRITTEN")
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

    special_rate = rate if rate is not None and abs(float(rate) - float(tier.price_per_hour or 0)) > 0.001 else None
    if special_rate is not None and not (rate_reason or '').strip():
        raise BadRequestException("Pick why the price is different (influencer, friend, coupon...).", "RATE_REASON")
    status = "held" if is_future else ("finished" if is_past else "playing")
    s = CounterSession(
        cafe_id=cafe_id, tier_id=tier.id, machine_no=machine_no, guest_name=(name or "").strip()[:80] or None,
        guest_phone=_clean_phone(phone), session_date=day, start_time=to_time(start_min), end_time=to_time(end_min),
        kind=kind, status=status, planned_minutes=mins, controllers=max(1, int(controllers or 1)),
        discount_amount=0, payments=[], created_by=user.id, reserved_for=reserved_for,
        rate_per_hour=special_rate, rate_reason=((rate_reason or '').strip()[:40] or None) if special_rate is not None else None)
    local = datetime.combine(day, to_time(start_min)).replace(tzinfo=IST)
    if status == "playing":
        s.started_at = now.astimezone(timezone.utc)
    elif status == "finished":
        s.started_at = local.astimezone(timezone.utc)
        s.ended_at = datetime.combine(day, to_time(end_min)).replace(tzinfo=IST).astimezone(timezone.utc)
        s.bill_amount = _rated(tier, s, bill_for_minutes(tier, mins, s.controllers))
    db.add(s)
    await db.flush()
    if pay_mode:
        due = bill_now(tier, s, now) if status != "held" else _rated(tier, s, bill_for_minutes(tier, mins, s.controllers))
        amt = Decimal(str(pay_amount)) if pay_amount is not None else due
        add_payment(s, _check_mode(pay_mode), amt, "start", user.id)
    return s


def add_payment(s: CounterSession, mode: str, amt: Decimal, stage: str, by: Optional[UUID] = None) -> None:
    if amt <= 0:
        raise BadRequestException("Amount must be more than zero.", "BAD_AMOUNT")
    entry = {"mode": mode, "amt": float(amt), "at": now_ist().isoformat(), "stage": stage}
    if by:
        entry["by"] = str(by)   # who took the money, for the audit trail
    s.payments = list(s.payments or []) + [entry]


async def get_session(db: AsyncSession, cafe_id: UUID, sid: UUID, lock: bool = False) -> CounterSession:
    """lock=True for anything that changes the entry: two phones tapping End (or Collect) at once are handled one after the other."""
    q = select(CounterSession).where(CounterSession.id == sid, CounterSession.cafe_id == cafe_id)
    s = (await db.execute(q.with_for_update() if lock else q)).scalars().first()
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


def _clock(m: int) -> str:
    m = max(0, min(DAY_MIN - 1, int(m)))
    return to_time(m).strftime("%I:%M %p").lstrip("0")


async def _extension_blocker(db: AsyncSession, tier: HardwareTier, s: CounterSession, lo: int, hi: int, label: str) -> Optional[str]:
    """Why this machine cannot be used in [lo, hi) after the current session: a reservation or walk-in on this very
    machine, or a Khelo booking that needs a seat. None when it is free."""
    now = now_ist()
    others = (await db.execute(select(CounterSession).where(
        CounterSession.tier_id == tier.id, CounterSession.session_date == s.session_date, CounterSession.machine_no == s.machine_no,
        CounterSession.id != s.id, CounterSession.status.in_(("held", "playing"))))).scalars().all()
    linked = await link_states(db, others)
    for r in sorted(others, key=lambda x: x.start_time):
        if held_released(r, now) or (r.id in linked and linked[r.id][0] != "stale"):
            continue
        rs_, re_ = span(r.start_time, r.end_time)
        if rs_ < hi and effective_end_min(r, now) > lo:
            who = f" for {r.guest_name}" if r.guest_name else ""
            return f"{label} is reserved{who} from {_clock(rs_)}."
    for h in await active_holds(db, tier.id, s.session_date):
        if h.machine_nos is not None and s.machine_no not in h.machine_nos:
            continue
        hs, he = span(h.start_time, h.end_time)
        if hs < hi and he > lo:
            return f"{label} is on hold for {h.reason} from {_clock(hs)}."
    if await free_seats(db, tier, s.session_date, lo, hi, exclude=s.id) < 1:
        rows = (await db.execute(select(Booking).where(
            Booking.hardware_tier_id == tier.id, Booking.session_date == s.session_date,
            Booking.status.in_(SEAT_HOLDING_STATUSES)).order_by(Booking.start_time))).scalars().all()
        nxt = next((span(b.start_time, b.end_time)[0] for b in rows if span(b.start_time, b.end_time)[0] < hi and span(b.start_time, b.end_time)[1] > lo), None)
        return f"A Khelo booking{f' starting at {_clock(nxt)}' if nxt is not None else ''} needs this machine."
    return None


async def room_after(db: AsyncSession, tier: HardwareTier, s: CounterSession, label: str) -> tuple[int, Optional[str]]:
    """How much time this playing customer could still add (0, 15, 30 or 60 minutes) and, when none, why.
    The floor asks this half way through a session, so the owner can tell the customer early:
    "Playing longer?" while it is free, or "You cannot extend, a Khelo booking starts at 5" when it is not."""
    now = now_ist()
    _, end = span(s.start_time, s.end_time)
    now_min = minutes_of(now.timetz().replace(tzinfo=None)) if s.session_date == now.date() else end
    base = max(end, now_min)
    why = None
    for step in (60, 30, 15):
        hi = min(base + step, DAY_MIN - 1)
        if hi <= base:
            return 0, "The day ends here."
        why = await _extension_blocker(db, tier, s, end, hi, label)
        if why is None:
            return step, None
    return 0, why


async def _sync_linked_booking(db: AsyncSession, s: CounterSession) -> None:
    """A session that came from a Khelo booking shares its time with it: when the café adds or takes off time,
    the customer's booking (their app, their pass, the seat maths) shows the same end. The amount they paid on
    Khelo is left alone: extra time is collected at the counter and shows on the session bill."""
    if not s.linked_booking_id:
        return
    b = await db.get(Booking, s.linked_booking_id)
    if b is None or b.status in (BookingStatus.CANCELLED, BookingStatus.NO_SHOW):
        return
    a, z = span(s.start_time, s.end_time)
    b.end_time = s.end_time
    b.duration_hours = round((s.planned_minutes or (z - a)) / 60, 2)


async def _next_free_note(db: AsyncSession, tier: HardwareTier, s: CounterSession, after: int, label: str) -> str:
    """When no extra time fits: when this machine is next free, and whether another machine of the setup is free right now."""
    now = now_ist()
    now_min = minutes_of(now.timetz().replace(tzinfo=None)) if s.session_date == now.date() else after
    parts = []
    for lo in range(max(after, now_min), min(after + 240, DAY_MIN - 30), 5):
        if await _extension_blocker(db, tier, s, lo, lo + 30, label) is None:
            parts.append(f"{label} is free again from {_clock(lo)}.")
            break
    others = []
    for m in await tier_machines(db, tier):
        if m["no"] == s.machine_no:
            continue
        busy = (await db.execute(select(CounterSession.id).where(
            CounterSession.tier_id == tier.id, CounterSession.session_date == s.session_date, CounterSession.machine_no == m["no"],
            CounterSession.status.in_(("held", "playing")), CounterSession.start_time < to_time(min(after + 30, DAY_MIN - 1)),
            CounterSession.end_time > to_time(max(now_min, 0))).limit(1))).first()
        if busy is None:
            others.append(m["label"])
    if others:
        parts.append(f"{', '.join(others[:2])} {'is' if len(others[:2]) == 1 else 'are'} free now.")
    return (" " + " ".join(parts)) if parts else ""


async def set_leave_by(db: AsyncSession, s: CounterSession, at: Optional[time] = None, minutes: Optional[int] = None) -> CounterSession:
    """Record when an "until they leave" customer will go (a clock time, or this many minutes from now), or clear it.
    Only ever frees seats for Khelo, so it needs no seat check. It does not change the bill: they still pay for time played."""
    if s.status != "playing" or s.kind != "open":
        raise BadRequestException("Only a customer playing with no end time can be asked this.", "NOT_OPEN")
    if at is None and minutes is None:
        s.leave_by = None
        return s
    now = now_ist()
    now_min = minutes_of(now.timetz().replace(tzinfo=None)) if s.session_date == now.date() else 0
    target = now_min + int(minutes) if minutes is not None else minutes_of(at)
    if minutes is None and target <= now_min:
        raise BadRequestException("That time has already passed. Pick a time later than now.", "LEAVE_PAST")
    if target - now_min > 12 * 60:
        raise BadRequestException("That is too far away. Pick a time within 12 hours.", "LEAVE_FAR")
    if target >= DAY_MIN:
        target = DAY_MIN - 1
    s.leave_by = to_time(target)
    return s


async def extend_session(db: AsyncSession, s: CounterSession, minutes: int) -> CounterSession:
    """Add time to a playing session (minutes > 0) or take accidental time back off it (minutes < 0).
    Adding is refused, with the reason and how much WOULD fit, when this machine is reserved or a Khelo booking needs it.
    Taking off is refused for time that has already been played, so the bill can never drop below what they used."""
    if s.status != "playing" or s.kind == "open":
        raise BadRequestException("Only a timed session that is playing can be changed.", "NOT_EXTENDABLE")
    minutes = int(minutes)
    if minutes == 0:
        raise BadRequestException("Choose how many minutes to add or take off.", "BAD_LENGTH")
    tier = await lock_tier(db, s.tier_id)
    machines = await tier_machines(db, tier)
    label = next((m["label"] for m in machines if m["no"] == s.machine_no), f"Machine {s.machine_no}")
    now = now_ist()
    start, end = span(s.start_time, s.end_time)
    now_min = minutes_of(now.timetz().replace(tzinfo=None)) if s.session_date == now.date() else end

    if minutes < 0:
        take = -minutes
        floor_min = min(int(tier.min_booking_minutes or 15), 15)
        planned = int(s.planned_minutes or (end - start))
        removable_by_plan = planned - floor_min
        removable_by_clock = end - max(now_min + 1, start)
        most = max(0, (min(removable_by_plan, removable_by_clock) // 5) * 5)
        if take > most:
            if most <= 0:
                raise BadRequestException("That time has already been played, so it cannot be taken off.", "TIME_PLAYED")
            raise BadRequestException(f"Part of that time has already been played. The most you can take off is {most} minutes.", "TIME_PLAYED")
        s.end_time = to_time(end - take)
        s.planned_minutes = planned - take
        await _sync_linked_booking(db, s)
        return s

    new_end = min(max(end, now_min) + minutes, DAY_MIN - 1)
    why = await _extension_blocker(db, tier, s, end, new_end, label)
    if why:
        fits = 0
        for step in range(minutes - 5, 0, -5):
            if await _extension_blocker(db, tier, s, end, min(max(end, now_min) + step, DAY_MIN - 1), label) is None:
                fits = step
                break
        extra = f" You can add up to {fits} minutes." if fits else " No more time can be added."
        if not fits:
            extra += await _next_free_note(db, tier, s, end, label)
        raise BadRequestException(why + extra, "NO_SEAT")
    s.end_time = to_time(new_end)
    s.planned_minutes = (s.planned_minutes or 60) + minutes
    await _sync_linked_booking(db, s)
    return s


async def _khelo_blocker(db: AsyncSession, tier: HardwareTier, b: Booking, lo: int, hi: int) -> Optional[str]:
    """Why a Khelo booking cannot run on in [lo, hi): an event hold on the whole setup, or other Khelo / counter customers
    that need the seats. None when the time is free."""
    seats = int(b.seats_count or 1)
    for h in await active_holds(db, tier.id, b.session_date):
        if h.machine_nos is not None:
            continue
        hs, he = span(h.start_time, h.end_time)
        if hs < hi and he > lo:
            return f"The café has an event hold ({h.reason}) from {_clock(hs)}."
    if await free_seats(db, tier, b.session_date, lo, hi) < seats:
        rows = (await db.execute(select(Booking).where(
            Booking.hardware_tier_id == tier.id, Booking.session_date == b.session_date, Booking.id != b.id,
            Booking.status.in_(SEAT_HOLDING_STATUSES)).order_by(Booking.start_time))).scalars().all()
        nxt = next((span(x.start_time, x.end_time)[0] for x in rows if span(x.start_time, x.end_time)[0] < hi and span(x.start_time, x.end_time)[1] > lo), None)
        return f"Another booking{f' starting at {_clock(nxt)}' if nxt is not None else ''} needs {'these seats' if seats > 1 else 'this seat'}."
    return None


async def extend_khelo_booking(db: AsyncSession, b: Booking, minutes: int) -> Booking:
    """The café adds time to (or takes accidental time off) a customer who booked on Khelo and is playing now.
    Same rules as a walk-in: refused if the next slot is taken. Only the booking's end time moves here. The extra money is
    collected at the counter (a Counter sale), never through Khelo."""
    if b.status not in (BookingStatus.CHECKED_IN, BookingStatus.ACTIVE):
        raise BadRequestException("Check them in first. Time can be added once they are playing.", "NOT_PLAYING")
    minutes = int(minutes)
    tier = await lock_tier(db, b.hardware_tier_id)
    now = now_ist()
    start, end = span(b.start_time, b.end_time)
    now_min = minutes_of(now.timetz().replace(tzinfo=None)) if b.session_date == now.date() else end
    if minutes < 0:
        take = -minutes
        most = max(0, (min(end - start - 15, end - max(now_min + 1, start)) // 5) * 5)
        if take > most:
            raise BadRequestException("That time has already been played, so it cannot be taken off." if most <= 0
                                      else f"Part of that time has already been played. The most you can take off is {most} minutes.", "TIME_PLAYED")
        b.end_time = to_time(end - take)
    else:
        new_end = min(max(end, now_min) + minutes, DAY_MIN - 1)
        why = await _khelo_blocker(db, tier, b, end, new_end)
        if why:
            fits = 0
            for st in range(minutes - 5, 0, -5):
                if await _khelo_blocker(db, tier, b, end, min(max(end, now_min) + st, DAY_MIN - 1)) is None:
                    fits = st
                    break
            raise BadRequestException(why + (f" You can add up to {fits} minutes." if fits else " No more time can be added."), "NO_SEAT")
        b.end_time = to_time(new_end)
    b.duration_hours = round((span(b.start_time, b.end_time)[1] - start) / 60, 2)
    return b


async def end_session(db: AsyncSession, s: CounterSession, *, payments: list[dict], discount: float = 0,
                      reason: Optional[str] = None, by: Optional[UUID] = None) -> CounterSession:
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
        add_payment(s, _check_mode(p["mode"]), Decimal(str(p["amt"])), "end", by)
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


async def collect(s: CounterSession, tier: HardwareTier, mode: str, amount: Optional[float] = None, by: Optional[UUID] = None) -> Decimal:
    now = now_ist()
    due = bill_now(tier, s, now)
    owe = due - paid_total(s.payments)
    amt = Decimal(str(amount)) if amount is not None else owe
    if owe <= 0:
        raise BadRequestException("Nothing left to collect on this one.", "NOTHING_DUE")
    if amt > owe:
        raise BadRequestException("That is more than what is left to collect.", "TOO_MUCH")
    add_payment(s, _check_mode(mode), amt, "later" if s.status == "finished" else "during", by)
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
    linked = await link_states(db, [x for x in sessions if x.status == "held"])
    for s in sessions:
        tier = tiers.get(s.tier_id)
        if not tier:
            continue
        if s.id in linked and linked[s.id][0] != "stale":
            continue  # shown as the Khelo booking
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
    linked = await link_states(db, cs_rows)
    walk = [(span(r.start_time, r.end_time)[0], effective_end_min(r, now), 1, r.machine_no, r.status)
            for r in cs_rows if not held_released(r, now)
            and not (r.id in linked and (linked[r.id][0] == "gone" or (linked[r.id][0] == "stale" and link_overdue(r))))]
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


async def restore_check(db: AsyncSession, s: CounterSession) -> None:
    """Undo of a removed entry: only if its machine and seat are still free. Someone may have taken them since."""
    if s.status not in ("held", "playing"):
        return
    tier = await lock_tier(db, s.tier_id)
    a, b = span(s.start_time, s.end_time)
    now = now_ist()
    if any(x < b and y > a for x, y, _ in await counter_intervals(db, tier.id, s.session_date, now, exclude=s.id, machine_no=s.machine_no)):
        raise BadRequestException("Too late to undo: that machine has been given to someone else since.", "MACHINE_BUSY")
    if await free_seats(db, tier, s.session_date, max(a, minutes_of(now.timetz().replace(tzinfo=None)) if s.session_date == now.date() else a), b, exclude=s.id) < 1:
        raise BadRequestException("Too late to undo: a Khelo booking has taken that seat since.", "NO_SEAT")


async def ensure_units(db: AsyncSession, tier: HardwareTier) -> list[HardwareTierUnit]:
    """Machines that were only numbered become real units (same count, same order), so one can be renamed or
    marked not working while every session keeps pointing at the same machine number."""
    machines = await tier_machines(db, tier)
    units = list((await db.execute(select(HardwareTierUnit).where(HardwareTierUnit.tier_id == tier.id)
                                   .order_by(HardwareTierUnit.created_at, HardwareTierUnit.label))).scalars().all())
    base = datetime.now(timezone.utc) - timedelta(seconds=len(machines) + 5)
    if not units:
        units = [HardwareTierUnit(tier_id=tier.id, label=m["label"]) for m in machines]
        db.add_all(units)
    for i, u in enumerate(units):   # fix the order in stone
        u.created_at = base + timedelta(milliseconds=i)
    return units


async def set_machine_working(db: AsyncSession, tier: HardwareTier, machine_no: int, working: bool) -> str:
    """Mark one machine not working (broken, being repaired) or working again. A not-working machine is
    taken off the floor and off Khelo booking (the booking side subtracts maintenance units)."""
    machines = await tier_machines(db, tier)
    if not 1 <= machine_no <= len(machines):
        raise NotFoundException("That machine was not found.")
    label = machines[machine_no - 1]["label"]
    if not working:
        now = now_ist()
        busy = (await db.execute(select(CounterSession).where(
            CounterSession.tier_id == tier.id, CounterSession.machine_no == machine_no, CounterSession.status == "playing"))).scalars().first()
        if busy:
            raise BadRequestException(f"Someone is playing on {label}. Move them to another machine first, then mark it.", "IN_USE")
        held = [r for r in (await db.execute(select(CounterSession).where(
            CounterSession.tier_id == tier.id, CounterSession.machine_no == machine_no, CounterSession.status == "held",
            CounterSession.session_date >= now.date()))).scalars().all() if not held_released(r, now)]
        if held:
            r = sorted(held, key=lambda x: (x.session_date, x.start_time))[0]
            raise BadRequestException(f"{label} is reserved for {r.guest_name or 'a customer'} at {_clock(minutes_of(r.start_time))}"
                                      f"{'' if r.session_date == now.date() else ' on ' + r.session_date.strftime('%d %b')}. Move that reservation first.", "RESERVED")
    units = await ensure_units(db, tier)
    units[machine_no - 1].status = UnitStatus.AVAILABLE.value if working else UnitStatus.MAINTENANCE.value
    return label


# ---------------------------------------------------------------- what the counter must hear about
async def counter_alerts(db: AsyncSession, cafe_id: UUID, now: Optional[datetime] = None) -> dict:
    """For the Counter's pop-up and warnings.
    bookings: Khelo bookings paid (or changed) in the last few hours that are still to come. The screen pops up the
              ones it has not shown yet, so the owner learns the slot is taken without anyone calling.
    clashes:  a coming Khelo booking today that will not have a seat if the walk-ins now playing carry on. Khelo only
              keeps an "until they leave" walk-in's seat a rolling hour ahead, and a walk-in can stay past their time,
              so the Counter must say so early ("Ask PS5 2 to finish by 6 PM") instead of the customer finding no seat."""
    now = now or now_ist()
    now_min = minutes_of(now.timetz().replace(tzinfo=None))
    today = now.date()
    since = datetime.now(timezone.utc) - timedelta(hours=6)
    tiers = {t.id: t for t in (await db.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe_id))).scalars().all()}
    rows = (await db.execute(select(Booking, User.full_name, User.phone_number).join(User, User.id == Booking.gamer_id).where(
        Booking.cafe_id == cafe_id, Booking.session_date >= today,
        Booking.status.in_((BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN, BookingStatus.ACTIVE))))).all()
    bookings = []
    for b, name, phone in rows:
        if _utc(b.updated_at) < since and _utc(b.created_at) < since:
            continue
        if b.session_date == today and span(b.start_time, b.end_time)[1] <= now_min:
            continue
        t = tiers.get(b.hardware_tier_id)
        bookings.append({
            "id": str(b.id), "ref": b.booking_reference, "date": b.session_date.isoformat(),
            "from": b.start_time.strftime("%H:%M"), "to": b.end_time.strftime("%H:%M"),
            "setup": t.name if t else "", "seats": int(b.seats_count or 1), "name": (name or "").strip() or None,
            "phone": phone, "amount": float(Decimal(str(b.base_amount or 0)) - Decimal(str(b.discount_amount or 0))),
            "checked_in": b.status != BookingStatus.CONFIRMED,
        })

    clashes = []
    todays = [(b, n) for b, n, _p in rows if b.session_date == today and b.status == BookingStatus.CONFIRMED
              and span(b.start_time, b.end_time)[0] > now_min]
    for tid in {b.hardware_tier_id for b, _n in todays}:
        tier = tiers.get(tid)
        if not tier:
            continue
        machines = await tier_machines(db, tier)
        physical = sum(1 for m in machines if not m["off"])
        label = {m["no"]: m["label"] for m in machines}
        playing = (await db.execute(select(CounterSession).where(
            CounterSession.tier_id == tid, CounterSession.status == "playing",
            CounterSession.session_date <= today))).scalars().all()
        # if everyone playing now carries on: open ones and the ones past their time keep their seat all evening
        stay = []
        for r in playing:
            e = effective_end_min(r, now) if r.session_date == today else now_min + 1
            open_ended = (r.kind == "open" and leave_by_min(r, now_min) is None) or r.session_date < today or e <= now_min + 1
            stay.append((r, DAY_MIN if open_ended else e, open_ended))
        others = [(span(b.start_time, b.end_time), int(b.seats_count or 1)) for b, _n, _p in rows
                  if b.hardware_tier_id == tid and b.session_date == today]
        # reservations and event holds (counter_intervals also lists the people playing; take those back out,
        # they are counted in `stay` with how long they may really stay)
        held = await counter_intervals(db, tid, today, now)
        live = [(span(r.start_time, r.end_time)[0] if r.session_date == today else 0,
                 effective_end_min(r, now) if r.session_date == today else now_min + OPEN_HOLD_MIN) for r in playing]
        for b, name in sorted([x for x in todays if x[0].hardware_tier_id == tid], key=lambda x: x[0].start_time):
            bs = span(b.start_time, b.end_time)[0]
            on_khelo = sum(n for (s_, e_), n in others if s_ <= bs < e_)
            walk = sum(1 for _r, e, _o in stay if e > bs)
            rest = sum(n for a_, c_, n in held if a_ <= bs < c_) - sum(1 for a_, c_ in live if a_ <= bs < c_)
            if on_khelo + walk + max(0, rest) <= physical:
                continue
            culprits = [label.get(r.machine_no, f"{tier.name} {r.machine_no}") for r, e, o in stay if o]
            if not culprits:
                continue   # a fixed-time walk-in ending later is refused at start; nothing new to warn about
            clashes.append({
                "booking_id": str(b.id), "ref": b.booking_reference, "name": (name or "").strip() or None,
                "setup": tier.name, "from": b.start_time.strftime("%H:%M"), "seats": int(b.seats_count or 1),
                "machines": culprits,
            })
    return {"bookings": bookings, "clashes": clashes}
