"""GTA 6 slot requests (launch period).

While the founder's switch is on, a player booking a GTA 6-capable console asks for a slot instead of paying
straight away. The founder checks it with the café on WhatsApp, then taps Allow in admin: that creates a held
(pending-payment, 15 minutes) booking for the player, who pays it like any booking. Off = normal booking.
"""
import random
import re
import string
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.admin_alerts import alert_admins
from app.services import person_facts
from app.api.deps import get_current_active_user, get_optional_user, get_user_roles, require_admin, require_gamer
from app.api.v1.analytics import _BOT_UA, _device
from app.models.analytics_event import AnalyticsEvent
from app.models.counter import CounterSession
from app.services.cafe_notifier import CafeNotifier
from app.api.v1.owner_intros import normalise_phone
from app.config import settings as app_settings
from app.core.exceptions import ForbiddenException, NotFoundException, ValidationException
from app.core.game_platforms import INSTANT_CAFE_SLUGS, tier_runs_gta6
from app.core.logging import logger
from app.core.time import IST
from app.database import get_db
from app.models.booking import Booking, BookingStatus
from app.models.cafe import Cafe, VerificationStatus
from app.models.gta6_request import Gta6SlotRequest
from app.models.gta6_offer import Gta6SlotOffer
from app.models.hardware_tier import HardwareTier
from app.models.notification import Notification, NotificationType
from app.models.platform_setting import PlatformSetting
from app.models.user import User, UserRole
from app.models.user_role import UserRoleMapping
from app.repositories.booking_repository import BookingRepository
from app.repositories.cafe_repository import CafeRepository
from app.repositories.hardware_tier_repository import HardwareTierRepository
from app.repositories.platform_settings_repository import PlatformSettingsRepository
from app.schemas.booking import BookingCreateRequest
from app.services.booking_service import BookingService
from app.services.notification_service import NotificationService
from app.services.push_service import PushService

router = APIRouter(prefix="/gta6-requests", tags=["GTA 6 requests"])
admin_router = APIRouter(prefix="/admin/gta6-requests", tags=["Admin GTA 6 requests"])

URGENT_MINUTES = 90   # an ask starting this soon reaches the founders as "call now", with the number
ASK_EXPIRES_AFTER = timedelta(minutes=60)   # an unanswered request lapses
MAX_DAYS_AHEAD = 7                          # requests are taken for the next week
HOLD_MINUTES = 15                           # the held (pending-payment) booking, set by BookingService


def effective(s: PlatformSetting, today: Optional[date] = None) -> bool:
    """The launch switch is on and its end date (if any) has not passed."""
    today = today or datetime.now(IST).date()
    return bool(s.gta6_requests_on) and (s.gta6_requests_until is None or today <= s.gta6_requests_until)


def _ref() -> str:
    return "GR-" + "".join(random.choices(string.ascii_uppercase + string.digits, k=5))


def _hhmm(t: time) -> str:
    return f"{t.hour:02d}:{t.minute:02d}"


class RequestIn(BaseModel):
    cafe_id: UUID
    hardware_tier_id: UUID
    session_date: date
    start_time: time
    duration_hours: float = Field(..., ge=0.25, le=12.0)
    seats_count: int = Field(1, ge=1, le=6)
    players_count: Optional[int] = Field(None, ge=1, le=60)   # more people than seats: sharing a console, or a table
    phone: Optional[str] = Field(None, max_length=20)
    # "gta6": priced from the café's GTA 6 listing. "other": any other game on the same console.
    game: Literal["gta6", "other"] = "gta6"
    console_label: Optional[str] = Field(None, max_length=60)
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class NoteIn(BaseModel):
    note: Optional[str] = Field(None, max_length=300)
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class SuggestIn(BaseModel):
    suggestion: str = Field(..., min_length=2, max_length=300)
    note: Optional[str] = Field(None, max_length=300)
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class SettingsIn(BaseModel):
    on: Optional[bool] = None
    until: Optional[date] = None
    whatsapp: Optional[str] = Field(None, max_length=20)
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# ------------------------------------------------------------------ helpers
async def _platform(db: AsyncSession) -> PlatformSetting:
    return await PlatformSettingsRepository(db).get_or_create()


async def _expire_stale(db: AsyncSession) -> None:
    """Unanswered for 60 minutes: lapse it. Done on read, so no cron is needed."""
    cutoff = datetime.now(timezone.utc) - ASK_EXPIRES_AFTER
    res = await db.execute(
        update(Gta6SlotRequest)
        .where(Gta6SlotRequest.status == "requested", Gta6SlotRequest.created_at < cutoff)
        .values(status="expired")
    )
    if res.rowcount:
        await db.commit()


def starts_in_minutes(day: date, start: time, now: Optional[datetime] = None) -> Optional[int]:
    """Minutes until the asked slot starts (IST); None once it has started."""
    now = now or datetime.now(IST)
    left = int((datetime.combine(day, start, tzinfo=IST) - now).total_seconds() // 60)
    return left if left >= 0 else None


def _state(req: Gta6SlotRequest, booking: Optional[Booking]) -> str:
    """What the player and admin see: an approved request follows its held booking."""
    if req.status != "approved" or booking is None:
        return req.status
    if booking.status in (BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN, BookingStatus.ACTIVE, BookingStatus.COMPLETED):
        return "booked"
    if booking.status == BookingStatus.PENDING_PAYMENT:
        return "approved"
    return "expired"   # failed / cancelled / released: the hold lapsed unpaid


async def _out(db: AsyncSession, req: Gta6SlotRequest, *, admin: bool = False) -> dict:
    cafe = await db.get(Cafe, req.cafe_id)
    tier = await db.get(HardwareTier, req.tier_id)
    booking = await db.get(Booking, req.booking_id) if req.booking_id else None
    out = {
        "id": str(req.id), "reference": req.reference, "status": _state(req, booking),
        "cafe": {"id": str(cafe.id), "name": cafe.name, "slug": cafe.slug, "city": cafe.city} if cafe else None,
        "tier": {"id": str(tier.id), "name": tier.name} if tier else None,
        "date": req.session_date.isoformat(), "startTime": _hhmm(req.start_time), "hours": req.hours, "seats": req.seats,
        "players": req.players, "game": req.game, "consoleLabel": req.console_label,
        "note": req.admin_note, "suggestion": req.suggestion,
        "bookingId": str(req.booking_id) if req.booking_id else None,
        "payBy": (booking.created_at + timedelta(minutes=HOLD_MINUTES)).isoformat() if booking and _state(req, booking) == "approved" else None,
        "createdAt": req.created_at.isoformat(),
        "answerBy": (req.created_at + ASK_EXPIRES_AFTER).isoformat(),
    }
    if admin:
        user = await db.get(User, req.user_id)
        out["player"] = {"id": str(req.user_id), "name": user.full_name if user else "", "phone": req.phone, "email": user.email if user else ""}
        out["cafePhone"] = cafe.phone_number if cafe else None
    return out


async def _tell_player(db: AsyncSession, req: Gta6SlotRequest, title: str, message: str, link: str, email_label: str) -> None:
    """In-app notification + push + email. The decision is already saved, so none of this may fail it."""
    try:
        db.add(Notification(user_id=req.user_id, title=title, message=message,
                            notification_type=NotificationType.SYSTEM, link=link))
        await db.commit()
        await PushService().send_to_users(db, [req.user_id], {"title": title, "body": message, "url": link, "type": "system"})
        user = await db.get(User, req.user_id)
        if user and user.email:
            await NotificationService().send_gta6_mail(
                user.email, title, title, [("Request", req.reference), ("Message", message)],
                f"{app_settings.FRONTEND_URL}{link}", email_label)
    except Exception as e:  # noqa: BLE001
        logger.error("gta6_request_tell_player_failed", error=str(e), request=str(req.id))


async def _tell_admins(db: AsyncSession, req: Gta6SlotRequest, user: User, cafe: Cafe, tier: HardwareTier) -> None:
    try:
        when = f"{req.session_date:%a %d %b}, {_hhmm(req.start_time)} for {req.hours:g} hr"
        # Short on purpose: phone lock screens cut long push text. Who and when first, café after.
        first = (user.full_name or "A player").split(" (")[0].split()[0]
        short_when = f"{req.session_date:%a %d} {_hhmm(req.start_time)} · {req.hours:g}h"
        short_cafe = cafe.name.replace("Gaming Lounge", "").strip()
        msg = f"{first} · {short_cafe} · {short_when}"
        title = "GTA 6 request" if (tier_runs_gta6(tier) and req.game == "gta6") else "Slot request: check with the café" if cafe.ask_first else "Slot request: high demand"
        mins = starts_in_minutes(req.session_date, req.start_time)
        if mins is not None and mins <= URGENT_MINUTES:
            # Asks for "right now" are welcome, but only a phone call answers them in time: put the number in the alert.
            title = f"CALL NOW: starts in {mins} min"
            msg = f"{first} {req.phone or ''}".strip() + f" · {short_cafe} · {short_when}"
        await alert_admins(db, title, msg, "/admin/gta6-requests")
        platform = await _platform(db)
        await NotificationService().send_gta6_mail(
            platform.support_email, "Slot request", "New slot request",
            [("Player", f"{user.full_name} {req.phone or ''}".strip()), ("Café", cafe.name), ("Console", tier.name),
             ("When", when), ("Reference", req.reference)],
            f"{app_settings.FRONTEND_URL}/admin/gta6-requests", "Open requests")
    except Exception as e:  # noqa: BLE001
        logger.error("gta6_request_tell_admins_failed", error=str(e), request=str(req.id))


# ------------------------------------------------------------------ player
COUNTER_FRESH_DAYS = 2  # a café whose Counter saw a session in the last 2 days is keeping its machines up to date


async def instant_cafe_ids(db: AsyncSession) -> list[str]:
    """Cafés that run their machines from the Counter. The slots we show for them are the café's own live truth
    (walk-ins, reservations and online bookings share one availability), so a player books and pays straight away:
    nobody has to ask the café first.
    The founder decides this, not usage: XQZ is always direct (it keeps its PS5s on the Counter), even on a day it
    has not opened the Counter. Every other café is asked first for a PS5, Xbox or GTA 6 slot. Add a slug to
    INSTANT_CAFE_SLUGS when a café goes live."""
    rows = (await db.execute(select(Cafe.id).where(Cafe.slug.in_(INSTANT_CAFE_SLUGS), Cafe.is_active.is_(True),
                                                  Cafe.ask_first.is_(False)))).scalars().all()
    return [str(r) for r in rows]


async def ask_first_cafe_ids(db: AsyncSession) -> list[str]:
    """Cafés where every setup is asked for first. Admins switch it per café; new cafés start with it on."""
    rows = (await db.execute(select(Cafe.id).where(Cafe.ask_first.is_(True), Cafe.is_active.is_(True), Cafe.is_lead_listing.is_(False),
                                                  Cafe.verification_status == VerificationStatus.VERIFIED))).scalars().all()
    return [str(r) for r in rows]


@router.get("/config")
async def config(db: AsyncSession = Depends(get_db)):
    s = await _platform(db)
    return {"success": True, "data": {
        "enabled": effective(s), "whatsapp": s.gta6_whatsapp,
        "until": s.gta6_requests_until.isoformat() if s.gta6_requests_until else None,
        "instantCafeIds": await instant_cafe_ids(db), "askFirstCafeIds": await ask_first_cafe_ids(db)}}


async def _contested(db: AsyncSession, tier_id, session_date: date, start: time, hours: float, me=None) -> bool:
    """High demand on this time: another player already holds it (an unpaid hold under 15 minutes old) or has an open
    request for it, on the same setup and an overlapping time. Two people after the same machine at once is the one
    case where a café at the Counter is asked first."""
    begin = start.hour * 60 + start.minute
    finish = begin + int(round(hours * 60))
    end_t = (datetime.combine(session_date, start) + timedelta(hours=hours)).time()
    if end_t <= start:
        end_t = time(23, 59, 59)    # runs past midnight: the evening part is what overlaps today's holds
    fresh = datetime.now(timezone.utc) - timedelta(minutes=HOLD_MINUTES)
    q = select(func.count()).select_from(Booking).where(
        Booking.hardware_tier_id == tier_id, Booking.session_date == session_date,
        Booking.status == BookingStatus.PENDING_PAYMENT, Booking.created_at >= fresh,
        Booking.start_time < end_t, Booking.end_time > start)
    if me is not None:
        q = q.where(Booking.gamer_id != me)
    if (await db.execute(q)).scalar_one() > 0:
        return True
    await _expire_stale(db)
    rq = select(Gta6SlotRequest).where(
        Gta6SlotRequest.tier_id == tier_id, Gta6SlotRequest.session_date == session_date, Gta6SlotRequest.status == "requested")
    if me is not None:
        rq = rq.where(Gta6SlotRequest.user_id != me)
    for r in (await db.execute(rq)).scalars().all():
        rs = r.start_time.hour * 60 + r.start_time.minute
        if rs < finish and rs + int(round(r.hours * 60)) > begin:
            return True
    return False


@router.get("/demand")
async def demand(cafe_id: UUID = Query(..., alias="cafeId"), hardware_tier_id: UUID = Query(..., alias="hardwareTierId"),
                 session_date: date = Query(..., alias="sessionDate"), start_time: time = Query(..., alias="startTime"),
                 duration_hours: float = Query(1.0, alias="durationHours", ge=0.25, le=12.0),
                 viewer: Optional[User] = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    """Is someone else already after this time? Drives "Ask for this slot (high demand)" at Counter cafés."""
    try:
        tier = await HardwareTierRepository(db).get_by_id(hardware_tier_id)
        if not tier or str(tier.cafe_id) != str(cafe_id):
            return {"success": True, "data": {"contested": False}}
        return {"success": True, "data": {"contested": await _contested(
            db, tier.id, session_date, start_time, duration_hours, viewer.id if viewer is not None else None)}}
    except Exception as e:  # noqa: BLE001 - a hint, never a reason to block booking
        logger.error("gta6_demand_failed", error=str(e))
        return {"success": True, "data": {"contested": False}}


class LookingIn(BaseModel):
    cafe_id: UUID
    hardware_tier_id: UUID
    session_date: date
    start_time: Optional[time] = None
    session_id: Optional[str] = Field(None, max_length=64)   # the browser's analytics session: how they got here
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


LOOKING_BUCKET_SECONDS = 20 * 60   # at most one "someone is looking" ping per café every 20 minutes
LOOKING_EVENT = "slot_looking"     # the log: one analytics event per look, with the whole story in its metadata


def _host(ref: str) -> str:
    """'https://l.instagram.com/?u=...' -> 'instagram.com'; anything odd -> ''."""
    h = re.sub(r"^https?://", "", (ref or "").strip().lower()).split("/")[0].split("?")[0]
    return h[4:] if h.startswith("www.") else h


def _source_label(utm: Optional[dict], ref: str, iab: Optional[str]) -> str:
    """Plain words for "how did they find us": the campaign tag if the link had one, else where the click came from."""
    if utm and utm.get("s"):
        s = str(utm["s"])
        bits = [{"meta": "a Meta ad", "ig": "Instagram", "instagram": "Instagram"}.get(s.lower(), s)]
        if utm.get("c"):
            bits.append(f"campaign {utm['c']}")
        if utm.get("t"):
            bits.append(f"ad {utm['t']}")
        return " · ".join(bits)
    h = _host(ref)
    if h:
        if "instagram" in h:
            return "Instagram"
        if "google" in h:
            return "Google search"
        if "whatsapp" in h or h.startswith("wa."):
            return "WhatsApp"
        return h
    return {"instagram": "Instagram app", "facebook": "Facebook app"}.get(iab or "", "a direct link or saved app")


async def _visitor_story(db: AsyncSession, session_id: Optional[str], viewer: Optional[User]) -> dict:
    """What we know about this visitor, from their own browser's earlier events and their account. Never raises."""
    story: dict = {"source": "unknown", "landed": None, "pages": 0, "device": None, "searched": None}
    try:
        if session_id:
            from app.models.analytics_event import AnalyticsEvent
            evs = list((await db.execute(
                select(AnalyticsEvent).where(AnalyticsEvent.session_id == session_id)
                .order_by(AnalyticsEvent.created_at.asc()).limit(150))).scalars().all())
            utm, ref, iab, landed = None, "", None, None
            for e in evs:
                m = e.event_metadata or {}
                utm = utm or m.get("utm")
                iab = iab or m.get("iab")
                story["device"] = story["device"] or m.get("dev")
                if e.event_type == "page_view":
                    story["pages"] += 1
                    if landed is None:
                        landed = m.get("path")
                    ref = ref or str(m.get("ref") or "")
                if e.event_type == "search_performed" and (m.get("activity") or m.get("game") or m.get("query")):
                    story["searched"] = str(m.get("game") or m.get("query") or m.get("activity"))[:40]
            story["source"] = _source_label(utm, ref, iab)
            story["landed"] = landed
        if viewer is not None:
            story["bookings"] = (await db.execute(select(func.count()).select_from(Booking).where(
                Booking.gamer_id == viewer.id, Booking.status.in_((BookingStatus.CONFIRMED, BookingStatus.COMPLETED))))).scalar() or 0
    except Exception as e:  # noqa: BLE001 - extra detail only
        logger.error("looking_story_failed", error=str(e))
    return story


@router.post("/looking")
async def someone_is_looking(payload: LookingIn, request: Request, viewer: Optional[User] = Depends(get_optional_user),
                             db: AsyncSession = Depends(get_db)):
    """A player opened the time slots of a café's PS5. Tell the founder (who, how they found us, what they are after) once
    per person per café per 20 minutes, and the café (owner portal) once per café per 20 minutes so a busy café is not
    buzzed for every tap. Every look is also logged for the admin list. Never fails the page that called it, and
    ignores the café's own people."""
    try:
        cafe = await CafeRepository(db).get_by_id(payload.cafe_id)
        tier = await HardwareTierRepository(db).get_by_id(payload.hardware_tier_id)
        if not cafe or not tier or str(tier.cafe_id) != str(cafe.id):
            return {"success": True, "data": {"sent": False}}
        if viewer is not None:
            roles = await get_user_roles(viewer.id, db)
            mine = viewer.id == cafe.owner_id
            if "admin" in roles or mine:
                return {"success": True, "data": {"sent": False}}
            staff = (await db.execute(select(UserRoleMapping.id).where(
                UserRoleMapping.user_id == viewer.id, UserRoleMapping.cafe_id == cafe.id).limit(1))).first()
            if staff:
                return {"success": True, "data": {"sent": False}}
        if _BOT_UA.search(request.headers.get("user-agent", "")):
            return {"success": True, "data": {"sent": False}}   # link previewers and crawlers are not people
        bucket = int(datetime.now(timezone.utc).timestamp() // LOOKING_BUCKET_SECONDS)
        key = f"looking:{cafe.id}:{bucket}"
        person = str(viewer.id) if viewer is not None else (payload.session_id or "anon")
        when = f"{payload.session_date:%a %d %b}" + (f" {_hhmm(payload.start_time)}" if payload.start_time else "")
        short_cafe = cafe.name.replace("Gaming Lounge", "").replace("Gaming Cafe", "").strip()
        who = (viewer.full_name or "").split(" (")[0].split()[0] if viewer is not None and viewer.full_name else "Someone"
        story = await _visitor_story(db, payload.session_id, viewer)
        if not story.get("device"):
            story["device"] = _device(request.headers.get("user-agent", ""))[0]
        # The log: every look, with who and how, so the admin can follow up or see which links bring people.
        db.add(AnalyticsEvent(session_id=(payload.session_id or "none")[:64], user_id=viewer.id if viewer is not None else None,
                              event_type=LOOKING_EVENT, cafe_id=cafe.id,
                              event_metadata={"tier": tier.name, "date": str(payload.session_date), "time": _hhmm(payload.start_time) if payload.start_time else None,
                                              **{k: v for k, v in story.items() if v not in (None, "", 0)}}))
        await db.commit()
        # The alert: line 1 = who and what, line 2 = how they found us.
        who_line = who + (f" ({viewer.phone_number})" if viewer is not None and viewer.phone_number else "" if viewer is not None else " (not signed in)")
        extra = [f"via {story['source']}"]
        if story.get("landed"):
            extra.append(f"landed on {story['landed']}")
        if story.get("searched"):
            extra.append(f"searched {story['searched']}")
        if viewer is not None:
            extra.append("first booking" if not story.get("bookings") else f"{story['bookings']} past bookings")
        if story.get("device"):
            extra.append(story["device"])
        # Every setup at every café, every look: the founder wants them all (only a repeat of the same look within 2 minutes is dropped).
        title = "Looking at a PS5 slot" if tier_runs_gta6(tier) else "Looking at a slot"
        await alert_admins(db, title, f"{who_line} · {short_cafe} · {tier.name} · {when}\n" + " · ".join(extra),
                           "/admin/gta6-requests?tab=looking", dedupe=f"look:{person}:{tier.id}:{payload.session_date}:{int(datetime.now(timezone.utc).timestamp() // 120)}")
        if not tier_runs_gta6(tier):
            return {"success": True, "data": {"sent": True}}   # the café itself is buzzed only for its PS5s/Xbox
        sent = await CafeNotifier().notify_cafe(
            db, cafe.id, "A player is looking at your PS5 slots",
            f"{who} is checking {when}. Keep your Counter up to date so they can book.", "system", "/owner/counter", dedupe_key=key)
        return {"success": True, "data": {"sent": bool(sent)}}
    except Exception as e:  # noqa: BLE001 - a nudge, never a reason to break the booking page
        logger.error("gta6_looking_failed", error=str(e))
        return {"success": True, "data": {"sent": False}}


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_request(payload: RequestIn, user: User = Depends(require_gamer), db: AsyncSession = Depends(get_db)):
    s = await _platform(db)
    cafe = await CafeRepository(db).get_by_id(payload.cafe_id)
    tier = await HardwareTierRepository(db).get_by_id(payload.hardware_tier_id)
    if not cafe or not cafe.is_active or not tier or str(tier.cafe_id) != str(cafe.id) or not tier.is_active:
        raise ValidationException(message="That café or console isn't available.", error_code="TIER_NOT_AVAILABLE")
    plat = getattr(tier.platform, "value", tier.platform)
    is_pc = plat == "pc" or (not plat and re.search(r"\b(pc|rtx|gtx)\b|computer|desktop", tier.name or "", re.I) is not None)
    pc_group = is_pc and payload.seats_count >= 2
    if pc_group:
        # 2 or more PCs, at any café (XQZ too): asked first, the café may not have that many free. One PC is booked directly.
        payload.game = "other"
    elif cafe.ask_first:
        # Every setup at this café is asked for first, whatever the GTA 6 switch says.
        if not tier_runs_gta6(tier):
            payload.game = "other"
    elif str(cafe.id) in await instant_cafe_ids(db):
        # A café running its Counter (XQZ) keeps its PS5s live: every other slot there is booked and paid straight away.
        raise ValidationException(message="This café keeps its slots live. You can book and pay for this slot now.", error_code="GTA6_BOOK_DIRECT")
    else:
        if not effective(s):
            raise ValidationException(message="GTA 6 requests are closed. You can book this slot normally.", error_code="GTA6_REQUESTS_OFF")
        if not tier_runs_gta6(tier):
            raise ValidationException(message="That console can't run GTA 6. Book it normally.", error_code="NOT_A_GTA6_CONSOLE")
    if datetime.combine(payload.session_date, payload.start_time).replace(tzinfo=IST) <= datetime.now(IST):
        raise ValidationException(message="That start time has already passed. Pick a later time.", error_code="INVALID_START_TIME")
    if payload.session_date > datetime.now(IST).date() + timedelta(days=MAX_DAYS_AHEAD):
        raise ValidationException(message="You can ask for a slot in the next 7 days. Pick a nearer day.", error_code="TOO_FAR_AHEAD")
    try:
        phone = normalise_phone(payload.phone or user.phone_number or "")
    except ValueError:
        raise ValidationException(message="Add your mobile number so we can reach you on WhatsApp.", error_code="PHONE_REQUIRED")

    await _expire_stale(db)
    same = (await db.execute(select(Gta6SlotRequest).where(
        Gta6SlotRequest.user_id == user.id, Gta6SlotRequest.tier_id == tier.id,
        Gta6SlotRequest.session_date == payload.session_date, Gta6SlotRequest.start_time == payload.start_time,
        Gta6SlotRequest.status == "requested"))).scalars().first()
    if same is not None:     # a second tap never makes a second request
        return {"success": True, "data": {"request": await _out(db, same)}}

    req = Gta6SlotRequest(reference=_ref(), user_id=user.id, cafe_id=cafe.id, tier_id=tier.id,
                          session_date=payload.session_date, start_time=payload.start_time,
                          hours=payload.duration_hours, seats=payload.seats_count, players=payload.players_count, phone=phone,
                          game=payload.game, console_label=(payload.console_label or "").strip() or None)
    db.add(req)
    await db.commit()
    await db.refresh(req)
    await _tell_admins(db, req, user, cafe, tier)
    return {"success": True, "data": {"request": await _out(db, req)}}


@router.get("/mine")
async def my_requests(user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    await _expire_stale(db)
    rows = (await db.execute(select(Gta6SlotRequest).where(Gta6SlotRequest.user_id == user.id)
                             .order_by(Gta6SlotRequest.created_at.desc()).limit(20))).scalars().all()
    return {"success": True, "data": [await _out(db, r) for r in rows]}


@router.get("/{request_id}")
async def get_request(request_id: UUID, user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    await _expire_stale(db)
    req = await db.get(Gta6SlotRequest, request_id)
    if req is None:
        raise NotFoundException(message="We couldn't find that request.", error_code="REQUEST_NOT_FOUND")
    if req.user_id != user.id and "admin" not in await get_user_roles(user.id, db):
        raise ForbiddenException("This isn't your request")
    return {"success": True, "data": {"request": await _out(db, req)}}


# ------------------------------------------------------------------ admin
@admin_router.get("/settings")
async def get_settings(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    s = await _platform(db)
    return {"success": True, "data": {
        "on": s.gta6_requests_on, "until": s.gta6_requests_until.isoformat() if s.gta6_requests_until else None,
        "whatsapp": s.gta6_whatsapp, "effective": effective(s)}}


@admin_router.put("/settings")
async def put_settings(payload: SettingsIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    s = await _platform(db)
    sent = payload.model_fields_set
    if "on" in sent and payload.on is not None:
        s.gta6_requests_on = payload.on
    if "until" in sent:
        s.gta6_requests_until = payload.until        # null clears it
    if "whatsapp" in sent:
        digits = "".join(c for c in (payload.whatsapp or "") if c.isdigit())
        s.gta6_whatsapp = digits or None
    s.updated_by = admin.id
    await db.commit()
    return await get_settings(db, admin)


@admin_router.get("/looking")
async def looking_log(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    """Who has been looking at PS5 slots (newest first): name and phone if signed in, how they found us, what they looked at."""
    rows = (await db.execute(
        select(AnalyticsEvent, User, Cafe.name).outerjoin(User, User.id == AnalyticsEvent.user_id)
        .outerjoin(Cafe, Cafe.id == AnalyticsEvent.cafe_id)
        .where(AnalyticsEvent.event_type == LOOKING_EVENT).order_by(AnalyticsEvent.created_at.desc()).limit(150))).all()
    out = []
    for e, u, cafe_name in rows:
        m = e.event_metadata or {}
        out.append({
            "at": e.created_at.isoformat(), "cafe": cafe_name, "setup": m.get("tier"), "date": m.get("date"), "time": m.get("time"),
            "name": (u.full_name if u is not None else None), "phone": (u.phone_number if u is not None else None),
            "signedIn": u is not None, "source": m.get("source"), "landed": m.get("landed"), "searched": m.get("searched"),
            "pages": m.get("pages", 0), "device": m.get("device"), "bookings": m.get("bookings"),
        })
    return {"success": True, "data": {"looks": out}}


@admin_router.get("/booked")
async def booked_at_counter_cafes(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    """Paid PS5/Xbox bookings at the cafés that run the Counter (newest first, last 3 days): the founder tells the owner
    to keep each slot and mark it on the Counter, so the Counter and KHEL-O never disagree."""
    since = datetime.now(IST).date() - timedelta(days=1)
    rows = (await db.execute(
        select(Booking, HardwareTier, Cafe, User).join(HardwareTier, HardwareTier.id == Booking.hardware_tier_id)
        .join(Cafe, Cafe.id == Booking.cafe_id).join(User, User.id == Booking.gamer_id)
        .where(Cafe.slug.in_(INSTANT_CAFE_SLUGS), Booking.session_date >= since,
               Booking.status.in_((BookingStatus.CONFIRMED, BookingStatus.COMPLETED)))
        .order_by(Booking.created_at.desc()).limit(80))).all()
    out = []
    for b, t, c, u in rows:
        if not tier_runs_gta6(t):
            continue
        out.append({
            "id": str(b.id), "reference": b.booking_reference, "cafe": c.name, "cafePhone": c.phone_number,
            "setup": t.name, "seats": b.seats_count, "date": str(b.session_date), "start": _hhmm(b.start_time), "end": _hhmm(b.end_time),
            "player": (u.full_name or "A player").split(" (")[0], "playerPhone": u.phone_number, "paid": float(b.total_amount),
            "at": b.created_at.isoformat()})
    return {"success": True, "data": {"bookings": out}}


@admin_router.get("/waiting-count")
async def waiting_count(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    """How many requests are waiting for an answer: drives the red dot in the admin menu."""
    await _expire_stale(db)
    n = (await db.execute(select(func.count()).select_from(Gta6SlotRequest)
                          .where(Gta6SlotRequest.status == "requested"))).scalar_one()
    return {"success": True, "data": {"count": int(n)}}


@admin_router.get("")
async def admin_list(state: str = Query("waiting", pattern="^(waiting|allowed|declined|all)$"),
                     db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    await _expire_stale(db)
    q = select(Gta6SlotRequest).order_by(Gta6SlotRequest.created_at.desc()).limit(200)
    rows = (await db.execute(q)).scalars().all()
    items = [await _out(db, r, admin=True) for r in rows]
    keep = {"waiting": ("requested",), "allowed": ("approved", "booked"), "declined": ("declined", "expired", "cancelled")}
    if state != "all":
        items = [i for i in items if i["status"] in keep[state]]
    facts = await person_facts.player_facts(db, [UUID(i["player"]["id"]) for i in items])
    contacts = await person_facts.cafe_contacts(db, [UUID(i["cafe"]["id"]) for i in items if i["cafe"]])
    for i in items:
        i["player"]["facts"] = facts.get(UUID(i["player"]["id"]))
        i["cafeContact"] = contacts.get(UUID(i["cafe"]["id"])) if i["cafe"] else None
    waiting = sum(1 for r in rows if r.status == "requested")
    return {"success": True, "data": {"items": items, "waiting": waiting}}


async def _decidable(db: AsyncSession, request_id: UUID) -> Gta6SlotRequest:
    req = await db.get(Gta6SlotRequest, request_id)
    if req is None:
        raise NotFoundException(message="We couldn't find that request.", error_code="REQUEST_NOT_FOUND")
    return req


@admin_router.post("/{request_id}/allow")
async def allow(request_id: UUID, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    req = await _decidable(db, request_id)
    if req.status not in ("requested", "expired"):
        raise ValidationException(message="This request has already been answered.", error_code="ALREADY_DECIDED")
    # The hold is a normal pending-payment booking, so it counts against capacity like any booking and a
    # second Allow for the last console fails here (nothing is created).
    booking_repo, cafe_repo, tier_repo = BookingRepository(db), CafeRepository(db), HardwareTierRepository(db)
    service = BookingService(booking_repo, cafe_repo, tier_repo)
    # The price is worked out here, never taken from the player: GTA 6 uses the café's GTA 6 listing price,
    # anything else on the same console uses the setup's own price.
    from app.services import drop_service as dsvc
    gta = req.game == "gta6"
    price = await dsvc.gta6_price_for(db, req.cafe_id, req.tier_id, req.session_date, req.start_time, req.hours, req.seats) if gta else None
    result = await service.create_booking(req.user_id, BookingCreateRequest(
        cafe_id=req.cafe_id, hardware_tier_id=req.tier_id, session_date=req.session_date,
        start_time=req.start_time, duration_hours=req.hours, seats_count=req.seats, players_count=req.players,
        game="GTA 6" if gta else None), base_amount_override=price, cafe_said_yes=True)
    req.booking_id = result.id
    req.status = "approved"
    req.decided_by, req.decided_at = admin.id, datetime.now(timezone.utc)
    await db.commit()
    cafe = await db.get(Cafe, req.cafe_id)
    await _tell_player(
        db, req, "The café said yes. Pay now",
        f"{cafe.name} said yes. Pay within {HOLD_MINUTES} minutes to lock {req.session_date:%a %d %b} {_hhmm(req.start_time)}.",
        f"/bookings/{result.id}", "Pay now")
    return {"success": True, "data": {"request": await _out(db, req, admin=True)}}


@admin_router.post("/{request_id}/decline")
async def decline(request_id: UUID, payload: NoteIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    req = await _decidable(db, request_id)
    if req.status != "requested":
        raise ValidationException(message="This request has already been answered.", error_code="ALREADY_DECIDED")
    req.status, req.admin_note = "declined", (payload.note or "").strip() or None
    req.decided_by, req.decided_at = admin.id, datetime.now(timezone.utc)
    await db.commit()
    cafe = await db.get(Cafe, req.cafe_id)
    await _tell_player(db, req, "That slot isn't available",
                       f"{cafe.name} can't take that time. {req.admin_note or 'Pick another time or café.'}",
                       f"/gta6-requests/{req.id}", "See other options")
    return {"success": True, "data": {"request": await _out(db, req, admin=True)}}


@admin_router.post("/{request_id}/suggest")
async def suggest(request_id: UUID, payload: SuggestIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    req = await _decidable(db, request_id)
    if req.status != "requested":
        raise ValidationException(message="This request has already been answered.", error_code="ALREADY_DECIDED")
    req.status, req.suggestion = "declined", payload.suggestion.strip()
    req.admin_note = (payload.note or "").strip() or None
    req.decided_by, req.decided_at = admin.id, datetime.now(timezone.utc)
    await db.commit()
    cafe = await db.get(Cafe, req.cafe_id)
    await _tell_player(db, req, "Another time works",
                       f"{cafe.name} can't do that exact time, but: {req.suggestion}",
                       f"/gta6-requests/{req.id}", "See the suggestion")
    return {"success": True, "data": {"request": await _out(db, req, admin=True)}}


# ------------------------------------------------------------------ confirmed-slot offers (shared on WhatsApp)
OFFER_LIVES = timedelta(minutes=60)


class OfferIn(BaseModel):
    cafe_id: UUID
    hardware_tier_id: UUID
    session_date: date
    start_time: time
    duration_hours: float = Field(..., ge=0.25, le=12.0)
    seats_count: int = Field(1, ge=1, le=6)
    game: Literal["gta6", "other"] = "gta6"
    minutes_open: int = Field(30, ge=10, le=24 * 60)
    console_label: Optional[str] = Field(None, max_length=60)
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


async def _offer_out(db: AsyncSession, o: Gta6SlotOffer) -> dict:
    cafe = await db.get(Cafe, o.cafe_id)
    tier = await db.get(HardwareTier, o.tier_id)
    state = o.status
    if state == "claimed" and o.booking_id:
        # Claimed means held for 15 minutes. Paid = taken. Not paid in time = back to the normal ask-for-a-slot flow.
        b = await db.get(Booking, o.booking_id)
        if b is not None and b.status == BookingStatus.PENDING_PAYMENT:
            state = "held"
        elif b is None or b.status not in (BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN, BookingStatus.ACTIVE, BookingStatus.COMPLETED):
            state = "lapsed"
    ends = o.expires_at if o.expires_at.tzinfo else o.expires_at.replace(tzinfo=timezone.utc)
    if state == "open" and ends <= datetime.now(timezone.utc):
        state = "expired"
    price = None
    packages = None
    try:
        from app.services import drop_service as dsvc
        if o.game == "gta6":
            packages = await dsvc.gta6_packages(db, o.cafe_id, o.tier_id, o.session_date, o.start_time, o.hours, o.seats)
            price = float(await dsvc.gta6_price_for(db, o.cafe_id, o.tier_id, o.session_date, o.start_time, o.hours, o.seats))
        elif tier is not None:
            price = float(tier.price_per_hour) * o.hours * o.seats
    except Exception:  # noqa: BLE001 - the price is a convenience on this card, never a reason to fail
        price = None
    return {
        "id": str(o.id), "token": o.token, "status": state,
        "cafe": {"id": str(cafe.id), "name": cafe.name, "slug": cafe.slug, "city": cafe.city, "area": cafe.address_line2} if cafe else None,
        "tier": {"id": str(tier.id), "name": tier.name} if tier else None,
        "date": o.session_date.isoformat(), "startTime": _hhmm(o.start_time), "hours": o.hours, "seats": o.seats,
        "game": o.game, "consoleLabel": o.console_label, "price": price, "packages": packages, "expiresAt": ends.isoformat(), "bookingId": str(o.booking_id) if o.booking_id else None,
    }


@admin_router.post("/offers", status_code=status.HTTP_201_CREATED)
async def create_offer(payload: OfferIn, db: AsyncSession = Depends(get_db), admin=Depends(require_admin)):
    """The founder has the café's yes (WhatsApp, phone). This makes a link that holds nothing until a player claims it."""
    tier = await db.get(HardwareTier, payload.hardware_tier_id)
    if tier is None or tier.cafe_id != payload.cafe_id:
        raise ValidationException(message="That setup doesn't belong to that café.", error_code="BAD_SETUP")
    if payload.session_date < datetime.now(IST).date():
        raise ValidationException(message="That day has already passed. Pick today or later.", error_code="PAST_DATE")
    now_ist = datetime.now(IST)
    if payload.session_date == now_ist.date() and payload.start_time <= now_ist.time().replace(tzinfo=None):
        raise ValidationException(message="That start time has already passed today. Pick a later time.", error_code="PAST_TIME")
    token = "".join(random.choices(string.ascii_lowercase + string.digits, k=10))
    o = Gta6SlotOffer(
        token=token, cafe_id=payload.cafe_id, tier_id=payload.hardware_tier_id, session_date=payload.session_date,
        start_time=payload.start_time, hours=payload.duration_hours, seats=payload.seats_count, game=payload.game,
        console_label=(payload.console_label or "").strip() or None,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=payload.minutes_open), created_by=admin.id)
    db.add(o)
    await db.commit()
    return {"success": True, "data": {"offer": await _offer_out(db, o)}}


@admin_router.get("/offers")
async def list_offers(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    rows = (await db.execute(select(Gta6SlotOffer).order_by(Gta6SlotOffer.created_at.desc()).limit(30))).scalars().all()
    return {"success": True, "data": {"offers": [await _offer_out(db, o) for o in rows]}}


@admin_router.post("/offers/{offer_id}/cancel")
async def cancel_offer(offer_id: UUID, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    o = await db.get(Gta6SlotOffer, offer_id)
    if o is None:
        raise NotFoundException(message="We couldn't find that offer.", error_code="OFFER_NOT_FOUND")
    if o.status == "open":
        o.status = "cancelled"
        await db.commit()
    return {"success": True, "data": {"offer": await _offer_out(db, o)}}


@router.get("/offers/{token}")
async def view_offer(token: str, db: AsyncSession = Depends(get_db)):
    o = (await db.execute(select(Gta6SlotOffer).where(Gta6SlotOffer.token == token))).scalar_one_or_none()
    if o is None:
        raise NotFoundException(message="This link isn't valid.", error_code="OFFER_NOT_FOUND")
    out = await _offer_out(db, o)
    out.pop("bookingId", None)   # public link: never hand out who holds what
    return {"success": True, "data": {"offer": out}}


class ClaimIn(BaseModel):
    """Optional: take a shorter, whole-hour part of the confirmed window instead of all of it."""
    start_time: Optional[time] = None
    duration_hours: Optional[float] = Field(None, ge=1.0, le=12.0)
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


async def offer_lengths(db: AsyncSession, o: Gta6SlotOffer) -> Optional[set]:
    """Hours a player may book inside this window: the café's package lengths (1, 3, 5), plus the whole window."""
    if o.game != "gta6":
        return None
    from app.services import drop_service as dsvc
    pk = await dsvc.gta6_packages(db, o.cafe_id, o.tier_id, o.session_date, o.start_time, o.hours, o.seats)
    return None if pk is None else {float(p["hours"]) for p in pk} | {float(o.hours)}


def offer_fits(o: Gta6SlotOffer, start: time, hours: float, seats: int, allowed: Optional[set] = None) -> bool:
    """Is this pick inside the window the café confirmed? The whole window always counts; a part of it must be one of the
    café's package lengths (or whole hours when it sells none)."""
    mins = lambda t: t.hour * 60 + t.minute
    s, e = mins(start), mins(start) + round(hours * 60)
    os_, oe = mins(o.start_time), mins(o.start_time) + round(o.hours * 60)
    whole = (any(abs(hours - a) < 0.01 for a in allowed) if allowed else abs(hours - round(hours)) < 0.01) or abs(hours - o.hours) < 0.01
    return hours > 0 and o.seats == seats and os_ <= s and e <= oe and whole


@router.post("/offers/{token}/claim")
async def claim_offer(token: str, body: Optional[ClaimIn] = None, user: User = Depends(require_gamer), db: AsyncSession = Depends(get_db)):
    """First player wins. Takes the offer atomically, then makes the normal held booking (15 minutes to pay)."""
    o = (await db.execute(select(Gta6SlotOffer).where(Gta6SlotOffer.token == token))).scalar_one_or_none()
    if o is None:
        raise NotFoundException(message="This link isn't valid.", error_code="OFFER_NOT_FOUND")
    now = datetime.now(timezone.utc)
    # The same player tapping Pay again (the payment screen failed to open, a double tap) gets the seat they already
    # hold, not a "taken" error for their own slot.
    if o.status == "claimed" and o.claimed_by == user.id and o.booking_id:
        held = await db.get(Booking, o.booking_id)
        if held is not None and held.status == BookingStatus.PENDING_PAYMENT:
            return {"success": True, "data": {"bookingId": str(held.id), "payBy": (now + timedelta(minutes=HOLD_MINUTES)).isoformat()}}
    pick_start = (body.start_time if body and body.start_time else o.start_time)
    pick_hours = (body.duration_hours if body and body.duration_hours else o.hours)
    if not offer_fits(o, pick_start, pick_hours, o.seats, await offer_lengths(db, o)):
        raise ValidationException(message="That time is outside the slot we confirmed. Pick one of the lengths shown, inside it.", error_code="OFFER_OUTSIDE_WINDOW")
    ends = o.expires_at if o.expires_at.tzinfo else o.expires_at.replace(tzinfo=timezone.utc)
    taken = await db.execute(
        update(Gta6SlotOffer)
        .where(Gta6SlotOffer.id == o.id, Gta6SlotOffer.status == "open")
        .values(status="claimed", claimed_by=user.id)) if ends > now else None
    if taken is None or taken.rowcount != 1:
        await db.rollback()
        raise ValidationException(message="Sorry, this slot has been taken or the link has run out. Ask us on WhatsApp for another.", error_code="OFFER_GONE")
    await db.commit()
    try:
        service = BookingService(BookingRepository(db), CafeRepository(db), HardwareTierRepository(db))
        from app.services import drop_service as dsvc
        gta = o.game == "gta6"
        price = await dsvc.gta6_price_for(db, o.cafe_id, o.tier_id, o.session_date, pick_start, pick_hours, o.seats) if gta else None
        result = await service.create_booking(user.id, BookingCreateRequest(
            cafe_id=o.cafe_id, hardware_tier_id=o.tier_id, session_date=o.session_date, start_time=pick_start,
            duration_hours=pick_hours, seats_count=o.seats, game="GTA 6" if gta else None), base_amount_override=price, cafe_said_yes=True)
    except Exception:
        # The slot could not be held (someone booked it another way): put the link back so it is not wasted.
        await db.rollback()
        await db.execute(update(Gta6SlotOffer).where(Gta6SlotOffer.id == o.id).values(status="open", claimed_by=None))
        await db.commit()
        raise
    o.booking_id = result.id
    await db.commit()
    await alert_admins(db, "Slot link claimed", f"{user.full_name or 'A player'} took the {o.session_date:%a %d %b} {_hhmm(o.start_time)} slot.", "/admin/gta6-requests")
    return {"success": True, "data": {"bookingId": str(result.id), "payBy": (now + timedelta(minutes=HOLD_MINUTES)).isoformat()}}
