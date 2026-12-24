"""Drops: public page + reserving (/drops) and the café's view (/owner/drops).

The public page needs no login; reserving does. See services/drop_service.py
for the seat and payment rules.
"""
from __future__ import annotations

import csv
import io
import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.game_platforms import GAME_RULES, fit as game_fit, rule_for as game_rule_for
from app.api.deps import get_current_active_user, get_optional_user, get_user_roles, require_admin
from app.config import settings
from app.core.exceptions import ForbiddenException, NotFoundException
from app.database import get_db
from app.models.cafe import Cafe
from app.models.drop import Drop, DropBlock, DropReservation, DropWaitlist
from app.models.hardware_tier import HardwareTier
from app.models.user import User
from app.services import drop_service as svc
from app.services.challenge_day import qr_data_url

public_router = APIRouter(prefix="/drops", tags=["Drops"])
owner_router = APIRouter(prefix="/owner/drops", tags=["Owner Drops"])


class _Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return svc._aware(dt).isoformat() if dt else None


def _site() -> str:
    return settings.FRONTEND_URL.rstrip("/")


def _open_until(drop: Drop) -> Optional[datetime]:
    """Latest start people can book online. Once the game is out, normal-hours slots can be asked for a week
    ahead, so a casual drop never closes earlier than that (a late-night session keeps its own 48 hours)."""
    limit = svc.bookable_until(drop)
    if limit is not None and svc.casual(drop):
        limit = max(limit, svc.now_utc() + timedelta(days=7))
    return limit


def _block_out(drop: Drop, b: DropBlock, hour_free: Optional[dict] = None) -> dict:
    per_seat = svc.block_price_per_seat(drop, b)
    return {
        "id": str(b.id),
        "date": b.session_date.isoformat(),
        # Past midnight the end reads 26:00 (04:00 next day), the form the slider understands.
        "startTime": svc.hhmm(svc.open_from(drop, b)),
        "endTime": svc.hhmm(svc.block_span(b)[1]),
        "hours": float(svc.block_hours(b)) if svc.open_from(drop, b) == svc.block_span(b)[0]
                 else (svc.block_span(b)[1] - svc.open_from(drop, b)) / 60,
        "seatsTotal": b.seats_total,
        "seatsLeft": max(0, b.seats_total - b.seats_taken),
        "pricePerSeat": float(per_seat),
        "balancePerSeat": float(max(0, per_seat - svc.advance_due(svc.money(per_seat), svc.money(drop.deposit_amount)))),
        "hourFree": hour_free or {},
        "started": svc.block_closed(drop, b),
        # This date's price windows (its own, or the drop's usual ones).
        "timePrices": svc.bands_for(drop, b.session_date),
    }


async def _labels(db: AsyncSession, drop: Drop) -> dict[str, str]:
    """Console key -> its name ("PS5 Pro 2")."""
    return {c["key"]: c["label"] for c in await svc.console_list(db, drop)}


def _console_names(r: DropReservation, labels: Optional[dict]) -> list[str]:
    return [labels[u] for u in (r.units or []) if labels and u in labels]


def _reservation_out(drop: Drop, r: DropReservation, block: Optional[DropBlock], labels: Optional[dict] = None) -> dict:
    pass_url = f"{_site()}/drops/{drop.slug}/pass/{r.checkin_token}"
    paid = r.status in svc.PAID
    return {
        "id": str(r.id),
        "reference": r.reference,
        "status": r.status,
        "seats": r.seats,
        # The console(s) this booking plays on, e.g. ["PS5 Pro 2"]. Shown on the pass so staff know the seat.
        "consoles": _console_names(r, labels),
        "consolesPicked": bool(r.units_pinned),
        "blockId": str(r.block_id),
        "block": _block_out(drop, block) if block else None,
        "blockPrice": float(r.block_price),
        "depositPaid": float(r.deposit_amount) if paid or r.status == "refunded" else 0,
        "deposit": float(r.deposit_amount),
        "balanceDue": float(r.balance_due),
        "hours": r.hours,
        "startTime": (svc.hhmm(svc.res_window(r, block)[0]) if block else r.start_time.strftime("%H:%M") if r.start_time else None),
        "endTime": (svc.hhmm(svc.res_window(r, block)[1]) if block else r.end_time.strftime("%H:%M") if r.end_time else None),
        "arriveFrom": _iso(svc.reservation_start(r, block) - timedelta(minutes=svc.GRACE_MINUTES)) if block else None,
        "arriveUntil": _iso(svc.reservation_start(r, block) + timedelta(minutes=svc.GRACE_MINUTES)) if block else None,
        "givenAwayAt": _iso(r.given_away_at),
        "expiresAt": _iso(r.expires_at),
        # Lets the holder reopen the payment if they closed it inside the hold.
        "orderId": r.razorpay_order_id if r.status == "pending_payment" else None,
        "checkedInAt": _iso(r.checked_in_at),
        "refundedAt": _iso(r.refunded_at),
        "passUrl": pass_url if paid else None,
        "qr": qr_data_url(pass_url) if paid else None,
    }


async def _out(db: AsyncSession, drop: Drop, cafe: Cafe, blocks: list[DropBlock]) -> dict:
    """_drop_out plus the rig (PS5, Xbox, PC...) the drop runs on."""
    data = _drop_out(drop, cafe, blocks)
    tier = await db.get(HardwareTier, drop.hardware_tier_id) if drop.hardware_tier_id else None
    data["tierId"] = str(tier.id) if tier else None
    # Game is out: normal-hours times are normal bookings. special = it still has launch-night
    # sessions outside the café's normal hours, which are reserved with the booking fee.
    data["casual"] = svc.casual(drop)
    data["hasSpecial"] = svc.has_special(cafe, blocks)
    data["playsOn"] = (tier.model or tier.name) if tier else None
    data["platform"] = tier.platform.value if tier is not None and tier.platform else None
    # The consoles of the drop (PS5 Pro 1, PS5 Pro 2, Xbox 1...) and the types players can pick from.
    consoles = await svc.console_list(db, drop)
    data["consoles"] = consoles
    setups: dict[str, dict] = {}
    for c in consoles:
        s = setups.setdefault(c["tierId"], {"tierId": c["tierId"], "name": c["setup"], "platform": c["platform"], "count": 0})
        s["count"] += 1
    data["setups"] = list(setups.values())
    return data


def _cafe_photo(cafe: Cafe) -> Optional[str]:
    """First https photo of the café, preferring the play area."""
    items = cafe.photos if isinstance(cafe.photos, list) else []
    urls = []
    for it in items:
        u = it.get("url") if isinstance(it, dict) else it
        cat = it.get("category") if isinstance(it, dict) else None
        if isinstance(u, str) and u.startswith("https://"):
            urls.append((0 if cat == "play_area" else 1, u))
    return sorted(urls, key=lambda x: x[0])[0][1] if urls else None


def _drop_out(drop: Drop, cafe: Cafe, blocks: list[DropBlock]) -> dict:
    return {
        "id": str(drop.id),
        "slug": drop.slug,
        "title": drop.title,
        "game": drop.game,
        "tagline": drop.tagline,
        "coverImageUrl": drop.cover_image_url,
        "pricePerHour": float(drop.price_per_hour),
        "deposit": float(drop.deposit_amount),
        "depositLong": float(drop.deposit_amount_long if drop.deposit_amount_long is not None else svc.money(drop.deposit_amount) * 2),
        "maxHours": max(svc.lengths(drop)) if drop.length_prices else drop.max_hours,
        "lengthPrices": drop.length_prices or [],
        "timePrices": drop.time_prices or [],
        "dayHours": drop.day_hours or {},
        "dayPrices": drop.day_prices or {},
        "dailyStart": drop.daily_start_time.strftime("%H:%M") if drop.daily_start_time else None,
        "dailyEnd": drop.daily_end_time.strftime("%H:%M") if drop.daily_end_time else None,
        "advanceHours": drop.advance_hours,
        "advanceFrom": drop.advance_from.isoformat() if drop.advance_from else None,
        "bookableUntil": _iso(_open_until(drop)),
        "startsOn": drop.starts_on.isoformat() if drop.starts_on else None,
        "endsOn": drop.ends_on.isoformat() if drop.ends_on else None,
        "rolling": drop.daily_start_time is not None,
        "seatsPerSlot": drop.daily_seats,
        "maxSeatsPerUser": drop.max_seats_per_user,
        "earlyAccessStartsAt": _iso(drop.early_access_starts_at),
        "publicStartsAt": _iso(drop.public_starts_at),
        "hasEarlyAccessCode": bool(drop.early_access_code),
        "state": svc.state(drop),
        "status": drop.status,
        "cafe": {
            "id": str(cafe.id), "name": cafe.name, "slug": cafe.slug,
            "address": ", ".join(p for p in (cafe.address_line1, cafe.address_line2, cafe.city) if p),
            "city": cafe.city, "mapsUrl": svc.maps_url(cafe),
            # Normal opening hours (None = not set). Inside them, once the game is out, it is a normal booking.
            "openingTime": cafe.opening_time.strftime("%H:%M") if cafe.opening_time else None,
            "closingTime": cafe.closing_time.strftime("%H:%M") if cafe.closing_time else None,
            # The café's public map pin, so the "pick a café" screen can put the nearest one first.
            "lat": float(cafe.latitude) if cafe.latitude is not None else None,
            "lng": float(cafe.longitude) if cafe.longitude is not None else None,
            # One of the café's own photos, so the "pick a café" list can tell cafés apart.
            "photo": _cafe_photo(cafe),
        },
        "blocks": [_block_out(drop, b) for b in blocks],
        "seatsLeft": sum(max(0, b.seats_total - b.seats_taken) for b in blocks if not svc.block_closed(drop, b)),
        "seatsTotal": sum(b.seats_total for b in blocks),
    }


async def _public_drop(db: AsyncSession, slug: str, user: Optional[User]) -> tuple[Drop, Cafe]:
    drop = await svc.get_drop_by_slug(db, slug)
    cafe = await db.get(Cafe, drop.cafe_id)
    if drop.status == "draft" and not (user and await svc.can_manage(db, user, drop.cafe_id)):
        raise NotFoundException(message="We couldn't find this drop.", error_code="DROP_NOT_FOUND")
    if cafe is None or not cafe.is_active:                      # the café was taken off KHEL-O: its old offer links go with it
        raise NotFoundException(message="We couldn't find this drop.", error_code="DROP_NOT_FOUND")
    return drop, cafe


# ---------------------------------------------------------------- public

@public_router.get("")
async def list_drops(db: AsyncSession = Depends(get_db), user: Optional[User] = Depends(get_optional_user)):
    """Live drops that still have an upcoming session, for the home Drops tab."""
    drops = (await db.execute(
        select(Drop).where(Drop.status == "live").order_by(Drop.early_access_starts_at)
    )).scalars().all()
    out = []
    for drop in drops:
        await svc.ensure_blocks(db, drop)
        if svc.state(drop) == "ended":
            continue
        blocks = [b for b in await svc.blocks_of(db, drop.id)
                  if svc.in_range(drop, b)]
        upcoming = [b for b in blocks if not svc.block_closed(drop, b)]
        if not upcoming:
            continue  # every session has started: nothing left to book
        cafe = await db.get(Cafe, drop.cafe_id)
        data = await _out(db, drop, cafe, blocks)
        data.pop("blocks", None)
        data["nextStartsAt"] = _iso(min(max(svc.open_at(drop, b), svc.now_utc()) if drop.max_hours else svc.block_starts_at(b) for b in upcoming))
        # A drop you already hold a seat in never counts as "new" on the home tab.
        data["iHold"] = bool(user is not None and (await db.execute(
            select(func.count()).select_from(DropReservation).where(
                DropReservation.drop_id == drop.id, DropReservation.user_id == user.id,
                DropReservation.status.in_(("pending_payment", "confirmed", "checked_in")),
            )
        )).scalar_one())
        out.append(data)
    return {"success": True, "data": out}


@public_router.get("/me/reservations")
async def my_reservations(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    """Everything this person has reserved across all drops, for the Bookings tab."""
    rows = (await db.execute(
        select(DropReservation, Drop, Cafe)
        .join(Drop, Drop.id == DropReservation.drop_id).join(Cafe, Cafe.id == Drop.cafe_id)
        .where(DropReservation.user_id == user.id, DropReservation.source == "online",
               DropReservation.status.in_(("confirmed", "checked_in", "refunded", "given_away")))
        .order_by(DropReservation.created_at.desc())
    )).all()
    out = []
    for r, drop, cafe in rows:
        block = await db.get(DropBlock, r.block_id)
        d = _reservation_out(drop, r, block, await _labels(db, drop))
        d.pop("qr", None)  # the QR lives on the pass page
        d.pop("block", None)
        d.update({"date": block.session_date.isoformat() if block else None, "dropSlug": drop.slug,
                  "dropTitle": drop.title, "game": drop.game, "cafeName": cafe.name,
                  "passPath": f"/drops/{drop.slug}/pass/{r.checkin_token}"})
        out.append(d)
    return {"success": True, "data": out}


@public_router.get("/{slug}")
async def get_drop(slug: str, db: AsyncSession = Depends(get_db), user: Optional[User] = Depends(get_optional_user)):
    drop, cafe = await _public_drop(db, slug, user)
    await svc.release_expired(db, drop.id)
    await svc.ensure_blocks(db, drop)
    blocks = [b for b in await svc.blocks_of(db, drop.id)
              if svc.in_range(drop, b)]
    data = await _out(db, drop, cafe, blocks)
    if drop.max_hours:
        for bd, blk in zip(data["blocks"], blocks):
            wins = await svc._holding_windows(db, blk)
            wins = wins + await svc.normal_booking_windows(db, drop, blk)   # ordinary bookings share these consoles
            bd["hourFree"] = svc.seats_free(wins, blk)
            bd["bookedSlots"] = svc.booked_windows(wins)
            # The same picture for each console type, so a PS5 booking never hides a free Xbox.
            per = svc.setup_windows(drop, blk, await svc.holding_rows(db, blk))
            normal = await svc.normal_booking_rows(db, drop, blk)
            for s_, e_, n_, t_ in normal:   # an ordinary booking on this setup (Xbox Series S...) is busy there too
                per.setdefault(t_, []).append((s_, e_, n_))
            keys = svc.block_keys(drop, blk)
            bd["bySetup"] = {}
            for t in svc.tier_counts(drop):
                total = sum(1 for k in keys if svc.key_tier(k) == t)
                w = per.get(t, [])
                bd["bySetup"][t] = {"seatsTotal": total, "hourFree": svc.seats_free(w, blk, total),
                                    "bookedSlots": svc.booked_windows(w)}
            # And for every single console, so a player can pick PS5 Pro 1 or 2 and see when it is free.
            cw = svc.console_windows(drop, blk, await svc.holding_rows(db, blk))
            svc.add_normal_to_consoles(drop, blk, cw, normal)
            bd["byConsole"] = {k: svc.booked_windows(w) for k, w in cw.items()}
    mine = []
    if user is not None:
        by_id = {b.id: b for b in blocks}
        rows = (await db.execute(
            select(DropReservation).where(
                DropReservation.drop_id == drop.id, DropReservation.user_id == user.id, DropReservation.source == "online",
                DropReservation.status.in_(("pending_payment", "confirmed", "checked_in", "refunded")),
            ).order_by(DropReservation.created_at)
        )).scalars().all()
        labels = await _labels(db, drop)
        mine = [_reservation_out(drop, r, by_id.get(r.block_id), labels) for r in rows]
        data["needsPhone"] = not bool(user.phone_number)
    data["myReservations"] = mine
    # Real number of people who hold a paid seat (shown once it is worth saying).
    data["reservedCount"] = (await db.execute(select(func.count(func.distinct(DropReservation.user_id))).where(
        DropReservation.drop_id == drop.id, DropReservation.source == "online",
        DropReservation.status.in_(svc.PAID)))).scalar_one()
    data["waitlistCount"] = (await db.execute(
        select(func.count()).select_from(DropWaitlist).where(DropWaitlist.drop_id == drop.id)
    )).scalar_one()
    return {"success": True, "data": data}


class ReserveRequest(_Camel):
    block_id: UUID
    start_time: Optional[time] = None  # flexible drops: the hour you start
    hours: Optional[float] = Field(None, ge=0.5, le=12)
    seats: int = Field(1, ge=1, le=10)
    code: Optional[str] = Field(None, max_length=40)
    phone: Optional[str] = Field(None, max_length=20)
    # Which console type (setup id), when the drop has more than one (PS5 and Xbox).
    setup: Optional[UUID] = None
    # The exact console(s) the player picked ("<setup id>:<number>"). They are kept for them and never move.
    units: Optional[list[str]] = Field(None, max_length=10)


@public_router.get("/{slug}/walk-in-qr")
async def walk_in_qr(slug: str, db: AsyncSession = Depends(get_db)):
    """A QR for the drop's own page, for the café counter. It only encodes the public link."""
    drop, _cafe = await _public_drop(db, slug, None)
    link = f"{_site()}/drops/{drop.slug}?utm_source=counter&utm_medium=qr"
    return {"success": True, "data": {"url": link, "qr": qr_data_url(link)}}


@public_router.post("/{slug}/reserve", status_code=status.HTTP_201_CREATED)
async def reserve(slug: str, payload: ReserveRequest, db: AsyncSession = Depends(get_db),
                  user: User = Depends(get_current_active_user)):
    drop, cafe = await _public_drop(db, slug, user)
    if not user.phone_number:
        if not payload.phone:
            raise svc.DropError("Add your mobile number so the café can reach you.", "NEED_PHONE")
        user.phone_number = svc.clean_phone(payload.phone)
        await db.flush()
    done = await svc.reserve(db, drop, payload.block_id, user, payload.seats, payload.code,
                             start=payload.start_time, hours=payload.hours,
                             setup=str(payload.setup) if payload.setup else None, units=payload.units or None)
    block = await db.get(DropBlock, done.reservation.block_id)
    return {"success": True, "data": {
        "reservation": _reservation_out(drop, done.reservation, block, await _labels(db, drop)),
        "order": {"orderId": done.order_id, "amount": float(done.reservation.deposit_amount),
                  "currency": "INR", "keyId": done.key_id},
    }}


class VerifyRequest(_Camel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


@public_router.post("/reservations/verify")
async def verify(payload: VerifyRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    res, outcome = await svc.verify(db, user, payload.razorpay_order_id, payload.razorpay_payment_id, payload.razorpay_signature)
    drop = await db.get(Drop, res.drop_id)
    block = await db.get(DropBlock, res.block_id)
    return {"success": True, "data": {"outcome": outcome, "reservation": _reservation_out(drop, res, block, await _labels(db, drop))}}


class WaitlistRequest(_Camel):
    phone: str = Field(..., min_length=10, max_length=20)


@public_router.post("/{slug}/waitlist", status_code=status.HTTP_201_CREATED)
async def join_waitlist(slug: str, payload: WaitlistRequest, db: AsyncSession = Depends(get_db),
                        user: Optional[User] = Depends(get_optional_user)):
    drop, _ = await _public_drop(db, slug, user)
    if drop.status != "live":
        raise svc.DropError("This drop isn't open.", "DROP_CLOSED")
    count, added = await svc.join_waitlist(db, drop, payload.phone, user)
    return {"success": True, "data": {"count": count, "added": added}}


@public_router.get("/{slug}/pass/{token}")
async def get_pass(slug: str, token: str, db: AsyncSession = Depends(get_db),
                   user: Optional[User] = Depends(get_optional_user)):
    """What the QR opens. The holder sees their pass; the café sees a Check in button."""
    drop = await svc.get_drop_by_slug(db, slug)
    res = (await db.execute(select(DropReservation).where(
        DropReservation.checkin_token == token, DropReservation.drop_id == drop.id))).scalars().first()
    if res is None:
        raise NotFoundException(message="This pass isn't valid.", error_code="PASS_NOT_FOUND")
    manager = bool(user and await svc.can_manage(db, user, drop.cafe_id))
    if not manager and not (user and user.id == res.user_id):
        # Anyone else only learns whether the pass is real.
        return {"success": True, "data": {"valid": res.status in svc.PAID, "status": res.status, "canCheckIn": False,
                                          "dropTitle": drop.title, "reference": res.reference}}
    block = await db.get(DropBlock, res.block_id)
    holder = await db.get(User, res.user_id)
    out = _reservation_out(drop, res, block, await _labels(db, drop))
    out.update({"valid": res.status in svc.PAID, "canCheckIn": manager and res.status == "confirmed",
                "dropTitle": drop.title, "holderName": holder.full_name if manager else None,
                "holderPhone": holder.phone_number if manager else None})
    return {"success": True, "data": out}


# ---------------------------------------------------------------- café

async def _managed(db: AsyncSession, user: User, drop_id: UUID) -> tuple[Drop, Cafe]:
    drop = await db.get(Drop, drop_id)
    if drop is None:
        raise NotFoundException(message="We couldn't find this drop.", error_code="DROP_NOT_FOUND")
    if not await svc.can_manage(db, user, drop.cafe_id):
        raise ForbiddenException(message="This drop belongs to another café.", error_code="FORBIDDEN")
    return drop, await db.get(Cafe, drop.cafe_id)


class BlockIn(_Camel):
    date: date
    start_time: time
    end_time: time
    seats: int = Field(..., ge=1, le=100)

    @model_validator(mode="after")
    def _same_day(self):
        if self.end_time <= self.start_time:
            raise ValueError("A time must end after it starts, before midnight")
        return self


class DropCreate(_Camel):
    cafe_id: UUID
    hardware_tier_id: Optional[UUID] = None
    title: str = Field(..., min_length=3, max_length=120)
    game: str = Field(..., min_length=1, max_length=80)
    slug: Optional[str] = Field(None, max_length=60)
    tagline: Optional[str] = Field(None, max_length=160)
    cover_image_url: Optional[str] = Field(None, max_length=1000)
    price_per_hour: float = Field(..., gt=0, le=10000)
    deposit_amount: float = Field(99, ge=1, le=10000)
    max_hours: Optional[int] = Field(None, ge=1, le=12)
    deposit_amount_long: Optional[float] = Field(None, ge=1, le=10000)
    length_prices: Optional[list[dict]] = Field(None, max_length=12)
    time_prices: Optional[list[dict]] = Field(None, max_length=6)
    max_seats_per_user: int = Field(2, ge=1, le=2)
    early_access_code: Optional[str] = Field(None, max_length=40)
    early_access_starts_at: datetime
    public_starts_at: datetime
    status: Literal["draft", "live"] = "draft"
    blocks: list[BlockIn] = Field(default_factory=list, max_length=40)
    # Rolling schedule (the easy way): the same hours every day for up to 14 days.
    daily_start_time: Optional[time] = None
    daily_end_time: Optional[time] = None
    daily_seats: Optional[int] = Field(None, ge=1, le=100)
    starts_on: Optional[date] = None
    days: int = Field(14, ge=1, le=14)

    @field_validator("cover_image_url")
    @classmethod
    def _https(cls, v):
        if v and not v.startswith("https://"):
            raise ValueError("The picture link must start with https://")
        return v or None

    @model_validator(mode="after")
    def _check(self):
        if self.early_access_starts_at > self.public_starts_at:
            raise ValueError("Early access must start before (or when) everyone can reserve")
        if self.daily_start_time is not None:
            if self.daily_end_time is None or not self.daily_seats or not self.starts_on:
                raise ValueError("Set the daily hours, the seats and the first day")
            # An end at or before the start runs past midnight; equal times mean all 24 hours.
            s_, e_ = svc.span(self.daily_start_time, self.daily_end_time)
            hrs = (e_ - s_) / 60
            if self.deposit_amount > self.price_per_hour * hrs:
                raise ValueError("The fee can't be more than the price of a day's hours")
        elif not self.blocks:
            raise ValueError("Add at least one time, or set the daily hours")
        for b in self.blocks:
            hours = ((b.end_time.hour * 60 + b.end_time.minute) - (b.start_time.hour * 60 + b.start_time.minute)) / 60
            if self.deposit_amount > self.price_per_hour * hours:
                raise ValueError("The deposit can't be more than the price of a time")
        return self


def _slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:50] or "drop"


@owner_router.get("")
async def list_my_drops(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    roles = await get_user_roles(user.id, db)
    stmt = select(Drop, Cafe).join(Cafe, Cafe.id == Drop.cafe_id).order_by(Drop.created_at.desc())
    if "admin" not in roles:
        stmt = stmt.where(Cafe.owner_id == user.id)
    rows = (await db.execute(stmt)).all()
    out = []
    for drop, cafe in rows:
        blocks = await svc.blocks_of(db, drop.id)
        item = await _out(db, drop, cafe, blocks)
        item["paidReservations"] = (await db.execute(select(func.count()).select_from(DropReservation).where(
            DropReservation.drop_id == drop.id, DropReservation.status.in_(svc.PAID),
            DropReservation.source != "block"))).scalar_one()
        # Same count as the drop page's "Seats sold" (online + sold at the café,
        # not the owner's own time blocks), so the two screens agree.
        item["seatsSold"] = int((await db.execute(select(func.coalesce(func.sum(DropReservation.seats), 0)).where(
            DropReservation.drop_id == drop.id, DropReservation.status.in_(svc.PAID),
            DropReservation.source != "block"))).scalar_one())
        out.append(item)
    cafes_stmt = select(Cafe.id, Cafe.name, Cafe.opening_time, Cafe.closing_time).order_by(Cafe.name)
    if "admin" not in roles:
        cafes_stmt = cafes_stmt.where(Cafe.owner_id == user.id)
    # opening/closing let the form offer "the whole day, whenever you're open" without the owner typing hours.
    cafes = [{"id": str(i), "name": n,
              "openingTime": o.strftime("%H:%M") if o else None,
              "closingTime": c_.strftime("%H:%M") if c_ else None}
             for i, n, o, c_ in (await db.execute(cafes_stmt)).all()]
    for c in cafes:
        c["tiers"] = [
            {"id": str(t.id), "name": t.model or t.name, "totalSeats": t.total_seats,
             "platform": t.platform.value if t.platform else None, "tierType": t.tier_type,
             # Whether this setup runs each game we have a rule for: yes / no / check.
             "runs": {r["key"]: game_fit(r, t.platform.value if t.platform else None, t.specs, t.name, t.model, t.tier_type)
                      for r in GAME_RULES}}
            for t in (await db.execute(select(HardwareTier).where(
                HardwareTier.cafe_id == UUID(c["id"]), HardwareTier.is_active.is_(True)).order_by(HardwareTier.name))).scalars().all()
        ]
    rules = [{k: r[k] for k in ("key", "label", "words", "runsOn", "notOn")} for r in GAME_RULES]
    return {"success": True, "data": {"drops": out, "cafes": cafes, "suggestedPrice": list(svc.SUGGESTED_PRICE), "gameRules": rules}}


@owner_router.post("", status_code=status.HTTP_201_CREATED)
async def create_drop(payload: DropCreate, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    cafe = await db.get(Cafe, payload.cafe_id)
    if cafe is None or not await svc.can_manage(db, user, cafe.id):
        raise ForbiddenException(message="You can only make drops for your own café.", error_code="FORBIDDEN")
    slug = _slugify(payload.slug or f"{payload.title}-{cafe.name.split()[0]}")
    if not svc.SLUG_RE.match(slug):
        raise svc.DropError("The link name can only use small letters, numbers and dashes.", "BAD_SLUG")
    base, n = slug, 2
    while (await db.execute(select(Drop.id).where(Drop.slug == slug))).first():
        slug, n = f"{base}-{n}", n + 1
    if payload.hardware_tier_id is not None:
        tier = await db.get(HardwareTier, payload.hardware_tier_id)
        if tier is None or tier.cafe_id != cafe.id or not tier.is_active:
            raise svc.DropError("Pick one of your own rigs.", "BAD_RIG")
        rule = game_rule_for(payload.game)
        if game_fit(rule, tier.platform.value if tier.platform else None, tier.specs, tier.name, tier.model, tier.tier_type) == "no":
            raise svc.DropError(f"{tier.model or tier.name} can't run {rule['label']}. It runs on {rule['runsOn']}.", "GAME_NOT_ON_RIG")
        if payload.daily_seats and payload.daily_seats > tier.total_seats:
            raise svc.DropError(f"You only have {tier.total_seats} of that rig.", "TOO_MANY_SEATS")
    elif payload.daily_start_time is not None:
        raise svc.DropError("Pick which of your rigs this drop runs on.", "NEED_RIG")
    if payload.status == "live" and payload.hardware_tier_id is not None and payload.daily_start_time is not None and payload.starts_on:
        await svc.check_rig_free(db, cafe, tier, payload.starts_on, payload.starts_on + timedelta(days=payload.days - 1),
                                 payload.daily_start_time, payload.daily_end_time, payload.daily_seats or 1)
    try:
        lp, tp = svc.clean_price_options(payload.length_prices, payload.time_prices)
    except (KeyError, TypeError, ValueError):
        raise svc.DropError("Some prices are not filled in right. Check the packages and time prices.", "BAD_PRICES")
    drop = Drop(
        slug=slug, cafe_id=cafe.id, title=payload.title.strip(), game=payload.game.strip(),
        tagline=(payload.tagline or "").strip() or None, cover_image_url=payload.cover_image_url,
        price_per_hour=payload.price_per_hour, deposit_amount=payload.deposit_amount,
        length_prices=lp, time_prices=tp,
        max_hours=(max(x['hours'] for x in lp) if lp else payload.max_hours), deposit_amount_long=payload.deposit_amount_long,
        daily_start_time=payload.daily_start_time, daily_end_time=payload.daily_end_time, daily_seats=payload.daily_seats,
        hardware_tier_id=payload.hardware_tier_id,
        starts_on=payload.starts_on, ends_on=(payload.starts_on + timedelta(days=payload.days - 1)) if payload.starts_on else None,
        max_seats_per_user=payload.max_seats_per_user,
        early_access_code=(payload.early_access_code or "").strip().upper() or None,
        early_access_starts_at=payload.early_access_starts_at, public_starts_at=payload.public_starts_at,
        status=payload.status,
    )
    db.add(drop)
    await db.flush()
    for b in payload.blocks:
        db.add(DropBlock(drop_id=drop.id, session_date=b.date, start_time=b.start_time, end_time=b.end_time, seats_total=b.seats))
    await db.commit()
    await svc.ensure_blocks(db, drop)
    return {"success": True, "data": await _out(db, drop, cafe, await svc.blocks_of(db, drop.id))}


class DropUpdate(_Camel):
    title: Optional[str] = Field(None, min_length=3, max_length=120)
    tagline: Optional[str] = Field(None, max_length=160)
    cover_image_url: Optional[str] = Field(None, max_length=1000)
    price_per_hour: Optional[float] = Field(None, gt=0, le=10000)
    deposit_amount: Optional[float] = Field(None, ge=1, le=10000)
    deposit_amount_long: Optional[float] = Field(None, ge=1, le=10000)
    length_prices: Optional[list[dict]] = Field(None, max_length=12)
    time_prices: Optional[list[dict]] = Field(None, max_length=6)
    early_access_code: Optional[str] = Field(None, max_length=40)
    early_access_starts_at: Optional[datetime] = None
    public_starts_at: Optional[datetime] = None
    status: Optional[Literal["draft", "live"]] = None
    ends_on: Optional[date] = None
    daily_seats: Optional[int] = Field(None, ge=1, le=100)
    # Online booking only this many hours ahead (0 / null = no limit), from advance_from.
    advance_hours: Optional[int] = Field(None, ge=0, le=24 * 30)
    advance_from: Optional[date] = None
    add_blocks: list[BlockIn] = Field(default_factory=list, max_length=40)


@owner_router.patch("/{drop_id}")
async def update_drop(drop_id: UUID, payload: DropUpdate, db: AsyncSession = Depends(get_db),
                      user: User = Depends(get_current_active_user)):
    drop, cafe = await _managed(db, user, drop_id)
    if drop.status == "cancelled":
        raise svc.DropError("This drop was cancelled and can't be changed.", "DROP_CANCELLED")
    paid = (await db.execute(select(func.count()).select_from(DropReservation).where(
        DropReservation.drop_id == drop.id, DropReservation.status.in_(svc.HOLDING)))).scalar_one()
    fields = payload.model_dump(exclude_unset=True, exclude={"add_blocks"})
    # Prices can change any time, live or not: every reservation keeps the amounts it was made at,
    # so only new reservations see the new price.
    if "cover_image_url" in fields and fields["cover_image_url"] and not fields["cover_image_url"].startswith("https://"):
        raise svc.DropError("The picture link must start with https://", "BAD_IMAGE")
    if "early_access_code" in fields:
        fields["early_access_code"] = (fields["early_access_code"] or "").strip().upper() or None
    if "ends_on" in fields and fields["ends_on"] is not None:
        if drop.starts_on is None:
            raise svc.DropError("This drop has no daily schedule to extend.", "NOT_ROLLING")
        if fields["ends_on"] > drop.starts_on + timedelta(days=svc.MAX_DAYS - 1):
            raise svc.DropError("A drop runs for 2 weeks at most. After that it is normal booking.", "TOO_LONG")
    if fields.get("daily_seats") is not None:
        if drop.daily_start_time is None:
            raise svc.DropError("This drop has no daily seats to change.", "NOT_ROLLING")
        fields["consoles"] = None  # a plain count again: the first N consoles of the main setup
        today = svc.now_utc().astimezone(svc.IST).date()
        for blk in (await db.execute(select(DropBlock).where(
                DropBlock.drop_id == drop.id, DropBlock.session_date >= today).with_for_update())).scalars().all():
            if fields["daily_seats"] < blk.seats_taken:
                raise svc.DropError(f"{blk.seats_taken} seats are already reserved on {blk.session_date.day} {blk.session_date:%b}, so it can't go below that.", "SEATS_BELOW_TAKEN")
            blk.seats_total = fields["daily_seats"]
    wants_live = (fields.get("status") or drop.status) == "live"
    seats_up = fields.get("daily_seats") is not None and fields["daily_seats"] > (drop.daily_seats or 0)
    went_live = fields.get("status") == "live" and drop.status != "live"
    if drop.hardware_tier_id and drop.daily_start_time and wants_live and (seats_up or went_live or fields.get("ends_on")):
        tier = await db.get(HardwareTier, drop.hardware_tier_id)
        today = svc.now_utc().astimezone(svc.IST).date()
        await svc.check_rig_free(db, cafe, tier, max(today, drop.starts_on), fields.get("ends_on") or drop.ends_on,
                                 drop.daily_start_time, drop.daily_end_time, fields.get("daily_seats") or drop.daily_seats or 1,
                                 ignore_drop_id=drop.id)
    if "length_prices" in fields or "time_prices" in fields:
        try:
            lp, tp = svc.clean_price_options(fields.get("length_prices", drop.length_prices), fields.get("time_prices", drop.time_prices))
        except (KeyError, TypeError, ValueError):
            raise svc.DropError("Some prices are not filled in right. Check the packages and time prices.", "BAD_PRICES")
        fields["length_prices"], fields["time_prices"] = lp, tp
        if lp:
            fields["max_hours"] = max(x["hours"] for x in lp)
    if "advance_hours" in fields:
        fields["advance_hours"] = fields["advance_hours"] or None
    for k, v in fields.items():
        setattr(drop, k, v)
    if svc._aware(drop.early_access_starts_at) > svc._aware(drop.public_starts_at):
        raise svc.DropError("Early access must start before everyone can reserve.", "BAD_TIMES")
    for b in payload.add_blocks:
        db.add(DropBlock(drop_id=drop.id, session_date=b.date, start_time=b.start_time, end_time=b.end_time, seats_total=b.seats))
    await db.commit()
    return {"success": True, "data": await _out(db, drop, cafe, await svc.blocks_of(db, drop.id))}


class Interval(_Camel):
    start: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    end: str = Field(..., pattern=r"^\d{2}:\d{2}$")


class Band(_Camel):
    start: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    end: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    per_hour: float = Field(..., gt=0, le=10000)
    min_hours: Optional[int] = Field(None, ge=1, le=12)


class ScheduleIn(_Camel):
    dates: list[date] = Field(..., min_length=1, max_length=31)
    # Opening stretches for these dates ([] = closed). Leave out to keep them as they are.
    hours: Optional[list[Interval]] = Field(None, max_length=4)
    use_default_hours: bool = False
    # Price windows for these dates. Leave out to keep them as they are.
    prices: Optional[list[Band]] = Field(None, max_length=6)
    use_default_prices: bool = False


@owner_router.put("/{drop_id}/schedule")
async def set_schedule(drop_id: UUID, payload: ScheduleIn, db: AsyncSession = Depends(get_db),
                       user: User = Depends(get_current_active_user)):
    """Opening hours and prices for single dates (or copied to several). Bookings never move."""
    drop, cafe = await _managed(db, user, drop_id)
    if drop.status == "cancelled":
        raise svc.DropError("This drop was cancelled and can't be changed.", "DROP_CANCELLED")
    fs = payload.model_fields_set
    await svc.apply_schedule(
        db, drop, sorted(set(payload.dates)), user,
        hours=[i.model_dump() for i in payload.hours] if "hours" in fs and payload.hours is not None else None,
        default_hours=payload.use_default_hours,
        prices=[{"start": b.start, "end": b.end, "perHour": b.per_hour, **({"minHours": b.min_hours} if b.min_hours else {})}
                for b in payload.prices] if "prices" in fs and payload.prices is not None else None,
        default_prices=payload.use_default_prices,
    )
    await svc.ensure_blocks(db, drop)
    return {"success": True, "data": await _detail(db, drop, cafe)}


class ConsolesIn(_Camel):
    # "<setup id>:<number>", e.g. two PS5 Pros and an Xbox.
    keys: list[str] = Field(..., min_length=1, max_length=40)


@owner_router.put("/{drop_id}/consoles")
async def set_consoles(drop_id: UUID, payload: ConsolesIn, db: AsyncSession = Depends(get_db),
                       user: User = Depends(get_current_active_user)):
    """Which consoles the drop uses, any mix of PS5, Xbox and the rest. Bookings are never dropped."""
    drop, cafe = await _managed(db, user, drop_id)
    if drop.status == "cancelled":
        raise svc.DropError("This drop was cancelled and can't be changed.", "DROP_CANCELLED")
    await svc.set_consoles(db, drop, payload.keys, user)
    return {"success": True, "data": await _detail(db, drop, cafe)}


class ConsoleSetupIn(_Camel):
    # ps5pro / ps5 / seriesx / seriess
    model: str = Field(..., max_length=20)
    count: int = Field(..., ge=1, le=20)
    # The normal price an hour for these consoles outside the drop.
    price_per_hour: float = Field(..., gt=0, le=100000)


@owner_router.post("/{drop_id}/console-setups")
async def add_console_setup(drop_id: UUID, payload: ConsoleSetupIn, db: AsyncSession = Depends(get_db),
                            user: User = Depends(get_current_active_user)):
    """Add consoles the café has (an Xbox Series X...) to the café and to this drop in one step."""
    drop, cafe = await _managed(db, user, drop_id)
    if drop.status == "cancelled":
        raise svc.DropError("This drop was cancelled and can't be changed.", "DROP_CANCELLED")
    await svc.add_console_setup(db, drop, payload.model, payload.count, payload.price_per_hour, user)
    return {"success": True, "data": await _detail(db, drop, cafe)}


class BlockSeats(_Camel):
    seats: int = Field(..., ge=0, le=100)


@owner_router.post("/{drop_id}/cancel")
async def cancel_drop(drop_id: UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    """Stop the drop and give every paid person their deposit back in full."""
    drop, cafe = await _managed(db, user, drop_id)
    if drop.status == "cancelled":
        raise svc.DropError("This drop is already cancelled.", "ALREADY_CANCELLED")
    drop.status = "cancelled"
    await db.commit()
    rows = (await db.execute(select(DropReservation).where(
        DropReservation.drop_id == drop.id, DropReservation.status.in_(svc.PAID)))).scalars().all()
    results = {"refunded": 0, "failed": 0}
    for r in rows:
        if r.source == "offline":
            continue  # the café took that cash itself; nothing to give back through the app
        out = await svc.refund(db, r, "The café cancelled the drop")
        results["refunded" if out == "refunded" else "failed"] += 1
    return {"success": True, "data": {"drop": await _out(db, drop, cafe, await svc.blocks_of(db, drop.id)), **results}}


@owner_router.patch("/{drop_id}/blocks/{block_id}")
async def set_block_seats(drop_id: UUID, block_id: UUID, payload: BlockSeats, db: AsyncSession = Depends(get_db),
                          user: User = Depends(get_current_active_user)):
    drop, _ = await _managed(db, user, drop_id)
    block = (await db.execute(select(DropBlock).where(DropBlock.id == block_id, DropBlock.drop_id == drop.id).with_for_update())).scalars().first()
    if block is None:
        raise NotFoundException(message="We couldn't find that time.", error_code="BLOCK_NOT_FOUND")
    if payload.seats < block.seats_taken:
        raise svc.DropError(f"{block.seats_taken} seats are already reserved, so it can't go below that.", "SEATS_BELOW_TAKEN")
    block.seats_total = payload.seats
    await db.commit()
    return {"success": True, "data": _block_out(drop, block)}


def _when(r: DropReservation, blocks: list[DropBlock]) -> dict:
    """The reservation's own date and clock times (12 AM of a night session is the next date)."""
    blk = next((b for b in blocks if b.id == r.block_id), None)
    if blk is None:
        return {}
    s_, e_ = svc.res_window(r, blk)
    return {"playDate": (blk.session_date + timedelta(days=s_ // svc.DAY_MIN)).isoformat(),
            "startTime": svc.hhmm(s_ % svc.DAY_MIN), "endTime": svc.hhmm(e_ % svc.DAY_MIN)}


async def _detail(db: AsyncSession, drop: Drop, cafe: Cafe) -> dict:
    from app.models.hardware_tier import TierType
    await svc.release_expired(db, drop.id)
    blocks = await svc.blocks_of(db, drop.id)
    if drop.max_hours:
        for blk in blocks:
            await svc.settle_units(db, drop, blk)  # older bookings get a console
    rows = (await db.execute(
        select(DropReservation, User.full_name, User.phone_number, User.email)
        .join(User, User.id == DropReservation.user_id)
        .where(DropReservation.drop_id == drop.id)
        .order_by(DropReservation.created_at)
    )).all()
    by_block: dict[UUID, list] = {b.id: [] for b in blocks}
    labels = await _labels(db, drop)
    for r, name, phone, email in rows:
        if r.status in ("expired", "cancelled"):
            continue
        by_block.setdefault(r.block_id, []).append({
            "id": str(r.id), "reference": r.reference,
            "name": r.guest_name if r.source != "online" else name,
            "phone": r.guest_phone if r.source != "online" else phone, "seats": r.seats,
            "consoles": _console_names(r, labels), "consolesPicked": bool(r.units_pinned),
            "email": None if r.source != "online" else email,
            "passUrl": f"{_site()}/drops/{drop.slug}/pass/{r.checkin_token}" if r.status in svc.PAID else None,
            **_when(r, blocks),
            "source": r.source, "note": r.note, "price": float(r.block_price),
            "status": r.status, "deposit": float(r.deposit_amount), "balanceDue": float(r.balance_due),
            "checkedInAt": _iso(r.checked_in_at), "paidAt": _iso(r.paid_at), "earlyAccess": r.used_early_access,
            "checkinToken": r.checkin_token if r.status in svc.PAID else None,
        })
    data = await _out(db, drop, cafe, blocks)
    data["earlyAccessCode"] = drop.early_access_code
    for b, blk in zip(data["blocks"], blocks):
        b["reservations"] = by_block.get(UUID(b["id"]), [])
        if drop.max_hours:
            # Same booked/free picture the players' slider shows, for the café's own slider.
            wins = await svc._holding_windows(db, blk)
            b["hourFree"] = svc.seats_free(wins, blk)
            b["bookedSlots"] = await svc.owner_windows(db, blk)
    data["waitlistCount"] = (await db.execute(
        select(func.count()).select_from(DropWaitlist).where(DropWaitlist.drop_id == drop.id))).scalar_one()
    data["funnel"] = await svc.funnel(db, drop)
    # Every gaming setup of the café, for choosing the drop's consoles.
    tiers = (await db.execute(select(HardwareTier).where(
        HardwareTier.cafe_id == drop.cafe_id, HardwareTier.is_active.is_(True),
        HardwareTier.tier_type == TierType.GAMING.value).order_by(HardwareTier.created_at))).scalars().all()
    data["cafeSetups"] = [{"tierId": str(t.id), "name": svc.short_name(t),
                           "platform": t.platform.value if t.platform else None, "count": t.total_seats or 0,
                           # Whether it can run the drop's game (no PC for GTA 6).
                           "runsGame": svc.runs_game(drop, t)}
                          for t in tiers if (t.total_seats or 0) > 0]
    # Consoles that can be added from the drop page: the ones that run the game.
    from app.core.game_platforms import rule_for
    rule = rule_for(drop.game)
    data["addableConsoles"] = [{"model": k, "name": v[2]} for k, v in svc.DROP_CONSOLE_MODELS.items()
                               if rule is None or k in rule["consoles"]]
    paid = [r for r, *_ in rows if r.status in svc.PAID and r.source != "block"]
    offline = [r for r in paid if r.source == "offline"]
    data["totals"] = {
        "paidReservations": len(paid), "seatsSold": sum(r.seats for r in paid),
        "depositsCollected": float(sum(svc.money(r.deposit_amount) for r in paid)),
        "balanceToCollect": float(sum(svc.money(r.balance_due) for r in paid)),
        "checkedIn": sum(1 for r in paid if r.status == "checked_in"),
        "offlineBookings": len(offline), "offlineSeats": sum(r.seats for r in offline),
        "offlineCollected": float(sum(svc.money(r.block_price) for r in offline)),
    }
    return data


@owner_router.get("/reservations")
async def owner_reservations(since: Optional[date] = None, db: AsyncSession = Depends(get_db),
                             user: User = Depends(get_current_active_user)):
    """Every launch-drop reservation at the owner's cafes from `since` (default today), for the Bookings screen."""
    from app.api.deps import get_user_roles
    roles = await get_user_roles(user.id, db)
    day = since or svc.now_utc().astimezone(svc.IST).date()
    stmt = (
        select(DropReservation, Drop, DropBlock, User)
        .join(Drop, Drop.id == DropReservation.drop_id)
        .join(DropBlock, DropBlock.id == DropReservation.block_id)
        .join(User, User.id == DropReservation.user_id)
        .join(Cafe, Cafe.id == Drop.cafe_id)
        .where(DropBlock.session_date >= day, DropReservation.source != "block",
               DropReservation.status.in_(("pending_payment", "confirmed", "checked_in", "refunded", "given_away")))
        .order_by(DropBlock.session_date, DropReservation.start_time)
        .limit(500)
    )
    if "admin" not in roles:
        stmt = stmt.where(Cafe.owner_id == user.id)
    now = svc.now_utc()
    out = []
    for r, drop, blk, holder in (await db.execute(stmt)).all():
        if r.status == "pending_payment" and not (r.expires_at is not None and svc._aware(r.expires_at) > now):
            continue
        start, end = svc.res_window(r, blk)
        out.append({
            "id": str(r.id), "reference": r.reference, "status": r.status, "seats": r.seats,
            "name": r.guest_name if r.source == "offline" else holder.full_name,
            "phone": r.guest_phone if r.source == "offline" else holder.phone_number,
            "email": None if r.source == "offline" else holder.email,
            "source": r.source, "price": float(r.block_price), "note": r.note,
            "date": blk.session_date.isoformat(),
            "startTime": svc.hhmm(start % svc.DAY_MIN), "endTime": svc.hhmm(end % svc.DAY_MIN),
            "hours": r.hours, "balanceDue": float(r.balance_due), "depositPaid": float(r.deposit_amount),
            "dropId": str(drop.id), "dropTitle": drop.title, "dropSlug": drop.slug,
            "checkinToken": r.checkin_token if r.status == "confirmed" else None,
        })
    return {"success": True, "data": out}


@owner_router.get("/{drop_id}")
async def drop_detail(drop_id: UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    drop, cafe = await _managed(db, user, drop_id)
    return {"success": True, "data": await _detail(db, drop, cafe)}


@owner_router.get("/{drop_id}/export.csv")
async def export_csv(drop_id: UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    drop, cafe = await _managed(db, user, drop_id)
    data = await _detail(db, drop, cafe)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Date", "Start", "End", "Reference", "Name", "Phone", "Seats", "Status", "Deposit paid", "Pay at café", "Checked in"])
    for b in data["blocks"]:
        for r in b["reservations"]:
            w.writerow([b["date"], b["startTime"], b["endTime"], r["reference"], r["name"], r["phone"] or "",
                        r["seats"], r["status"], r["deposit"], r["balanceDue"], _ist_clock(r["checkedInAt"])])
    return StreamingResponse(
        iter([buf.getvalue()]), media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{drop.slug}-reservations.csv"'},
    )


def _ist_clock(iso: Optional[str]) -> str:
    """'2026-11-19T13:05:00+00:00' -> '2026-11-19 18:35' (café time), for the CSV."""
    if not iso:
        return ""
    return datetime.fromisoformat(iso).astimezone(timezone(timedelta(hours=5, minutes=30))).strftime("%Y-%m-%d %H:%M")


class CheckInRequest(_Camel):
    token: str = Field(..., min_length=8, max_length=200)


class OfflineBookingIn(_Camel):
    block_id: UUID
    name: Optional[str] = Field(None, max_length=120)
    phone: Optional[str] = Field(None, max_length=20)
    seats: int = Field(1, ge=1, le=20)
    start_time: Optional[time] = None
    hours: Optional[float] = Field(None, ge=1, le=24)
    # What the customer paid at the café. Left empty = the drop's normal price.
    amount: Optional[float] = Field(None, ge=0, le=1000000)
    note: Optional[str] = Field(None, max_length=200)
    # walkin = sold at the café; block = kept off sale (not a sale, no money).
    kind: Literal["walkin", "block"] = "walkin"
    # The console(s) the café picked ("<setup id>:<number>"). Empty = any free one.
    units: Optional[list[str]] = Field(None, max_length=40)


@owner_router.post("/{drop_id}/offline-bookings", status_code=status.HTTP_201_CREATED)
async def add_offline_booking(drop_id: UUID, payload: OfflineBookingIn, db: AsyncSession = Depends(get_db),
                              user: User = Depends(get_current_active_user)):
    """The café sold seats itself and took the cash: hold them so the app stops offering them."""
    drop, _ = await _managed(db, user, drop_id)
    from decimal import Decimal
    res = await svc.book_offline(
        db, drop, payload.block_id, user, payload.seats, payload.name, payload.phone, payload.note,
        start=payload.start_time, hours=payload.hours,
        amount=Decimal(str(payload.amount)) if payload.amount is not None else None, kind=payload.kind,
        units=payload.units or None,
    )
    block = await db.get(DropBlock, res.block_id)
    return {"success": True, "data": _reservation_out(drop, res, block, await _labels(db, drop))}


@owner_router.post("/reservations/{reservation_id}/remove-offline")
async def remove_offline_booking(reservation_id: UUID, db: AsyncSession = Depends(get_db),
                                 user: User = Depends(get_current_active_user)):
    res = await db.get(DropReservation, reservation_id)
    if res is None:
        raise NotFoundException(message="We couldn't find this booking.", error_code="RESERVATION_NOT_FOUND")
    res = await svc.cancel_offline(db, res, user)
    return {"success": True, "data": {"id": str(res.id), "status": res.status}}


@owner_router.post("/check-in")
async def check_in(payload: CheckInRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    token = payload.token.strip().rstrip("/").split("/")[-1]  # a pasted pass link works too
    res, outcome = await svc.check_in(db, token, user)
    drop = await db.get(Drop, res.drop_id)
    block = await db.get(DropBlock, res.block_id)
    holder = await db.get(User, res.user_id)
    out = _reservation_out(drop, res, block, await _labels(db, drop))
    out.update({"outcome": outcome, "holderName": res.guest_name if res.source == "offline" else holder.full_name})
    return {"success": True, "data": out}


@owner_router.post("/reservations/{reservation_id}/give-away")
async def give_away(reservation_id: UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    res = await db.get(DropReservation, reservation_id)
    if res is None:
        raise NotFoundException(message="We couldn't find this reservation.", error_code="RESERVATION_NOT_FOUND")
    res = await svc.give_away(db, res, user)
    drop = await db.get(Drop, res.drop_id)
    block = await db.get(DropBlock, res.block_id)
    return {"success": True, "data": _reservation_out(drop, res, block, await _labels(db, drop))}


# ---------------------------------------------------------------- admin

admin_router = APIRouter(prefix="/admin/drops", tags=["Admin Drops"])


@admin_router.get("")
async def admin_drops(db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)):
    """Every drop with how it is doing: paid seats, money taken, waitlist."""
    drops = (await db.execute(
        select(Drop, Cafe.name).join(Cafe, Cafe.id == Drop.cafe_id).order_by(Drop.created_at.desc())
    )).all()
    paid = {r[0]: r for r in (await db.execute(
        select(DropReservation.drop_id, func.count(), func.coalesce(func.sum(DropReservation.seats), 0),
               func.coalesce(func.sum(DropReservation.deposit_amount), 0))
        .where(DropReservation.paid_at.is_not(None), DropReservation.refunded_at.is_(None), DropReservation.source != "block")
        .group_by(DropReservation.drop_id)
    )).all()}
    refunded = dict((await db.execute(
        select(DropReservation.drop_id, func.count()).where(DropReservation.refunded_at.is_not(None))
        .group_by(DropReservation.drop_id)
    )).all())
    waiting = dict((await db.execute(select(DropWaitlist.drop_id, func.count()).group_by(DropWaitlist.drop_id))).all())
    out = []
    for d, cafe_name in drops:
        p = paid.get(d.id)
        out.append({
            "id": str(d.id), "slug": d.slug, "title": d.title, "game": d.game, "cafe": cafe_name, "status": d.status,
            "startsOn": d.starts_on.isoformat() if d.starts_on else None,
            "endsOn": d.ends_on.isoformat() if d.ends_on else None,
            "reservations": p[1] if p else 0, "seats": int(p[2]) if p else 0,
            "feesTaken": float(p[3]) if p else 0.0,
            "refunded": refunded.get(d.id, 0), "waitlist": waiting.get(d.id, 0),
        })
    return {"success": True, "data": out}
