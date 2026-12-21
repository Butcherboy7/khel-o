from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import Depends

from app.api.deps import get_current_user, get_optional_user
from app.database import get_db
from app.models.user import User, UserRole
from app.schemas.analytics import AnalyticsEventCreateRequest, AnalyticsEventType, SERVICE_EVENT_TYPES, SERVER_ONLY_EVENT_TYPES
from app.services import tracking_consent_service as consent
from pydantic import BaseModel
from app.repositories.analytics_event_repository import AnalyticsEventRepository
from app.core.localities import locality_for
from app.core.exceptions import BadRequestException

import re

# Crawlers, link previewers and headless browsers: kept but marked, never counted as people.
_BOT_UA = re.compile(r"bot|crawler|spider|slurp|headless|lighthouse|pingdom|uptimerobot", re.I)
INTERNAL_ROLES = {UserRole.ADMIN, UserRole.CAFE_OWNER, UserRole.STAFF}
router = APIRouter()


def _device(user_agent: str) -> tuple[str, str | None]:
    """(device class, in-app browser) from the User-Agent, stamped on every
    event server-side so no client version can get it wrong."""
    ua = user_agent or ""
    if "iPad" in ua or ("Android" in ua and "Mobile" not in ua):
        device = "tablet"
    elif "Mobi" in ua or "iPhone" in ua or "Android" in ua:
        device = "mobile"
    else:
        device = "desktop"
    if "Instagram" in ua:
        iab = "instagram"
    elif "FBAN" in ua or "FBAV" in ua or "FB_IAB" in ua:
        iab = "facebook"
    else:
        iab = None
    return device, iab


@router.post("/events", status_code=status.HTTP_204_NO_CONTENT)
async def create_analytics_event(
    payload: AnalyticsEventCreateRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    # Written by the server from bookings and payments only; a browser can't claim them.
    if payload.event_type.value in SERVER_ONLY_EVENT_TYPES:
        return None
    # Staff browsing the admin console isn't product traffic — drop it here too,
    # not just in the client, so a stale bundle can't inflate the numbers.
    if payload.event_type in (AnalyticsEventType.PAGE_VIEW, AnalyticsEventType.PAGE_EXIT) and str(
        payload.metadata.get("path", "")
    ).startswith("/admin"):
        return None
    if payload.event_type == AnalyticsEventType.UI_ACTION:
        action = payload.metadata.get("action")
        if not isinstance(action, str) or not action or len(action) > 60:
            return None

    metadata = dict(payload.metadata)
    # An invite code is 10 hex characters; anything else is dropped, never stored.
    if "inv" in metadata and not (isinstance(metadata["inv"], str) and re.fullmatch(r"[0-9a-f]{10}", metadata["inv"])):
        metadata.pop("inv")
    if payload.event_type == AnalyticsEventType.LOCATION_SHARED:
        # Coordinates are turned into a neighbourhood here and dropped: only
        # the area name is ever stored.
        try:
            lat, lng = float(metadata.pop("lat")), float(metadata.pop("lng"))
        except (KeyError, TypeError, ValueError):
            return None
        city, locality = locality_for(lat, lng)
        metadata = {**metadata, "city": city, "locality": locality}
    # "Personalised recommendations" switched off in Settings: their activity
    # stops being recorded. A completed booking is the business record, so it stays.
    opted_out = current_user is not None and await consent.is_opted_out(db, current_user.id)
    if opted_out and payload.event_type.value not in SERVICE_EVENT_TYPES:
        return None
    # Our own test devices (?internal=1) and staff/owner accounts are kept
    # but marked, so campaign and traffic numbers can leave them out.
    internal = metadata.pop("internal", None) is True or (
        current_user is not None and current_user.role in INTERNAL_ROLES
    )
    if internal:
        metadata["internal"] = True
    if payload.event_type == AnalyticsEventType.SIGNIN_COMPLETED and current_user is not None:
        created = current_user.created_at
        if created is not None:
            if created.tzinfo is None:
                created = created.replace(tzinfo=timezone.utc)
            metadata["new"] = datetime.now(timezone.utc) - created < timedelta(minutes=15)
    # Source, worked out here so every event (and so every sign-up and booking) carries it:
    #   fsrc = the browser's first ever visit (ft), src = this event's latest touch (campaign tags, else this landing, else fsrc).
    from app.services.traffic_source import classify
    ft = metadata.get("ft") if isinstance(metadata.get("ft"), dict) else None
    if ft is not None:
        ft = {k: (str(v)[:120] if v is not None else None) for k, v in ft.items() if k in ("r", "l", "s", "m", "c")}
        metadata["ft"] = ft
        metadata["fsrc"] = classify(ft.get("r"), ft.get("s"), ft.get("m"), ft.get("l"))
    else:
        metadata.pop("ft", None)
    utm = metadata.get("utm") if isinstance(metadata.get("utm"), dict) else {}
    if utm.get("s"):
        metadata["src"] = classify(None, utm.get("s"), utm.get("m"), str(metadata.get("path") or ""))
    elif metadata.get("land") and metadata.get("ref"):
        metadata["src"] = classify(str(metadata.get("ref")), None, None, str(metadata.get("path") or ""))
    elif metadata.get("fsrc"):
        metadata["src"] = metadata["fsrc"]
    if isinstance(metadata.get("v"), str):
        metadata["v"] = metadata["v"][:12]
    if current_user is not None and not internal:
        # Fill what the profile is missing, once, from what this browser already told us. Never overwrites.
        try:
            changed = False
            if payload.event_type == AnalyticsEventType.SIGNIN_COMPLETED and not current_user.acquisition_source and (ft or utm):
                current_user.acquisition_source = (metadata.get("fsrc") or metadata.get("src") or "direct")[:50]
                current_user.acquisition_medium = ((ft or {}).get("m") or utm.get("m") or (ft or {}).get("r") or None)
                current_user.acquisition_campaign = ((ft or {}).get("c") or utm.get("c") or None)
                if current_user.acquisition_medium:
                    current_user.acquisition_medium = str(current_user.acquisition_medium)[:50]
                if current_user.acquisition_campaign:
                    current_user.acquisition_campaign = str(current_user.acquisition_campaign)[:100]
                changed = True
            if payload.event_type == AnalyticsEventType.CITY_SELECTED and not current_user.city and isinstance(metadata.get("city"), str):
                current_user.city = metadata["city"][:100]
                changed = True
            if payload.event_type == AnalyticsEventType.LOCATION_SHARED and not current_user.city and metadata.get("city"):
                current_user.city = str(metadata["city"])[:100]
                changed = True
            if changed:
                db.add(current_user)
        except Exception:  # noqa: BLE001 - tracking must never fail the request
            pass
    ua = request.headers.get("user-agent", "")
    if _BOT_UA.search(ua):
        metadata["bot"] = True
    device, iab = _device(ua)
    metadata["dev"] = device
    if iab:
        metadata["iab"] = iab

    repo = AnalyticsEventRepository(db)
    # Sign-in (email, Google, or a returning login) ties everything this browser
    # did before to the account, so the whole journey reads as one timeline.
    if payload.event_type == AnalyticsEventType.SIGNIN_COMPLETED and current_user is not None and not opted_out:
        await repo.backfill_session(payload.session_id, current_user.id)
    await repo.create_event({
        "session_id": payload.session_id,
        "user_id": current_user.id if current_user else None,
        "event_type": payload.event_type.value,
        "device": device,
        "city": (str(metadata["city"])[:100] if isinstance(metadata.get("city"), str) else None),
        "cafe_id": payload.cafe_id,
        "event_metadata": metadata,
    })
    # A signed-in gamer asked to hold a slot on WhatsApp, or told us what stopped them paying:
    # the founder hears it right away (once per gamer a day), because a slot link sent now usually books.
    action = metadata.get("action")
    if (payload.event_type == AnalyticsEventType.UI_ACTION and action in ("wa_hold", "bk_stuck")
            and current_user is not None and not internal and not metadata.get("bot")):
        try:
            from app.models.cafe import Cafe
            from app.services.admin_alerts import alert_admins
            cafe = await db.get(Cafe, payload.cafe_id) if payload.cafe_id else None
            where = cafe.name if cafe else "a café"
            when = " ".join(str(metadata.get(k)) for k in ("date", "time") if metadata.get(k))
            why = "wants to hold a slot on WhatsApp" if action == "wa_hold" else f"is stuck: {str(metadata.get('reason') or '?')[:40]}"
            phone = current_user.phone_number if current_user.phone_number and not current_user.phone_number.startswith("+910000") else "no phone"
            await alert_admins(db, f"Booking help: {where}",
                               f"{current_user.full_name or 'A gamer'} ({phone}) {why}. {when}".strip(),
                               "/admin", dedupe=f"bkhelp:{current_user.id}:{action}:{datetime.now(timezone.utc):%Y%m%d}")
        except Exception:  # noqa: BLE001 - tracking must never fail the request
            pass
    return None


class ConsentAck(BaseModel):
    # The one-time "We now personalise your cafe picks" card: Got it.
    status: str = "acknowledged"


class PersonalisedToggle(BaseModel):
    on: bool


@router.get("/consent", status_code=status.HTTP_200_OK)
async def my_consent(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return {"success": True, "data": await consent.state(db, current_user.id)}


@router.post("/consent", status_code=status.HTTP_200_OK)
async def acknowledge_consent(
    body: ConsentAck,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Records that an existing user saw the notice. Never switches tracking
    back on for someone who turned it off: that is the Settings toggle."""
    if body.status != "acknowledged":
        raise BadRequestException(message="Unknown consent status", error_code="INVALID_CONSENT")
    if not await consent.is_opted_out(db, current_user.id):
        await consent.record(db, current_user.id, "acknowledged", "existing_card")
    return {"success": True, "data": await consent.state(db, current_user.id)}


@router.put("/consent/personalised", status_code=status.HTTP_200_OK)
async def set_personalised(
    body: PersonalisedToggle,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Settings > Personalised recommendations. Off stops activity tracking and
    deletes what was stored; bookings, payments and visits are untouched."""
    result = await consent.set_choice(db, current_user.id, body.on)
    return {"success": True, "data": {**await consent.state(db, current_user.id), "deleted": result["deleted"]}}


@router.get("/my-data", status_code=status.HTTP_200_OK)
async def download_my_data(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """"Download my data": the activity and consent history we hold about the signed-in person."""
    return {"success": True, "data": await consent.export_my_data(db, current_user.id)}


def invite_code(user_id) -> str:
    """A player's invite code: short, stable, not their id in full."""
    return user_id.hex[:10]


@router.get("/invites", status_code=status.HTTP_200_OK)
async def my_invites(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """How a player's invite link did: friends who opened it, made an account, and booked.

    Worked out from the friend's own browser: its page views carry ?inv=<code>,
    and any account that browser signed into after that counts as theirs."""
    from sqlalchemy import select, func
    from app.models.analytics_event import AnalyticsEvent
    from app.models.booking import Booking
    from app.models.drop import DropReservation
    from app.services.conversion_report import PAID_BOOKING, PAID_DROP

    code = invite_code(current_user.id)
    first_open = (
        select(AnalyticsEvent.session_id, func.min(AnalyticsEvent.created_at).label("at"))
        .where(AnalyticsEvent.event_type == "page_view", AnalyticsEvent.event_metadata["inv"].as_string() == code)
        .group_by(AnalyticsEvent.session_id)
        .subquery()
    )
    opened = (await db.execute(select(func.count()).select_from(first_open))).scalar() or 0
    friends = (await db.execute(
        select(User.id)
        .join(AnalyticsEvent, AnalyticsEvent.user_id == User.id)
        .join(first_open, first_open.c.session_id == AnalyticsEvent.session_id)
        .where(User.id != current_user.id, User.created_at >= first_open.c.at)
        .distinct()
    )).scalars().all()
    booked = 0
    if friends:
        b = (await db.execute(select(Booking.gamer_id).where(Booking.gamer_id.in_(friends), Booking.status.in_(PAID_BOOKING)).distinct())).scalars().all()
        d = (await db.execute(select(DropReservation.user_id).where(DropReservation.user_id.in_(friends), DropReservation.status.in_(PAID_DROP)).distinct())).scalars().all()
        booked = len(set(b) | set(d))
    return {"success": True, "data": {"code": code, "opened": opened, "joined": len(friends), "booked": booked}}
