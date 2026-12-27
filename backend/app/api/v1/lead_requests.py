"""Slot requests and the sales desk for "Booking soon" (lead) cafés.

Player: asks a lead café to check a slot, follows the answer, says afterwards whether they went.
Admin: a call desk, one row per café with every waiting request batched, so one phone call answers them all;
the café's sales profile (owner, status, next follow-up, rigs confirmed by phone) and a WhatsApp pitch button
that quotes real demand only.
No money moves through KHEL-O here: a yes gives the player a hold code and they pay the café directly.
"""
import csv
import io
import random
import re
import string
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal, Optional
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_active_user, get_user_roles, require_admin, require_gamer
from app.api.v1.owner_intros import normalise_phone
from app.core.exceptions import ForbiddenException, NotFoundException, ValidationException
from app.core.logging import logger
from app.core.time import IST
from app.database import get_db
from app.models.cafe import Cafe
from app.models.cafe_waitlist import CafeWaitlistEntry
from app.models.hardware_tier import HardwareTier
from app.models.lead_request import LeadCallLog, LeadSlotRequest
from app.models.notification import Notification, NotificationType
from app.models.user import User
from app.services import lead_reply, person_facts
from app.services.admin_alerts import alert_admins
from app.services.push_service import PushService

router = APIRouter(prefix="/lead-requests", tags=["Lead café requests"])
admin_router = APIRouter(prefix="/admin/lead-desk", tags=["Admin lead desk"])

MAX_DAYS_AHEAD = 14
ASK_LAPSES_AFTER = timedelta(hours=48)       # nobody answered: tell the player to try another time
HOLD_GRACE = timedelta(minutes=15)           # the café keeps the seat this long after the start time
MAX_OPEN_PER_PLAYER = 5
LEAD_STATUSES = ("new", "contacted", "interested", "onboarding", "joined", "declined", "dead")
CALL_KINDS = ("call_connected", "no_answer", "whatsapp_sent", "wrong_number", "note", "slot_checked")
PLATFORMS = ("pc", "ps5", "xbox", "vr", "any")
PLACEHOLDER_PHONE = "0000000000"


class _Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class RequestIn(_Camel):
    cafe_id: UUID
    hardware_tier_id: Optional[UUID] = None
    platform_pref: Literal["pc", "ps5", "xbox", "vr", "any"] = "any"
    game: Optional[str] = Field(None, max_length=40)
    session_date: date
    start_time: time
    duration_hours: float = Field(2.0, ge=0.5, le=12.0)
    seats_count: int = Field(1, ge=1, le=10)
    phone: Optional[str] = Field(None, max_length=20)


class DecideIn(_Camel):
    outcome: Literal["available", "unavailable", "alternative", "no_answer", "not_joined"]
    note: Optional[str] = Field(None, max_length=300)
    suggestion: Optional[str] = Field(None, max_length=300)


class AttendedIn(_Camel):
    attended: bool


class ProfileIn(_Camel):
    lead_status: Optional[Literal["new", "contacted", "interested", "onboarding", "joined", "declined", "dead"]] = None
    lead_owner_name: Optional[str] = Field(None, max_length=120)
    lead_owner_phone: Optional[str] = Field(None, max_length=20)
    lead_instagram: Optional[str] = Field(None, max_length=80)
    lead_ig_followers: Optional[int] = Field(None, ge=0, le=100_000_000)
    lead_website: Optional[str] = Field(None, max_length=255)
    lead_notes: Optional[str] = Field(None, max_length=4000)
    lead_next_follow_up: Optional[date] = None
    lead_games: Optional[dict] = None
    phone_number: Optional[str] = Field(None, max_length=20)
    google_maps_url: Optional[str] = Field(None, max_length=500)
    rigs_confirmed: Optional[bool] = None       # true = stamp "confirmed by phone" now, false = clear it


class CallLogIn(_Camel):
    kind: Literal["call_connected", "no_answer", "whatsapp_sent", "wrong_number", "note", "slot_checked"]
    note: Optional[str] = Field(None, max_length=1000)
    next_follow_up: Optional[date] = None


# ------------------------------------------------------------------ helpers
def _ref() -> str:
    return "LS-" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))


def _hold_code() -> str:
    # No 0/O/1/I so it survives being read aloud across a counter.
    return "KH-" + "".join(random.choices("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", k=4))


def _hhmm(t: time) -> str:
    return f"{t.hour:02d}:{t.minute:02d}"


def _start_dt(req: LeadSlotRequest) -> datetime:
    return datetime.combine(req.session_date, req.start_time).replace(tzinfo=IST)


def _aware(d: Optional[datetime]) -> Optional[datetime]:
    """SQLite (tests) hands back naive datetimes; Postgres hands back aware ones."""
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


def _digits(raw: Optional[str]) -> str:
    return re.sub(r"\D", "", raw or "")


def _real_phone(raw: Optional[str]) -> Optional[str]:
    d = _digits(raw)
    if not d or set(d) == {"0"}:
        return None
    return d[-10:] if len(d) >= 10 else None


def whatsapp_number(cafe: Cafe) -> Optional[str]:
    """The café's WhatsApp-able number with country code: the owner's own mobile if we have it, else the café line."""
    ten = _real_phone(cafe.lead_owner_phone) or _real_phone(cafe.phone_number)
    return f"91{ten}" if ten else None


async def _expire_stale(db: AsyncSession) -> None:
    """Done on read, so no cron: unanswered for 48 h, or the session time has passed."""
    now = datetime.now(timezone.utc)
    res = await db.execute(
        update(LeadSlotRequest)
        .where(LeadSlotRequest.status == "requested", LeadSlotRequest.created_at < now - ASK_LAPSES_AFTER)
        .values(status="expired"))
    today = datetime.now(IST).date()
    res2 = await db.execute(
        update(LeadSlotRequest)
        .where(LeadSlotRequest.status == "requested", LeadSlotRequest.session_date < today)
        .values(status="expired"))
    if res.rowcount or res2.rowcount:
        await db.commit()


async def _out(db: AsyncSession, req: LeadSlotRequest, *, admin: bool = False) -> dict:
    cafe = await db.get(Cafe, req.cafe_id)
    tier = await db.get(HardwareTier, req.tier_id) if req.tier_id else None
    out = {
        "id": str(req.id), "reference": req.reference, "status": req.status,
        "cafe": {"id": str(cafe.id), "name": cafe.name, "slug": cafe.slug, "city": cafe.city,
                 "mapsUrl": cafe.google_maps_url} if cafe else None,
        "tier": {"id": str(tier.id), "name": tier.name, "pricePerHour": float(tier.price_per_hour)} if tier else None,
        "platformPref": req.platform_pref, "game": req.game,
        "date": req.session_date.isoformat(), "startTime": _hhmm(req.start_time), "hours": req.hours, "seats": req.seats,
        "note": req.admin_note, "suggestion": req.suggestion,
        "holdCode": req.hold_code if req.status == "available" else None,
        "holdUntil": req.hold_until.isoformat() if req.hold_until and req.status == "available" else None,
        "attended": req.attended,
        "createdAt": req.created_at.isoformat(),
        "alternatives": lead_reply.options(cafe, req.platform_pref, req.start_time, await lead_reply.bookable(db, {cafe.city}))
        if cafe and req.status == "not_joined" else [],
    }
    if admin:
        user = await db.get(User, req.user_id)
        out["player"] = {"id": str(req.user_id), "name": user.full_name if user else "", "phone": req.phone, "email": user.email if user else ""}
    return out


async def _tell_player(db: AsyncSession, req: LeadSlotRequest, title: str, message: str) -> None:
    """In-app notification + push. The answer is already saved, so none of this may fail it."""
    link = f"/lead-requests/{req.id}"
    try:
        db.add(Notification(user_id=req.user_id, title=title, message=message,
                            notification_type=NotificationType.SYSTEM, link=link))
        await db.commit()
        await PushService().send_to_users(db, [req.user_id], {"title": title, "body": message, "url": link, "type": "system"})
    except Exception as e:  # noqa: BLE001
        logger.error("lead_request_tell_player_failed", error=str(e), request=str(req.id))


# ------------------------------------------------------------------ player
@router.post("", status_code=status.HTTP_201_CREATED)
async def create_request(payload: RequestIn, user: User = Depends(require_gamer), db: AsyncSession = Depends(get_db)):
    cafe = await db.get(Cafe, payload.cafe_id)
    if not cafe or not cafe.is_active or not cafe.is_lead_listing:
        raise ValidationException(message="This café is on KHEL-O now. You can book it directly.", error_code="NOT_A_LEAD_CAFE")
    tier = None
    if payload.hardware_tier_id:
        tier = await db.get(HardwareTier, payload.hardware_tier_id)
        if not tier or tier.cafe_id != cafe.id or not tier.is_active:
            raise ValidationException(message="That setup isn't listed for this café.", error_code="TIER_NOT_AVAILABLE")
    now = datetime.now(IST)
    if datetime.combine(payload.session_date, payload.start_time).replace(tzinfo=IST) <= now:
        raise ValidationException(message="That start time has already passed. Pick a later time.", error_code="INVALID_START_TIME")
    if payload.session_date > now.date() + timedelta(days=MAX_DAYS_AHEAD):
        raise ValidationException(message=f"We take requests for the next {MAX_DAYS_AHEAD} days. Pick a nearer day.", error_code="TOO_FAR_AHEAD")
    try:
        phone = normalise_phone(payload.phone or user.phone_number or "")
    except ValueError:
        raise ValidationException(message="Add your mobile number so we can reach you.", error_code="PHONE_REQUIRED")

    await _expire_stale(db)
    same = (await db.execute(select(LeadSlotRequest).where(
        LeadSlotRequest.user_id == user.id, LeadSlotRequest.cafe_id == cafe.id,
        LeadSlotRequest.session_date == payload.session_date, LeadSlotRequest.start_time == payload.start_time,
        LeadSlotRequest.status.in_(("requested", "available"))))).scalars().first()
    if same is not None:     # a second tap never makes a second request
        return {"success": True, "data": {"request": await _out(db, same)}}
    open_n = (await db.execute(select(func.count()).select_from(LeadSlotRequest).where(
        LeadSlotRequest.user_id == user.id, LeadSlotRequest.status == "requested"))).scalar_one()
    if open_n >= MAX_OPEN_PER_PLAYER:
        raise ValidationException(message="You already have 5 requests waiting. We'll answer those first.", error_code="TOO_MANY_OPEN")

    req = LeadSlotRequest(reference=_ref(), user_id=user.id, cafe_id=cafe.id, tier_id=tier.id if tier else None,
                          platform_pref=payload.platform_pref, game=(payload.game or "").strip() or None,
                          session_date=payload.session_date, start_time=payload.start_time,
                          hours=payload.duration_hours, seats=payload.seats_count, phone=phone)
    db.add(req)
    await db.commit()
    await db.refresh(req)
    try:
        when = f"{req.session_date:%a %d %b}, {_hhmm(req.start_time)} for {req.hours:g} hr"
        what = tier.name if tier else (req.platform_pref.upper() if req.platform_pref != "any" else "any setup")
        await alert_admins(db, "Slot request for a Booking soon café",
                           f"{user.full_name} wants {cafe.name} ({what}), {when}.", "/admin/lead-desk")
    except Exception as e:  # noqa: BLE001
        logger.error("lead_request_tell_admins_failed", error=str(e), request=str(req.id))
    return {"success": True, "data": {"request": await _out(db, req)}}


@router.get("/mine")
async def my_requests(user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    await _expire_stale(db)
    rows = (await db.execute(select(LeadSlotRequest).where(LeadSlotRequest.user_id == user.id)
                             .order_by(LeadSlotRequest.created_at.desc()).limit(20))).scalars().all()
    return {"success": True, "data": [await _out(db, r) for r in rows]}


@router.get("/{request_id}")
async def get_request(request_id: UUID, user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    await _expire_stale(db)
    req = await db.get(LeadSlotRequest, request_id)
    if req is None:
        raise NotFoundException(message="We couldn't find that request.", error_code="REQUEST_NOT_FOUND")
    if req.user_id != user.id and "admin" not in await get_user_roles(user.id, db):
        raise ForbiddenException("This isn't your request")
    return {"success": True, "data": {"request": await _out(db, req)}}


@router.post("/{request_id}/cancel")
async def cancel_request(request_id: UUID, user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    req = await db.get(LeadSlotRequest, request_id)
    if req is None or req.user_id != user.id:
        raise NotFoundException(message="We couldn't find that request.", error_code="REQUEST_NOT_FOUND")
    if req.status not in ("requested", "available"):
        raise ValidationException(message="This request is already closed.", error_code="ALREADY_CLOSED")
    req.status = "cancelled"
    await db.commit()
    return {"success": True, "data": {"request": await _out(db, req)}}


@router.post("/{request_id}/attended")
async def mark_attended(request_id: UUID, payload: AttendedIn, user: User = Depends(get_current_active_user),
                        db: AsyncSession = Depends(get_db)):
    """After the session: did you go? A yes is the proof we quote to the owner."""
    req = await db.get(LeadSlotRequest, request_id)
    if req is None or req.user_id != user.id:
        raise NotFoundException(message="We couldn't find that request.", error_code="REQUEST_NOT_FOUND")
    if req.status != "available":
        raise ValidationException(message="Only a confirmed seat can be marked.", error_code="NOT_CONFIRMED")
    if _start_dt(req) > datetime.now(IST):
        raise ValidationException(message="You can answer this once your session time has started.", error_code="TOO_EARLY")
    req.attended = payload.attended
    await db.commit()
    return {"success": True, "data": {"request": await _out(db, req)}}


# ------------------------------------------------------------------ admin: the call desk
def _pitch(cafe: Cafe, votes: int, requests30: int, players30: int, attended30: int) -> str:
    bits = []
    if players30:
        bits.append(f"{players30} {'gamer has' if players30 == 1 else 'gamers have'} asked us to check slots at {cafe.name} in the last 30 days")
    if votes:
        bits.append(f"{votes} {'person has' if votes == 1 else 'people have'} voted to get you listed")
    if attended30:
        bits.append(f"{attended30} confirmed {'player' if attended30 == 1 else 'players'} told us they came")
    demand = ("Right now " + ", and ".join(bits) + ".") if bits else f"Gamers in {cafe.city} are looking for gaming cafés on KHEL-O and {cafe.name} is already on our list."
    return (f"Hi, this is Uzair from KHEL-O (khel-o.com), an online booking platform for gaming cafés. {demand} "
            f"Listing is free and takes about 10 minutes, and you only pay a small fee when a booking comes through us. "
            f"Can I share how it works?")


async def _cafe_rows(db: AsyncSession, cafes: list[Cafe]) -> list[dict]:
    ids = [c.id for c in cafes]
    since = datetime.now(timezone.utc) - timedelta(days=30)
    votes = dict((await db.execute(select(CafeWaitlistEntry.cafe_id, func.count(CafeWaitlistEntry.id))
                                   .where(CafeWaitlistEntry.cafe_id.in_(ids)).group_by(CafeWaitlistEntry.cafe_id))).all()) if ids else {}
    reqs = (await db.execute(select(LeadSlotRequest).where(LeadSlotRequest.cafe_id.in_(ids)))).scalars().all() if ids else []
    by_cafe: dict = {}
    for r in reqs:
        by_cafe.setdefault(r.cafe_id, []).append(r)
    users = {u.id: u for u in (await db.execute(select(User).where(User.id.in_({r.user_id for r in reqs})))).scalars().all()} if reqs else {}
    # The ready reply to each waiting player, and when it was last opened in WhatsApp.
    asked = [r for r in reqs if r.status == "requested"]
    from app.services.acquisition_service import opening_soon
    soon = await opening_soon(db, list({r.cafe_id for r in asked}))
    live = await lead_reply.bookable(db, {c.city for c in cafes if c.id in {r.cafe_id for r in asked}})
    told: dict = {}
    if asked:
        for lg in (await db.execute(select(LeadCallLog).where(LeadCallLog.kind == "player_told", LeadCallLog.cafe_id.in_({r.cafe_id for r in asked}))
                                    .order_by(LeadCallLog.created_at))).scalars().all():
            told[(lg.meta or {}).get("requestId")] = _aware(lg.created_at).isoformat()

    facts = await person_facts.player_facts(db, [r.user_id for r in asked])
    intros = await person_facts.intros_by_cafe(db, ids)

    def reply_url(c: Cafe, r: LeadSlotRequest) -> Optional[str]:
        name = ((users[r.user_id].full_name if r.user_id in users else "") or "").split()
        text = lead_reply.message(name[0][:1].upper() + name[0][1:] if name else "", c, r.platform_pref, r.session_date, r.start_time,
                                  lead_reply.options(c, r.platform_pref, r.start_time, live), c.id in soon)
        return lead_reply.whatsapp_url(r.phone, text)

    out = []
    for c in cafes:
        rs = by_cafe.get(c.id, [])
        waiting = [r for r in rs if r.status == "requested"]
        recent = [r for r in rs if r.created_at and _aware(r.created_at) >= since]
        players30 = len({r.user_id for r in recent})
        attended30 = sum(1 for r in recent if r.attended)
        v = int(votes.get(c.id, 0))
        wa = whatsapp_number(c)
        pitch = _pitch(c, v, len(recent), players30, attended30)
        out.append({
            "id": str(c.id), "name": c.name, "slug": c.slug, "city": c.city, "state": c.state, "area": c.address_line2,
            "address": c.address_line1, "mapsUrl": c.google_maps_url, "phone": _real_phone(c.phone_number) and c.phone_number,
            "ownerName": c.lead_owner_name, "ownerPhone": c.lead_owner_phone, "intros": intros.get(c.id, []),
            "instagram": c.lead_instagram, "followers": c.lead_ig_followers, "website": c.lead_website,
            "leadStatus": c.lead_status, "notes": c.lead_notes, "sources": c.lead_sources or [],
            "games": c.lead_games or {}, "rigsConfirmedAt": c.lead_rigs_confirmed_at.isoformat() if c.lead_rigs_confirmed_at else None,
            "lastContactedAt": c.lead_last_contacted_at.isoformat() if c.lead_last_contacted_at else None,
            "nextFollowUp": c.lead_next_follow_up.isoformat() if c.lead_next_follow_up else None,
            "votes": v, "goal": c.waitlist_goal, "requests30": len(recent), "players30": players30,
            "attended30": attended30, "waitingCount": len(waiting),
            "waiting": [{"id": str(r.id), "reference": r.reference, "date": r.session_date.isoformat(),
                         "startTime": _hhmm(r.start_time), "hours": r.hours, "seats": r.seats,
                         "platformPref": r.platform_pref, "game": r.game, "tierId": str(r.tier_id) if r.tier_id else None,
                         "player": users[r.user_id].full_name if r.user_id in users else "", "phone": r.phone,
                         "playerId": str(r.user_id), "email": users[r.user_id].email if r.user_id in users else None, "facts": facts.get(r.user_id),
                         "replyUrl": reply_url(c, r), "toldAt": told.get(str(r.id)),
                         "createdAt": r.created_at.isoformat()} for r in sorted(waiting, key=lambda x: (x.session_date, x.start_time))],
            "whatsappUrl": f"https://wa.me/{wa}?text={quote(pitch)}" if wa else None,
            "callUrl": f"tel:+91{_real_phone(c.lead_owner_phone) or _real_phone(c.phone_number)}" if wa else None,
            "pitch": pitch, "hasPhone": wa is not None,
        })
    return out


@admin_router.get("")
async def desk(city: Optional[str] = Query(None, max_length=60), lead_status: Optional[str] = Query(None, alias="leadStatus"),
               q: Optional[str] = Query(None, max_length=80), db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    await _expire_stale(db)
    stmt = select(Cafe).where(Cafe.is_lead_listing == True, Cafe.is_active == True)  # noqa: E712
    if city:
        stmt = stmt.where(func.lower(Cafe.city) == city.strip().lower())
    if lead_status:
        stmt = stmt.where(Cafe.lead_status == lead_status)
    if q and q.strip():
        like = f"%{q.strip().lower()}%"
        stmt = stmt.where(or_(func.lower(Cafe.name).like(like), func.lower(Cafe.address_line2).like(like),
                              func.lower(Cafe.lead_instagram).like(like)))
    cafes = (await db.execute(stmt)).scalars().all()
    rows = await _cafe_rows(db, list(cafes))
    # Cafés with players waiting come first, then the loudest demand, then the biggest Instagram.
    rows.sort(key=lambda r: (-r["waitingCount"], -(r["votes"] + r["requests30"]), -(r["followers"] or 0), r["name"]))
    all_cafes = (await db.execute(select(Cafe.lead_status, Cafe.city).where(Cafe.is_lead_listing == True, Cafe.is_active == True))).all()  # noqa: E712
    funnel = {s: 0 for s in LEAD_STATUSES}
    cities: dict = {}
    for st, ct in all_cafes:
        funnel[st] = funnel.get(st, 0) + 1
        cities[ct] = cities.get(ct, 0) + 1
    return {"success": True, "data": {"items": rows, "funnel": funnel, "cities": dict(sorted(cities.items())),
                                      "waiting": sum(r["waitingCount"] for r in rows)}}


@admin_router.get("/waiting-count")
async def waiting_count(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    await _expire_stale(db)
    n = (await db.execute(select(func.count()).select_from(LeadSlotRequest)
                          .where(LeadSlotRequest.status == "requested"))).scalar_one()
    return {"success": True, "data": {"count": int(n)}}


@admin_router.get("/export.csv")
async def export_csv(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    cafes = (await db.execute(select(Cafe).where(Cafe.is_lead_listing == True, Cafe.is_active == True))).scalars().all()  # noqa: E712
    rows = await _cafe_rows(db, list(cafes))
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["City", "Café", "Area", "Status", "Phone", "Owner", "Owner phone", "Instagram", "Followers", "Votes",
                "Requests 30d", "Players 30d", "Went 30d", "Rigs confirmed", "Maps", "Next follow-up", "Notes"])
    for r in sorted(rows, key=lambda x: (x["city"], x["name"])):
        w.writerow([r["city"], r["name"], r["area"] or "", r["leadStatus"], r["phone"] or "", r["ownerName"] or "",
                    r["ownerPhone"] or "", r["instagram"] or "", r["followers"] or "", r["votes"], r["requests30"],
                    r["players30"], r["attended30"], r["rigsConfirmedAt"] or "", r["mapsUrl"] or "",
                    r["nextFollowUp"] or "", (r["notes"] or "").replace("\n", " ")])
    return Response(content=buf.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="lead-desk.csv"'})


@admin_router.get("/requests/{request_id}")
async def admin_request(request_id: UUID, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    req = await db.get(LeadSlotRequest, request_id)
    if req is None:
        raise NotFoundException(message="We couldn't find that request.", error_code="REQUEST_NOT_FOUND")
    return {"success": True, "data": {"request": await _out(db, req, admin=True)}}


@admin_router.get("/requests")
async def admin_requests(state: str = Query("waiting", pattern="^(waiting|answered|all)$"),
                         db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    await _expire_stale(db)
    rows = (await db.execute(select(LeadSlotRequest).order_by(LeadSlotRequest.created_at.desc()).limit(300))).scalars().all()
    keep = {"waiting": ("requested",), "answered": ("available", "unavailable", "alternative", "not_joined")}
    if state != "all":
        rows = [r for r in rows if r.status in keep[state]]
    return {"success": True, "data": {"items": [await _out(db, r, admin=True) for r in rows]}}


async def _log(db: AsyncSession, cafe: Cafe, admin: User, kind: str, note: Optional[str]) -> None:
    db.add(LeadCallLog(cafe_id=cafe.id, admin_id=admin.id, kind=kind, note=(note or "").strip() or None))
    if kind in ("call_connected", "no_answer", "whatsapp_sent", "wrong_number", "slot_checked"):
        cafe.lead_last_contacted_at = datetime.now(timezone.utc)


@admin_router.post("/requests/{request_id}/decide")
async def decide(request_id: UUID, payload: DecideIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    req = await db.get(LeadSlotRequest, request_id)
    if req is None:
        raise NotFoundException(message="We couldn't find that request.", error_code="REQUEST_NOT_FOUND")
    cafe = await db.get(Cafe, req.cafe_id)
    note = (payload.note or "").strip() or None
    if payload.outcome == "no_answer":
        # Nothing to tell the player yet: the café didn't pick up. It stays waiting and the attempt is logged.
        await _log(db, cafe, admin, "no_answer", note or f"Couldn't reach them about {req.reference}")
        await db.commit()
        return {"success": True, "data": {"request": await _out(db, req, admin=True)}}
    if req.status not in ("requested", "expired"):
        raise ValidationException(message="This request has already been answered.", error_code="ALREADY_DECIDED")
    req.decided_by, req.decided_at, req.admin_note = admin.id, datetime.now(timezone.utc), note
    when = f"{req.session_date:%a %d %b}, {_hhmm(req.start_time)}"
    if payload.outcome == "available":
        req.status, req.hold_code = "available", _hold_code()
        req.hold_until = _start_dt(req) + HOLD_GRACE
        title, msg = "Seat held for you 🎮", f"{cafe.name} said yes for {when}. Show code {req.hold_code} at the counter and pay the café directly."
    elif payload.outcome == "alternative":
        sug = (payload.suggestion or "").strip()
        if len(sug) < 2:
            raise ValidationException(message="Say which other time works.", error_code="SUGGESTION_REQUIRED")
        req.status, req.suggestion = "alternative", sug
        title, msg = "Another time works", f"{cafe.name} can't do {when}, but: {sug}"
    elif payload.outcome == "not_joined":
        req.status = "not_joined"
        title, msg = f"You can't book {cafe.name} yet", "Booking isn't open there yet. Tap to see cafés you can book now."
    else:
        req.status = "unavailable"
        title, msg = "That slot isn't free", f"{cafe.name} can't take {when}. {note or 'Pick another time and ask again.'}"
    # Telling a player the café isn't on board is not a contact with the café.
    await _log(db, cafe, admin, "note" if payload.outcome == "not_joined" else "slot_checked",
               f"{req.reference}: {payload.outcome}" + (f" ({note})" if note else ""))
    await db.commit()
    await _tell_player(db, req, title, msg)
    return {"success": True, "data": {"request": await _out(db, req, admin=True)}}


@admin_router.post("/requests/{request_id}/told")
async def player_told(request_id: UUID, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    """The reply was opened in WhatsApp. We can't see whether it was sent, so the request stays open until they say so."""
    req = await db.get(LeadSlotRequest, request_id)
    if req is None:
        raise NotFoundException(message="We couldn't find that request.", error_code="REQUEST_NOT_FOUND")
    db.add(LeadCallLog(cafe_id=req.cafe_id, admin_id=admin.id, kind="player_told", note=f"Opened WhatsApp to the player ({req.reference})",
                       meta={"requestId": str(req.id)}))
    await db.commit()
    return {"success": True, "data": {"ok": True}}


@admin_router.post("/requests/{request_id}/attended")
async def admin_mark_attended(request_id: UUID, payload: AttendedIn, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    req = await db.get(LeadSlotRequest, request_id)
    if req is None:
        raise NotFoundException(message="We couldn't find that request.", error_code="REQUEST_NOT_FOUND")
    req.attended = payload.attended
    await db.commit()
    return {"success": True, "data": {"request": await _out(db, req, admin=True)}}


@admin_router.patch("/cafes/{cafe_id}")
async def update_profile(cafe_id: UUID, payload: ProfileIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    cafe = await db.get(Cafe, cafe_id)
    if cafe is None or not cafe.is_lead_listing:
        raise NotFoundException(message="That Booking soon café wasn't found.", error_code="CAFE_NOT_FOUND")
    sent = payload.model_fields_set
    for f in ("lead_status", "lead_owner_name", "lead_instagram", "lead_ig_followers", "lead_website", "lead_notes",
              "lead_next_follow_up", "google_maps_url"):
        if f in sent:
            v = getattr(payload, f)
            setattr(cafe, f, (v.strip() or None) if isinstance(v, str) else v)
    if "lead_instagram" in sent and cafe.lead_instagram:
        cafe.lead_instagram = cafe.lead_instagram.lstrip("@").strip() or None
    for f in ("lead_owner_phone", "phone_number"):
        if f in sent:
            raw = getattr(payload, f)
            if raw and raw.strip():
                try:
                    setattr(cafe, f, normalise_phone(raw))
                except ValueError:
                    raise ValidationException(message="Enter a valid phone number.", error_code="PHONE_INVALID")
            elif f == "lead_owner_phone":
                cafe.lead_owner_phone = None
    if "lead_games" in sent and isinstance(payload.lead_games, dict):
        cafe.lead_games = {k: v for k, v in payload.lead_games.items() if k in ("gta6", "gta5", "valorant") and v in ("yes", "no", "unknown")}
    if payload.rigs_confirmed is True:
        cafe.lead_rigs_confirmed_at = datetime.now(timezone.utc)
    elif payload.rigs_confirmed is False:
        cafe.lead_rigs_confirmed_at = None
    await db.commit()
    rows = await _cafe_rows(db, [cafe])
    return {"success": True, "data": {"cafe": rows[0]}}


@admin_router.get("/cafes/{cafe_id}/log")
async def get_log(cafe_id: UUID, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    rows = (await db.execute(select(LeadCallLog).where(LeadCallLog.cafe_id == cafe_id)
                             .order_by(LeadCallLog.created_at.desc()).limit(50))).scalars().all()
    return {"success": True, "data": [{"id": str(r.id), "kind": r.kind, "note": r.note, "createdAt": r.created_at.isoformat()} for r in rows]}


@admin_router.post("/cafes/{cafe_id}/log", status_code=status.HTTP_201_CREATED)
async def add_log(cafe_id: UUID, payload: CallLogIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    cafe = await db.get(Cafe, cafe_id)
    if cafe is None or not cafe.is_lead_listing:
        raise NotFoundException(message="That Booking soon café wasn't found.", error_code="CAFE_NOT_FOUND")
    await _log(db, cafe, admin, payload.kind, payload.note)
    if payload.next_follow_up:
        cafe.lead_next_follow_up = payload.next_follow_up
    # First real contact moves a brand-new lead along; later statuses are the admin's call.
    if payload.kind in ("call_connected", "whatsapp_sent") and cafe.lead_status == "new":
        cafe.lead_status = "contacted"
    await db.commit()
    return {"success": True, "data": {"ok": True}}


# ------------------------------------------------------------------ setups (what the café has, typed in after the call)
SETUP_KINDS = ("pc", "ps5", "ps4", "xbox", "vr", "other")
_CONSOLE_LABEL = {"ps5": "PS5", "ps4": "PS4", "xbox": "Xbox", "vr": "VR", "other": "Other"}


class SetupIn(_Camel):
    id: Optional[UUID] = None
    name: str = Field(..., min_length=1, max_length=100)
    kind: Literal["pc", "ps5", "ps4", "xbox", "vr", "other"] = "pc"
    price_per_hour: float = Field(..., gt=0, le=100000)
    seats: int = Field(1, ge=1, le=200)
    cpu: Optional[str] = Field(None, max_length=80)
    gpu: Optional[str] = Field(None, max_length=80)
    ram: Optional[str] = Field(None, max_length=40)
    monitor: Optional[str] = Field(None, max_length=80)
    refresh_rate_hz: Optional[int] = Field(None, ge=30, le=540)


class SetupsIn(_Camel):
    setups: list[SetupIn] = Field(default_factory=list, max_length=15)
    opening_time: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")
    closing_time: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")


def _setup_out(t: HardwareTier) -> dict:
    s = t.specs or {}
    plat = t.platform.value if t.platform else "other"
    console = (s.get("console") or "").upper()
    if plat == "pc":
        kind = "pc"
    elif plat == "playstation":
        kind = "ps4" if console == "PS4" else "ps5"
    elif plat == "xbox":
        kind = "xbox"
    else:
        kind = "vr" if (s.get("console") or s.get("other") or "").upper() == "VR" else "other"
    return {"id": str(t.id), "name": t.name, "kind": kind, "pricePerHour": float(t.price_per_hour), "seats": t.total_seats,
            "cpu": s.get("cpu") or "", "gpu": s.get("gpu") or "", "ram": s.get("ram") or "", "monitor": s.get("monitor") or "",
            "refreshRateHz": t.refresh_rate_hz}


async def _setups_payload(db: AsyncSession, cafe: Cafe) -> dict:
    rows = (await db.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe.id, HardwareTier.is_active == True,  # noqa: E712
                                                       HardwareTier.tier_type == "gaming").order_by(HardwareTier.created_at))).scalars().all()
    return {"setups": [_setup_out(t) for t in rows],
            "openingTime": cafe.opening_time.strftime("%H:%M") if cafe.opening_time else None,
            "closingTime": cafe.closing_time.strftime("%H:%M") if cafe.closing_time else None}


def _apply_setup(t: HardwareTier, s: SetupIn) -> None:
    from app.models.hardware_tier import PlatformType
    t.name = s.name.strip()
    t.price_per_hour = s.price_per_hour
    t.total_seats = s.seats
    t.app_bookable_seats = s.seats
    t.active_seats_count = s.seats
    t.tier_type = "gaming"
    t.is_active = True
    specs: dict = {}
    if s.kind == "pc":
        t.platform = PlatformType.PC
        for k in ("cpu", "gpu", "ram", "monitor"):
            v = (getattr(s, k) or "").strip()
            if v:
                specs[k] = v
        t.model = None
        t.refresh_rate_hz = s.refresh_rate_hz
    else:
        t.platform = {"ps5": PlatformType.PLAYSTATION, "ps4": PlatformType.PLAYSTATION, "xbox": PlatformType.XBOX}.get(s.kind, PlatformType.OTHER)
        specs["console"] = _CONSOLE_LABEL[s.kind]
        t.model = _CONSOLE_LABEL[s.kind]
        t.refresh_rate_hz = None
    t.specs = specs


@admin_router.get("/cafes/{cafe_id}/setups")
async def get_setups(cafe_id: UUID, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    cafe = await db.get(Cafe, cafe_id)
    if cafe is None or not cafe.is_lead_listing:
        raise NotFoundException(message="That Booking soon café wasn't found.", error_code="CAFE_NOT_FOUND")
    return {"success": True, "data": await _setups_payload(db, cafe)}


@admin_router.put("/cafes/{cafe_id}/setups")
async def put_setups(cafe_id: UUID, payload: SetupsIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    """Save the café's setups exactly as listed: rows with an id are updated, rows without are created,
    and any current setup left out is switched off. Only for Booking soon cafés (a live café sets its own)."""
    cafe = await db.get(Cafe, cafe_id)
    if cafe is None or not cafe.is_lead_listing:
        raise NotFoundException(message="That Booking soon café wasn't found.", error_code="CAFE_NOT_FOUND")
    if (payload.opening_time is None) != (payload.closing_time is None):
        raise ValidationException(message="Give both the opening and the closing time.", error_code="HOURS_INCOMPLETE")
    existing = {t.id: t for t in (await db.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe.id,
                                                                              HardwareTier.tier_type == "gaming"))).scalars().all()}
    keep: set = set()
    for s in payload.setups:
        if s.id is not None:
            t = existing.get(s.id)
            if t is None:
                raise ValidationException(message="One of those setups isn't part of this café.", error_code="TIER_NOT_IN_CAFE")
        else:
            t = HardwareTier(cafe_id=cafe.id, price_per_hour=s.price_per_hour, name=s.name)
            db.add(t)
        _apply_setup(t, s)
        await db.flush()
        keep.add(t.id)
    for tid, t in existing.items():
        if tid not in keep and t.is_active:
            t.is_active = False
    if payload.opening_time and payload.closing_time:
        oh, om = (int(x) for x in payload.opening_time.split(":"))
        ch, cm = (int(x) for x in payload.closing_time.split(":"))
        cafe.opening_time, cafe.closing_time = time(oh, om), time(ch, cm)
    await db.commit()
    return {"success": True, "data": await _setups_payload(db, cafe)}
