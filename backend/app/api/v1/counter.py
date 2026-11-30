"""/owner/counter: the café's till. Floor, start/end/collect, the day's list and tally, food sales, close day."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_staff_or_owner
from app.core.exceptions import BadRequestException, NotFoundException
from app.core.time import IST, now_ist
from app.database import get_db
from app.models.booking import Booking, BookingStatus, SEAT_HOLDING_STATUSES
from app.models.counter import CounterSale, CounterSession, CounterDayClose, CounterMenuItem
from app.models.hardware_tier import HardwareTier
from app.models.hardware_tier_unit import HardwareTierUnit
from app.models.user import User
from app.services import counter_service as cs
from app.services import counter_holds as ch

router = APIRouter(prefix="/owner/counter", tags=["Owner Counter"])

Mode = Literal["cash", "upi", "card"]


async def _cafe(user: User, db: AsyncSession):
    from app.api.v1.owner import _resolve_owner_cafe
    cafe = await _resolve_owner_cafe(user, db)
    if not cafe:
        raise NotFoundException("No café found for this account.")
    return cafe


def _ok(data):
    return {"success": True, "data": data}


def _pdate(raw: Optional[str]) -> date:
    if not raw:
        return now_ist().date()
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise BadRequestException("Date must look like 2026-11-30.", "BAD_DATE")


def _tmin(raw: Optional[str]) -> Optional[int]:
    if raw in (None, ""):
        return None
    try:
        h, m = raw.split(":")[:2]
        return int(h) * 60 + int(m)
    except Exception:
        raise BadRequestException("Time must look like 13:30.", "BAD_TIME")


# ------------------------------------------------------------------ models
class StartIn(BaseModel):
    tier_id: UUID
    machine_no: int = Field(ge=1)
    kind: Literal["timed", "open", "day"] = "timed"
    minutes: Optional[int] = Field(default=None, ge=15, le=720)
    from_time: Optional[str] = None            # "HH:MM"; empty = now
    to_time: Optional[str] = None              # only for a finished customer written in from the notebook
    date: Optional[str] = None
    name: Optional[str] = Field(default=None, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=20)
    controllers: int = Field(default=1, ge=1, le=8)
    pay_mode: Optional[Mode] = None
    pay_amount: Optional[float] = Field(default=None, gt=0)
    reserved_for: Optional[Literal["owner", "friend", "regular", "other"]] = None


class PayItem(BaseModel):
    mode: Mode
    amt: float = Field(gt=0)


class EndIn(BaseModel):
    payments: list[PayItem] = []
    discount: float = Field(default=0, ge=0)
    reason: Optional[str] = Field(default=None, max_length=120)


class CollectIn(BaseModel):
    mode: Mode
    amount: Optional[float] = Field(default=None, gt=0)


class ExtendIn(BaseModel):
    minutes: int = Field(default=30, ge=5, le=240)


class EditIn(BaseModel):
    name: Optional[str] = Field(default=None, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=20)
    change_mode_to: Optional[Mode] = None


class MoveIn(BaseModel):
    machine_no: int = Field(ge=1)


class SaleIn(BaseModel):
    category: Literal["food", "drinks", "other"]
    amount: float = Field(gt=0, le=100000)
    mode: Mode
    note: Optional[str] = Field(default=None, max_length=120)


class CloseIn(BaseModel):
    date: Optional[str] = None
    counted_cash: float = Field(ge=0)
    note: Optional[str] = Field(default=None, max_length=500)


# ------------------------------------------------------------------ views
def _session_json(s: CounterSession, tier: HardwareTier, label: str, now: datetime) -> dict:
    due = cs.bill_now(tier, s, now)
    paid = cs.paid_total(s.payments)
    start, end = cs.span(s.start_time, s.end_time)
    return {
        "id": str(s.id), "status": s.status, "kind": s.kind, "machine_no": s.machine_no, "machine": label,
        "name": s.guest_name, "phone": s.guest_phone, "controllers": s.controllers,
        "date": s.session_date.isoformat(), "from": s.start_time.strftime("%H:%M"), "to": s.end_time.strftime("%H:%M"),
        "started_at": s.started_at.isoformat() if s.started_at else None,
        "planned_minutes": s.planned_minutes, "bill": float(due), "paid": float(paid), "owes": float(max(Decimal(0), due - paid)),
        "time_up": bool(s.status == "playing" and s.kind == "timed" and s.session_date == now.date()
                        and cs.minutes_of(now.timetz().replace(tzinfo=None)) >= end),
        "discount": float(s.discount_amount or 0), "reserved_for": s.reserved_for,
    }


@router.get("/floor")
async def floor(user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    now = now_ist()
    today = now.date()
    now_min = cs.minutes_of(now.timetz().replace(tzinfo=None))
    tiers = (await db.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe.id, HardwareTier.is_active.is_(True))
                              .order_by(HardwareTier.created_at))).scalars().all()
    sessions = (await db.execute(select(CounterSession).where(
        CounterSession.cafe_id == cafe.id, CounterSession.status.in_(("held", "playing")),
        or_(CounterSession.session_date == today, CounterSession.status == "playing")))).scalars().all()
    bookings = (await db.execute(
        select(Booking, User.full_name).join(User, User.id == Booking.gamer_id).where(
            Booking.cafe_id == cafe.id, Booking.session_date == today,
            Booking.status.in_(SEAT_HOLDING_STATUSES)).order_by(Booking.start_time))).all()
    out = []
    for t in tiers:
        machines = await cs.tier_machines(db, t)
        by_no = {m["no"]: {**m, "state": "off" if m["off"] else "free", "session": None, "khelo": None, "event": None, "free_until": None}
                 for m in machines}
        next_busy: dict[int, int] = {}
        for s in [x for x in sessions if x.tier_id == t.id]:
            m = by_no.get(s.machine_no)
            if not m or cs.held_released(s, now):
                continue
            j = _session_json(s, t, m["label"], now)
            if s.status == "playing":
                m["state"] = "timeup" if j["time_up"] else "playing"
                m["session"] = j
            else:
                st, _ = cs.span(s.start_time, s.end_time)
                if st - now_min <= 60 and m["state"] == "free":
                    m["state"] = "held"
                    m["session"] = j
                elif st > now_min:
                    next_busy[s.machine_no] = min(next_busy.get(s.machine_no, cs.DAY_MIN), st)
        on_hold, hold_next = await ch.floor_marks(db, t.id, today, now_min)
        for no, info in on_hold.items():
            if no in by_no and by_no[no]["state"] == "free":
                by_no[no]["state"] = "event"
                by_no[no]["event"] = info
        for no, st in hold_next.items():
            next_busy[no] = min(next_busy.get(no, cs.DAY_MIN), st)
        for no, mm in by_no.items():
            if mm["state"] == "free" and no in next_busy:
                mm["free_until"] = f"{next_busy[no] // 60:02d}:{next_busy[no] % 60:02d}"
        free_order = [m for m in machines if by_no[m["no"]]["state"] == "free"]
        upcoming = []
        for b, gname in [x for x in bookings if x[0].hardware_tier_id == t.id]:
            bs, be = cs.span(b.start_time, b.end_time)
            if be <= now_min:
                continue
            info = {"id": str(b.id), "reference": b.booking_reference, "name": (gname or "").split(" ")[0],
                    "from": b.start_time.strftime("%H:%M"), "to": b.end_time.strftime("%H:%M"),
                    "seats": int(b.seats_count or 1), "checked_in": b.status in (BookingStatus.CHECKED_IN, BookingStatus.ACTIVE)}
            if info["checked_in"] or bs - now_min <= 60:
                for _ in range(info["seats"]):
                    if not free_order:
                        break
                    m = free_order.pop(0)
                    by_no[m["no"]]["state"] = "playing_khelo" if info["checked_in"] else "khelo"
                    by_no[m["no"]]["khelo"] = info
            else:
                upcoming.append(info)
        out.append({
            "tier_id": str(t.id), "name": t.name, "platform": t.platform.value if t.platform else None,
            "taxonomy_key": t.taxonomy_key, "activity_kind": t.activity_kind, "tier_type": t.tier_type,
            "default_minutes": t.default_booking_minutes or 60, "min_minutes": t.min_booking_minutes or 60,
            "price_per_hour": float(t.price_per_hour), "controllers": bool(t.platform and t.platform.value == "ps5"),
            "machines": [{"no": m["no"], "label": m["label"], "state": by_no[m["no"]]["state"],
                          "session": by_no[m["no"]]["session"], "khelo": by_no[m["no"]]["khelo"],
                          "event": by_no[m["no"]]["event"], "free_until": by_no[m["no"]]["free_until"]} for m in machines],
            "upcoming_khelo": upcoming,
        })
    return _ok({"cafe": {"id": str(cafe.id), "name": cafe.name}, "now": now.isoformat(), "now_min": now_min, "setups": out})


@router.get("/quote")
async def quote(tier_id: UUID, minutes: int, controllers: int = 1, user: User = Depends(require_staff_or_owner),
                db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    t = (await db.execute(select(HardwareTier).where(HardwareTier.id == tier_id, HardwareTier.cafe_id == cafe.id))).scalars().first()
    if not t:
        raise NotFoundException("That setup was not found.")
    return _ok({"price": float(cs.bill_for_minutes(t, minutes, controllers))})


@router.get("/slots")
async def slots(tier_id: UUID, machine_no: int, minutes: int = 60, date_: Optional[str] = Query(None, alias="date"),
                user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    t = (await db.execute(select(HardwareTier).where(HardwareTier.id == tier_id, HardwareTier.cafe_id == cafe.id))).scalars().first()
    if not t:
        raise NotFoundException("That setup was not found.")
    o, c = cafe.opening_time, cafe.closing_time
    first, last = 10 * 60, 22 * 60 + 30
    if o and c:
        om, cm = o.hour * 60 + o.minute, c.hour * 60 + c.minute
        first = (om // 30) * 30
        last = 23 * 60 + 30 if (cm <= om or cm >= 23 * 60 + 30) else cm - 30   # overnight and 24-hour cafés run to the end of the day
        if last <= first:
            first, last = 0, 23 * 60 + 30
    return _ok(await cs.slot_map(db, t, machine_no, _pdate(date_), max(15, min(minutes, 720)), first=first, last=last))


@router.get("/day")
async def day(date_: Optional[str] = Query(None, alias="date"), user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    d = _pdate(date_)
    data = await cs.day_register(db, cafe.id, d)
    close = (await db.execute(select(CounterDayClose).where(CounterDayClose.cafe_id == cafe.id, CounterDayClose.close_date == d))).scalars().first()
    data["closed"] = None if not close else {"counted_cash": float(close.counted_cash), "expected_cash": float(close.expected_cash),
                                             "note": close.note, "at": close.closed_at.astimezone(IST).isoformat()}
    return _ok(data)


@router.post("/sessions")
async def start(body: StartIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    s = await cs.start_session(
        db, cafe.id, user, tier_id=body.tier_id, machine_no=body.machine_no, kind=body.kind, minutes=body.minutes,
        from_minute=_tmin(body.from_time), day=_pdate(body.date) if body.date else None, name=body.name, phone=body.phone,
        controllers=body.controllers, pay_mode=body.pay_mode, pay_amount=body.pay_amount, past_end_minute=_tmin(body.to_time),
        reserved_for=body.reserved_for)
    await db.commit()
    return _ok({"id": str(s.id), "status": s.status})


@router.post("/sessions/{sid}/begin")
async def begin(sid: UUID, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    s = await cs.begin_held(db, await cs.get_session(db, cafe.id, sid))
    await db.commit()
    return _ok({"id": str(s.id), "status": s.status})


@router.post("/sessions/{sid}/extend")
async def extend(sid: UUID, body: ExtendIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    s = await cs.extend_session(db, await cs.get_session(db, cafe.id, sid), body.minutes)
    await db.commit()
    return _ok({"id": str(s.id), "to": s.end_time.strftime("%H:%M")})


@router.post("/sessions/{sid}/end")
async def end(sid: UUID, body: EndIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    s = await cs.end_session(db, await cs.get_session(db, cafe.id, sid), payments=[p.model_dump() for p in body.payments],
                             discount=body.discount, reason=body.reason)
    await db.commit()
    return _ok({"id": str(s.id), "bill": float(s.bill_amount or 0)})


@router.post("/sessions/{sid}/reopen")
async def reopen(sid: UUID, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    s = await cs.reopen_session(db, await cs.get_session(db, cafe.id, sid))
    await db.commit()
    return _ok({"id": str(s.id), "status": s.status})


@router.post("/sessions/{sid}/collect")
async def collect(sid: UUID, body: CollectIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    s = await cs.get_session(db, cafe.id, sid)
    tier = (await db.execute(select(HardwareTier).where(HardwareTier.id == s.tier_id))).scalars().first()
    amt = await cs.collect(s, tier, body.mode, body.amount)
    await db.commit()
    return _ok({"collected": float(amt)})


@router.patch("/sessions/{sid}")
async def edit(sid: UUID, body: EditIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    s = await cs.get_session(db, cafe.id, sid)
    if body.name is not None:
        s.guest_name = body.name.strip()[:80] or None
    if body.phone is not None:
        s.guest_phone = cs._clean_phone(body.phone)
    if body.change_mode_to:
        modes = {p["mode"] for p in (s.payments or []) if p.get("amt", 0) > 0}
        if len(modes) != 1:
            raise BadRequestException("This one was paid in more than one way. It cannot be changed here.", "SPLIT_PAID")
        s.payments = [{**p, "mode": body.change_mode_to} for p in s.payments]
    await db.commit()
    return _ok({"id": str(s.id)})


@router.post("/sessions/{sid}/move")
async def move(sid: UUID, body: MoveIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    s = await cs.get_session(db, cafe.id, sid)
    if s.status not in ("playing", "held"):
        raise BadRequestException("Only a customer who is playing can be moved.", "NOT_MOVABLE")
    tier = await cs.lock_tier(db, s.tier_id)
    mach = next((m for m in await cs.tier_machines(db, tier) if m["no"] == body.machine_no), None)
    if not mach or mach["off"]:
        raise BadRequestException("That machine is not working.", "MACHINE_OFF")
    st, _ = cs.span(s.start_time, s.end_time)
    clash = await cs.counter_intervals(db, tier.id, s.session_date, now_ist(), exclude=s.id, machine_no=body.machine_no)
    if any(a < cs.span(s.start_time, s.end_time)[1] and b > st for a, b, _ in clash):
        raise BadRequestException(f"{mach['label']} is already taken in that time.", "MACHINE_BUSY")
    s.machine_no = body.machine_no
    await db.commit()
    return _ok({"id": str(s.id), "machine": mach["label"]})


@router.delete("/sessions/{sid}")
async def delete(sid: UUID, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    s = await cs.get_session(db, cafe.id, sid)
    s.status = "cancelled"   # soft delete: kept for the audit trail, out of every total
    await db.commit()
    return _ok({"id": str(s.id)})


@router.post("/sessions/{sid}/restore")
async def restore(sid: UUID, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    s = await cs.get_session(db, cafe.id, sid)
    if s.status != "cancelled":
        raise BadRequestException("Nothing to restore.", "NOT_CANCELLED")
    s.status = "finished" if s.ended_at else ("held" if s.started_at is None else "playing")
    await db.commit()
    return _ok({"id": str(s.id), "status": s.status})


@router.post("/sales")
async def add_sale(body: SaleIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    x = CounterSale(cafe_id=cafe.id, sale_date=now_ist().date(), category=body.category, amount=body.amount,
                    mode=body.mode, note=(body.note or None), created_by=user.id)
    db.add(x)
    await db.commit()
    return _ok({"id": str(x.id)})


@router.delete("/sales/{sale_id}")
async def cancel_sale(sale_id: UUID, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    x = (await db.execute(select(CounterSale).where(CounterSale.id == sale_id, CounterSale.cafe_id == cafe.id))).scalars().first()
    if not x:
        raise NotFoundException("Sale not found.")
    x.cancelled = True
    await db.commit()
    return _ok({"id": str(x.id)})


@router.post("/close")
async def close_day(body: CloseIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    d = _pdate(body.date)
    data = await cs.day_register(db, cafe.id, d)
    running = [r for r in data["rows"] if r["kind"] == "session" and r["status"] == "playing"]
    if running:
        raise BadRequestException("Someone is still playing. End their session first.", "STILL_PLAYING")
    expected = Decimal(str(data["tally"]["cash"]))
    row = (await db.execute(select(CounterDayClose).where(CounterDayClose.cafe_id == cafe.id, CounterDayClose.close_date == d))).scalars().first()
    if row:
        row.counted_cash, row.expected_cash, row.note, row.closed_by = body.counted_cash, expected, body.note, user.id
    else:
        db.add(CounterDayClose(cafe_id=cafe.id, close_date=d, counted_cash=body.counted_cash, expected_cash=expected,
                               note=body.note, closed_by=user.id))
    await db.commit()
    return _ok({"expected_cash": float(expected), "counted_cash": body.counted_cash,
                "difference": float(Decimal(str(body.counted_cash)) - expected)})


# ------------------------------------------------------------------ set aside: reservations and event holds
class HoldItem(BaseModel):
    tier_id: UUID
    machine_nos: Optional[list[int]] = None      # None = every working machine of the setup


class HoldIn(BaseModel):
    items: list[HoldItem] = Field(min_length=1, max_length=12)
    date: str
    from_time: str
    to_time: str
    reason: str = Field(min_length=2, max_length=80)
    show_public: bool = True


class RenameIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)


@router.get("/upcoming")
async def upcoming(user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    return _ok(await ch.upcoming_for_cafe(db, cafe.id, now_ist().date()))


@router.post("/holds")
async def make_hold(body: HoldIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    f, t = _tmin(body.from_time), _tmin(body.to_time)
    if f is None or t is None:
        raise BadRequestException("Pick a start and an end time.", "BAD_TIME")
    if t == 0:
        t = cs.DAY_MIN
    r = await ch.create_holds(db, cafe.id, user, items=[i.model_dump() for i in body.items], day=_pdate(body.date),
                              from_min=f, to_min=t, reason=body.reason, show_public=body.show_public)
    await db.commit()
    return _ok(r)


@router.delete("/holds/{hold_id}")
async def drop_hold(hold_id: UUID, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    await ch.cancel_hold_group(db, cafe.id, hold_id)
    await db.commit()
    return _ok({"id": str(hold_id)})


@router.patch("/setups/{tier_id}")
async def rename_setup(tier_id: UUID, body: RenameIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    """Rename a setup from the floor, for example PS5 to PS5 Sofa. One name everywhere, customers included.
    The price is edited in Setups and prices, where length prices and co-op live."""
    cafe = await _cafe(user, db)
    t = (await db.execute(select(HardwareTier).where(HardwareTier.id == tier_id, HardwareTier.cafe_id == cafe.id))).scalars().first()
    if not t:
        raise NotFoundException("That setup was not found.")
    name = " ".join(body.name.split())
    if not name:
        raise BadRequestException("Give it a name.", "NEED_NAME")
    clash = (await db.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe.id, HardwareTier.id != t.id,
                                                          HardwareTier.is_active.is_(True)))).scalars().all()
    if any(c.name.strip().lower() == name.lower() for c in clash):
        raise BadRequestException("You already have a setup with that name.", "NAME_TAKEN")
    t.name = name
    await db.commit()
    return _ok({"id": str(t.id), "name": t.name})


# ------------------------------------------------------------------ rename one machine (PS5 1 -> PS5 Sofa 1)
class MachineRenameIn(BaseModel):
    name: str = Field(min_length=1, max_length=50)


@router.patch("/setups/{tier_id}/machines/{machine_no}")
async def rename_machine(tier_id: UUID, machine_no: int, body: MachineRenameIn, user: User = Depends(require_staff_or_owner),
                         db: AsyncSession = Depends(get_db)):
    """Give one machine its own name. Machines that were only numbered become real units first
    (same count, same order), so every session keeps pointing at the same machine."""
    from datetime import timezone as _tz
    cafe = await _cafe(user, db)
    t = (await db.execute(select(HardwareTier).where(HardwareTier.id == tier_id, HardwareTier.cafe_id == cafe.id))).scalars().first()
    if not t:
        raise NotFoundException("That setup was not found.")
    name = " ".join(body.name.split())
    if not name:
        raise BadRequestException("Give it a name.", "NEED_NAME")
    machines = await cs.tier_machines(db, t)
    if not 1 <= machine_no <= len(machines):
        raise NotFoundException("That machine was not found.")
    if any(m["no"] != machine_no and m["label"].strip().lower() == name.lower() for m in machines):
        raise BadRequestException("Another machine here already has that name.", "NAME_TAKEN")
    units = list((await db.execute(select(HardwareTierUnit).where(HardwareTierUnit.tier_id == t.id)
                                   .order_by(HardwareTierUnit.created_at, HardwareTierUnit.label))).scalars().all())
    base = datetime.now(_tz.utc) - timedelta(seconds=len(machines) + 5)
    if not units:
        units = [HardwareTierUnit(tier_id=t.id, label=m["label"]) for m in machines]
        db.add_all(units)
    # Fix the order in stone, so changing a label can never shuffle which machine is "number 3".
    for i, u in enumerate(units):
        u.created_at = base + timedelta(milliseconds=i)
    units[machine_no - 1].label = name
    await db.commit()
    return _ok({"no": machine_no, "label": name})


# ------------------------------------------------------------------ the café's own menu
class MenuIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    price: float = Field(gt=0, le=100000)
    category: Literal["food", "drinks", "other"] = "food"


def _menu_json(x: CounterMenuItem) -> dict:
    return {"id": str(x.id), "name": x.name, "price": float(x.price), "category": x.category}


@router.get("/menu")
async def menu_list(user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    rows = (await db.execute(select(CounterMenuItem).where(CounterMenuItem.cafe_id == cafe.id, CounterMenuItem.is_active.is_(True))
                             .order_by(CounterMenuItem.name))).scalars().all()
    return _ok({"items": [_menu_json(x) for x in rows]})


@router.post("/menu")
async def menu_add(body: MenuIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    name = " ".join(body.name.split())
    same = (await db.execute(select(CounterMenuItem).where(CounterMenuItem.cafe_id == cafe.id, CounterMenuItem.is_active.is_(True)))).scalars().all()
    hit = next((x for x in same if x.name.lower() == name.lower()), None)
    if hit:  # typing the same item again just updates its price
        hit.price, hit.category = body.price, body.category
        x = hit
    else:
        x = CounterMenuItem(cafe_id=cafe.id, name=name, price=body.price, category=body.category)
        db.add(x)
    await db.commit()
    return _ok(_menu_json(x))


@router.patch("/menu/{item_id}")
async def menu_edit(item_id: UUID, body: MenuIn, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    x = (await db.execute(select(CounterMenuItem).where(CounterMenuItem.id == item_id, CounterMenuItem.cafe_id == cafe.id,
                                                       CounterMenuItem.is_active.is_(True)))).scalars().first()
    if not x:
        raise NotFoundException("That item was not found.")
    x.name, x.price, x.category = " ".join(body.name.split()), body.price, body.category
    await db.commit()
    return _ok(_menu_json(x))


@router.delete("/menu/{item_id}")
async def menu_remove(item_id: UUID, user: User = Depends(require_staff_or_owner), db: AsyncSession = Depends(get_db)):
    cafe = await _cafe(user, db)
    x = (await db.execute(select(CounterMenuItem).where(CounterMenuItem.id == item_id, CounterMenuItem.cafe_id == cafe.id))).scalars().first()
    if not x:
        raise NotFoundException("That item was not found.")
    x.is_active = False  # past sales keep their text
    await db.commit()
    return _ok({"id": str(x.id)})
