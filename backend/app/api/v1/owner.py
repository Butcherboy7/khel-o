from fastapi import APIRouter, Depends, status, Query, Body
from typing import Optional, Dict, Any, List, Union
from uuid import UUID, uuid4
from decimal import Decimal
import math
import secrets
import re
from datetime import date, datetime, timezone, time, timedelta
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.services.admin_alerts import alert_admins
from app.database import get_db
from app.config import settings
from app.schemas.owner import (
    OwnerDashboardResponse,
    OwnerStatusUpdateRequest
)
from app.repositories.booking_repository import BookingRepository
from app.repositories.cafe_repository import CafeRepository
from app.repositories.hardware_tier_repository import HardwareTierRepository, guess_platform_and_model
from app.repositories.hardware_tier_unit_repository import HardwareTierUnitRepository
from app.repositories.staff_invitation_repository import StaffInvitationRepository
from app.repositories.cafe_payout_repository import CafePayoutRepository
from app.repositories.owner_payout_repository import OwnerPayoutRepository
from app.services.owner_service import OwnerService, IST
from app.services.notification_service import NotificationService
from app.services.owner_insights_service import build_insights
from pydantic import BaseModel, EmailStr, Field, ConfigDict, field_validator, model_validator, AliasChoices
from app.constants import validate_city, validate_google_maps_url, validate_pincode, PHOTO_CATEGORIES
from app.api.deps import require_cafe_owner, require_staff_or_owner, get_current_active_user, require_cafe_ownership
from app.models.user import User, UserRole
from app.models.cafe import Cafe, VerificationStatus
from app.models.location import Location
from app.models.hardware_tier import HardwareTier, PlatformType, TierType
from app.models.owner_payout_account import OwnerPayoutAccount
from app.models.booking import Booking, BookingStatus
from app.models.payment import Payment, PaymentStatus
from app.models.platform_fee import PlatformFee
from app.repositories.user_repository import UserRepository
from app.core import taxonomy
from app.core.security import get_password_hash
from app.core.exceptions import BadRequestException, NotFoundException, ForbiddenException, ValidationException
from app.services.platform_derivation import derive_tier_display

def to_camel(string: str) -> str:
    components = string.split('_')
    return components[0] + ''.join(x.title() for x in components[1:])

class StaffInviteRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(..., min_length=2, max_length=255)
    phone_number: Optional[str] = None

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class StaffCreateRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(..., min_length=2, max_length=255)
    password: str = Field(..., min_length=6)
    phone_number: Optional[str] = None

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class ValidateQRRequest(BaseModel):
    qr_data: str

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class CheckinRequest(BaseModel):
    # How the staff member found this booking — an honest audit trail for
    # dispute resolution, instead of always recording "owner_desk".
    method: str = Field("manual", pattern="^(qr_camera|qr_upload|manual)$")

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class OnboardingDraftSaveRequest(BaseModel):
    step: int = 1
    draft_data: Dict[str, Any]

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class OnboardingHardwareTierItem(BaseModel):
    """Validated replacement for the previous unvalidated Dict[str, Any] tier
    soup (final-review.md I5): a non-string/oversized `model` used to reach
    `derive_tier_display` and crash with an unhandled AttributeError/500
    (`model.strip()`) or a Postgres DataError (String(100) column overflow).
    Every field stays optional/nullable, matching what the old dict-soup path
    tolerated — including the legacy no-platform shape (owner.py's
    submit_onboarding_application, free-text `gpu`) — so this only closes the
    validation hole without narrowing what a client may send."""
    platform: Optional[str] = None
    model: Optional[str] = Field(None, max_length=100)
    # Owner typed a free-text model description (the "Custom" escape hatch
    # in the model dropdown) rather than picking a fixed preset.
    is_custom_model: bool = Field(
        False, validation_alias=AliasChoices("isCustomModel", "is_custom_model")
    )
    name: Optional[str] = Field(None, max_length=100)
    gpu: Optional[str] = None
    total_seats: Optional[int] = Field(
        None, ge=1, validation_alias=AliasChoices("totalSeats", "total_seats")
    )
    app_bookable_seats: Optional[int] = Field(
        None, ge=0, validation_alias=AliasChoices("appBookableSeats", "app_bookable_seats")
    )
    hourly_rate: Optional[float] = Field(
        None,
        validation_alias=AliasChoices("hourlyRate", "hourly_rate", "pricePerHour", "price_per_hour"),
    )
    preset_category: Optional[str] = Field(
        None, max_length=50, validation_alias=AliasChoices("presetCategory", "preset_category")
    )
    # Activity tiers (Snooker, Air Hockey, etc.) from PlatformTierConfigurator
    # — previously accepted nowhere in this schema, so the frontend's submit
    # transform dropped them and every activity tier landed here shaped like
    # a generic platform="other" gaming tier with no way to tell it apart.
    tier_type: Optional[str] = Field(
        None, validation_alias=AliasChoices("tierType", "tier_type")
    )
    activity_kind: Optional[str] = Field(
        None, max_length=50, validation_alias=AliasChoices("activityKind", "activity_kind")
    )
    individual_units: Optional[bool] = Field(
        None, validation_alias=AliasChoices("individualUnits", "individual_units")
    )
    # Optional taxonomy classification (see app/core/taxonomy.json). Anything
    # invalid is dropped rather than blocking onboarding — it is informational.
    taxonomy_key: Optional[str] = Field(
        None, max_length=80, validation_alias=AliasChoices("taxonomyKey", "taxonomy_key")
    )
    attributes: Optional[dict] = None
    # Cabin / co-op / speed fields from the setup form (all optional).
    is_room: bool = Field(False, validation_alias=AliasChoices("isRoom", "is_room"))
    coop_enabled: bool = Field(False, validation_alias=AliasChoices("coopEnabled", "coop_enabled"))
    coop_max_players: Optional[int] = Field(None, ge=2, le=8, validation_alias=AliasChoices("coopMaxPlayers", "coop_max_players"))
    coop_extra_player_price: Optional[float] = Field(None, ge=0, validation_alias=AliasChoices("coopExtraPlayerPrice", "coop_extra_player_price"))
    refresh_rate_hz: Optional[int] = Field(None, ge=24, le=1000, validation_alias=AliasChoices("refreshRateHz", "refresh_rate_hz"))
    fps_overrides: Optional[Dict[str, int]] = Field(None, validation_alias=AliasChoices("fpsOverrides", "fps_overrides"))

    model_config = ConfigDict(populate_by_name=True)


def _onboarding_extras(item, platform) -> dict:
    """Cabin, co-op, refresh-rate and FPS fields for a setup made at onboarding."""
    out: dict = {}
    is_room = bool(item.is_room) and platform == PlatformType.PC
    if is_room:
        out["is_room"] = True
    if is_room or item.coop_enabled:
        out["coop_enabled"] = True
        if item.coop_max_players:
            out["coop_max_players"] = item.coop_max_players
        if item.coop_extra_player_price is not None:
            out["coop_extra_player_price"] = item.coop_extra_player_price
    if item.refresh_rate_hz:
        out["refresh_rate_hz"] = item.refresh_rate_hz
    if item.fps_overrides:
        out["fps_overrides"] = {k: int(v) for k, v in item.fps_overrides.items() if 1 <= int(v) <= 1000}
    return out


class OnboardingSubmitRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    description: Optional[str] = None
    address_line1: str = Field(..., max_length=255)
    address_line2: Optional[str] = None
    city: str = Field(..., max_length=100)
    state: str = Field(..., max_length=100)
    pincode: str = Field(..., max_length=10)
    location_id: Optional[int] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    google_maps_url: Optional[str] = None
    phone_number: str = Field(..., max_length=20)
    email: Optional[str] = None
    opening_time: str = Field(..., pattern=r"^\d{2}:\d{2}:\d{2}$", description="Opening time in HH:MM:SS format (required)")

    @field_validator("city")
    @classmethod
    def _validate_city(cls, v: str) -> str:
        return validate_city(v)

    @field_validator("phone_number")
    @classmethod
    def _validate_phone_number(cls, v: str) -> str:
        # Mirrors the frontend's /^\+91[6-9]\d{9}$/ check (onboarding/page.tsx) —
        # the Field(max_length=20) above only bounded length, so the API
        # previously accepted any non-empty string as a "phone number".
        v = v.strip()
        if not re.match(r"^\+91[6-9]\d{9}$", v):
            raise ValueError("Please enter a valid Indian mobile number (+91 XXXXX XXXXX).")
        return v

    @field_validator("email")
    @classmethod
    def _validate_email(cls, v: Optional[str]) -> Optional[str]:
        # Mirrors the frontend's /^[^\s@]+@[^\s@]+\.[^\s@]+$/ check — email
        # stays optional, but when supplied it must actually look like one.
        if not v:
            return v
        v = v.strip()
        if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", v):
            raise ValueError("Please enter a valid email address.")
        return v

    @field_validator("google_maps_url")
    @classmethod
    def _validate_google_maps_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_google_maps_url(v)

    @field_validator("pincode")
    @classmethod
    def _validate_pincode(cls, v: str) -> str:
        return validate_pincode(v)

    closing_time: str = Field(..., pattern=r"^\d{2}:\d{2}:\d{2}$", description="Closing time in HH:MM:SS format (required, can be earlier than opening for overnight)")
    total_seats: int = Field(20, ge=1)
    amenities: List[str] = Field(default_factory=list)
    # Accepts both the legacy flat-URL shape (first-time submission from the
    # wizard) and the categorized {url, category} shape that GET
    # /onboarding/draft now returns (see _build the draft snapshot above) —
    # a resubmit sends the draft's photos array back untouched, so this must
    # accept both or every changes-requested resubmit 422s at the schema
    # boundary before _normalize_photos below ever runs.
    photos: List[Union[str, Dict[str, str]]] = Field(default_factory=list)
    # Menu photos, uploaded via the cafe-scoped menu-photos/presign endpoint
    # (Task 7) — a flat URL list, same shape as Cafe.menu_photos (menu
    # photos are already their own semantic category and don't carry a
    # `category` field the way `photos` does). Accepts both a plain string
    # and a {url: ...} dict for symmetry with `photos` above, in case a
    # future draft round-trip synthesizes the dict shape here too.
    menu_photos: List[Union[str, Dict[str, str]]] = Field(default_factory=list)
    supported_games: Dict[str, List[str]] = Field(default_factory=dict)
    business_pan: Optional[str] = None
    has_gst: bool = False
    gstin: Optional[str] = None
    legal_document_url: Optional[str] = None

    # --- Manual payout fields (Razorpay Route replacement) ---
    upi_vpa: str = Field(..., min_length=3, max_length=256)
    confirm_upi_vpa: str = Field(..., min_length=3, max_length=256)
    bank_account_number: Optional[str] = Field(None, min_length=8, max_length=18)
    confirm_bank_account_number: Optional[str] = None
    bank_ifsc: Optional[str] = None
    account_holder_name: Optional[str] = None
    bank_name: Optional[str] = Field(None, max_length=100)
    account_type: Optional[str] = None
    payment_qr_url: Optional[str] = Field(None, max_length=600)

    cancellation_policy: Optional[str] = None
    house_rules: List[str] = Field(default_factory=list)
    social_links: Dict[str, str] = Field(default_factory=dict)
    hardware_tiers: List[OnboardingHardwareTierItem] = Field(default_factory=list)

    @field_validator("upi_vpa")
    @classmethod
    def _validate_upi_vpa(cls, v: str) -> str:
        v = v.strip()
        if not re.match(r"^[\w.\-]{2,256}@[a-zA-Z]{2,64}$", v):
            raise ValueError("Enter a valid UPI ID (e.g. yourname@okhdfcbank).")
        return v

    @field_validator("business_pan")
    @classmethod
    def _validate_business_pan(cls, v: Optional[str]) -> Optional[str]:
        if not v:
            return v
        v = v.strip().upper()
        if not re.match(r"^[A-Z]{5}[0-9]{4}[A-Z]{1}$", v):
            raise ValueError("Business PAN must be a valid 10-character PAN (e.g. ABCDE1234F).")
        return v

    @field_validator("bank_account_number")
    @classmethod
    def _validate_bank_account_number(cls, v: Optional[str]) -> Optional[str]:
        # Mirrors the frontend's /^\d{8,18}$/ check (onboarding/page.tsx) —
        # the Field(min_length=8, max_length=18) above only bounded length,
        # so the API previously accepted a non-numeric "account number" that
        # the frontend would have rejected outright.
        if not v:
            return v
        v = v.strip()
        if not re.match(r"^\d{8,18}$", v):
            raise ValueError("Bank account number must be 8-18 digits.")
        return v

    @field_validator("account_holder_name")
    @classmethod
    def _validate_account_holder_name(cls, v: Optional[str]) -> Optional[str]:
        # Mirrors the frontend's "at least 2 characters" check.
        if not v:
            return v
        v = v.strip()
        if len(v) < 2:
            raise ValueError("Account holder name must be at least 2 characters.")
        return v

    @field_validator("bank_ifsc")
    @classmethod
    def _validate_bank_ifsc(cls, v: Optional[str]) -> Optional[str]:
        if not v:
            return v
        v = v.strip().upper()
        if not re.match(r"^[A-Z]{4}0[A-Z0-9]{6}$", v):
            raise ValueError("Bank IFSC must be a valid 11-character code (e.g. HDFC0000128).")
        return v

    @field_validator("gstin")
    @classmethod
    def _validate_gstin(cls, v: Optional[str]) -> Optional[str]:
        if not v:
            return v
        v = v.strip().upper()
        if not re.match(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$", v):
            raise ValueError("GSTIN must be a valid 15-character GSTIN (e.g. 29ABCDE1234F1Z5).")
        return v

    @model_validator(mode="after")
    def _validate_payout_and_gst(self) -> "OnboardingSubmitRequest":
        if self.upi_vpa.strip().lower() != self.confirm_upi_vpa.strip().lower():
            raise ValueError("UPI ID and confirmation do not match.")

        bank_fields_given = any([self.bank_account_number, self.bank_ifsc, self.account_holder_name])
        if bank_fields_given:
            missing = [
                name for name, val in [
                    ("bank account number", self.bank_account_number),
                    ("bank IFSC", self.bank_ifsc),
                    ("account holder name", self.account_holder_name),
                ] if not val
            ]
            if missing:
                raise ValueError(f"Bank fallback is incomplete — missing: {', '.join(missing)}.")
            if self.bank_account_number != self.confirm_bank_account_number:
                raise ValueError("Bank account number and confirmation do not match.")

        if self.has_gst and not self.gstin:
            raise ValueError("GSTIN is required when GST registration is indicated.")

        return self

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

router = APIRouter()

class ToggleEmergencyModeRequest(BaseModel):
    is_emergency_mode: Optional[bool] = Field(None, alias="isEmergencyMode")

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class ToggleBookingsPauseRequest(BaseModel):
    bookings_paused: Optional[bool] = Field(None, alias="bookingsPaused")

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

@router.get("/settings", status_code=status.HTTP_200_OK)
async def get_owner_settings(
    current_user: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    """Get owner café settings in one call."""
    stmt = select(Cafe).where(Cafe.owner_id == current_user.id).order_by(Cafe.created_at.desc())
    result = await db.execute(stmt)
    cafe = result.scalars().first()

    if not cafe:
        raise NotFoundException(message="Café not found", error_code="CAFE_NOT_FOUND")

    # Games are only configurable for platforms the café actually has an
    # active gaming tier for right now — same gate onboarding uses, and what
    # /cafes/{id}/details enforces on save. Sent here so Café Settings can
    # show the games section exactly when it's applicable, and automatically
    # pick it back up if a PC/console tier is added later.
    tier_repo = HardwareTierRepository(db)
    active_tiers = await tier_repo.get_by_cafe_id(cafe.id, active_only=True)
    gaming_platforms = sorted({
        t.platform.value for t in active_tiers if t.tier_type != TierType.ACTIVITY and t.platform
    })

    cafe_data = {
        "cafeId": str(cafe.id),
        "cafeName": cafe.name,
        "description": cafe.description,
        "isEmergencyMode": cafe.is_emergency_mode,
        "bookingsPaused": cafe.bookings_paused,
        "openingTime": str(cafe.opening_time) if cafe.opening_time else None,
        "closingTime": str(cafe.closing_time) if cafe.closing_time else None,
        "phoneNumber": cafe.phone_number,
        "addressLine1": cafe.address_line1,
        "city": cafe.city,
        "state": cafe.state,
        "pincode": cafe.pincode,
        "locationId": cafe.location_id,
        "amenities": cafe.amenities or [],
        "photos": cafe.photos or [],
        "menuPhotos": cafe.menu_photos or [],
        "latitude": cafe.latitude,
        "longitude": cafe.longitude,
        "googleMapsUrl": cafe.google_maps_url,
        "supportedGames": cafe.supported_games or {},
        "gamingPlatforms": gaming_platforms,
    }

    return {
        "success": True,
        "data": {
            "cafe": cafe_data
        },
        "cafe": cafe_data
    }

@router.patch("/cafe/emergency-mode", status_code=status.HTTP_200_OK)
async def toggle_emergency_mode(
    isEmergencyMode: Optional[bool] = Query(None),
    payload: Optional[ToggleEmergencyModeRequest] = Body(None),
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(Cafe).where(Cafe.owner_id == current_owner.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()
    if not cafe:
        raise NotFoundException("Café not found", error_code="CAFE_NOT_FOUND")

    target_val = isEmergencyMode
    if target_val is None and payload is not None:
        target_val = payload.is_emergency_mode
    if target_val is None:
        target_val = not cafe.is_emergency_mode

    cafe.is_emergency_mode = target_val
    await db.commit()
    await db.refresh(cafe)

    return {
        "success": True,
        "data": {
            "isEmergencyMode": cafe.is_emergency_mode
        },
        "isEmergencyMode": cafe.is_emergency_mode
    }

@router.get("/cafe/demand", status_code=status.HTTP_200_OK)
async def get_cafe_demand(
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    """Demand evidence for this owner's café: how many distinct people opened
    it, and how many asked to be told when booking opens.

    Both numbers are counted, never estimated -- they are quoted back to café
    owners as proof of real interest, and the first owner who catches an
    inflated figure invalidates the pitch for every other café.

    COUNT(DISTINCT session_id) rather than COUNT(*) so refreshes and revisits
    from one browser count as one person.
    """
    from app.models.analytics_event import AnalyticsEvent
    from app.repositories.waitlist_repository import WaitlistRepository

    stmt = select(Cafe).where(Cafe.owner_id == current_owner.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()
    if not cafe:
        raise NotFoundException("Café not found", error_code="CAFE_NOT_FOUND")

    cutoff = datetime.now(timezone.utc) - timedelta(days=30)
    views_stmt = select(func.count(func.distinct(AnalyticsEvent.session_id))).where(
        AnalyticsEvent.cafe_id == cafe.id,
        AnalyticsEvent.event_type == "venue_viewed",
        AnalyticsEvent.created_at > cutoff,
    )
    unique_views = (await db.execute(views_stmt)).scalar() or 0
    waitlist_count = await WaitlistRepository(db).count(cafe.id)

    return {
        "success": True,
        "data": {
            "uniqueViews30d": unique_views,
            "waitlistCount": waitlist_count,
            "isLeadListing": cafe.is_lead_listing,
        }
    }

@router.patch("/cafe/bookings-pause", status_code=status.HTTP_200_OK)
async def toggle_bookings_paused(
    bookingsPaused: Optional[bool] = Query(None),
    payload: Optional[ToggleBookingsPauseRequest] = Body(None),
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(Cafe).where(Cafe.owner_id == current_owner.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()
    if not cafe:
        raise NotFoundException("Café not found", error_code="CAFE_NOT_FOUND")

    target_val = bookingsPaused
    if target_val is None and payload is not None:
        target_val = payload.bookings_paused
    if target_val is None:
        target_val = not cafe.bookings_paused

    cafe.bookings_paused = target_val

    # This toggle previously only flipped the flag, leaving actual seat
    # capacity (cafe.bookable_stations and every tier's app_bookable_seats)
    # untouched. If seats had been zeroed earlier (e.g. the "None (0)"
    # preset), clicking Resume here flipped bookings_paused to False —
    # dashboard showed "Live" — while real capacity stayed at 0, so the
    # customer app kept showing "Bookings Paused / Walk-ins only" and the
    # dashboard showed "Seats Free Right Now: 0" despite being "resumed".
    # Mirror booking-controls' Mode 2 pause/resume capacity handling here,
    # respecting locked tiers the same way BUG #1's fix does.
    tier_repo = HardwareTierRepository(db)
    tiers = await tier_repo.get_by_cafe_id(cafe.id)
    total_cafe_seats = sum(t.total_seats for t in tiers) if tiers else (cafe.total_seats or 20)

    if target_val:
        cafe.bookable_stations = 0
        cafe.app_bookable_seats = 0
        for t in tiers:
            await tier_repo.update(t.id, {"app_bookable_seats": 0})
    elif cafe.bookable_stations == 0:
        cafe.bookable_stations = max(1, round(total_cafe_seats * 0.7)) if total_cafe_seats > 0 else 1
        cafe.app_bookable_seats = cafe.bookable_stations
        ratio = cafe.bookable_stations / total_cafe_seats if total_cafe_seats > 0 else 1.0
        for t in tiers:
            if t.app_bookable_seats_locked:
                continue
            scaled_seats = max(0, min(t.total_seats, round(t.total_seats * ratio)))
            if scaled_seats == 0 and ratio > 0 and t.total_seats >= 1:
                scaled_seats = 1
            await tier_repo.update(t.id, {"app_bookable_seats": scaled_seats})

    await db.commit()
    await db.refresh(cafe)

    return {
        "success": True,
        "data": {
            "bookingsPaused": cafe.bookings_paused,
            "bookableStations": cafe.bookable_stations
        },
        "bookingsPaused": cafe.bookings_paused
    }

@router.post("/cafe/pause-bookings", status_code=status.HTTP_200_OK)
async def pause_bookings(
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(Cafe).where(Cafe.owner_id == current_owner.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()
    if not cafe:
        raise NotFoundException("Café not found", error_code="CAFE_NOT_FOUND")

    cafe.bookings_paused = True
    await db.commit()
    await db.refresh(cafe)

    return {
        "success": True,
        "data": {
            "bookingsPaused": True
        },
        "bookingsPaused": True
    }

@router.post("/cafe/resume-bookings", status_code=status.HTTP_200_OK)
async def resume_bookings(
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(Cafe).where(Cafe.owner_id == current_owner.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()
    if not cafe:
        raise NotFoundException("Café not found", error_code="CAFE_NOT_FOUND")

    cafe.bookings_paused = False
    await db.commit()
    await db.refresh(cafe)

    return {
        "success": True,
        "data": {
            "bookingsPaused": False
        },
        "bookingsPaused": False
    }

@router.get("/status", status_code=status.HTTP_200_OK)
async def get_owner_status(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """Retrieve owner's café lifecycle status (prospective, draft, pending, verified, suspended)"""
    stmt = select(Cafe).where(Cafe.owner_id == current_user.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()

    if not cafe:
        from app.models.user_role import UserRoleMapping
        stmt_staff = select(Cafe).join(
            UserRoleMapping, UserRoleMapping.cafe_id == Cafe.id
        ).where(
            UserRoleMapping.user_id == current_user.id,
            UserRoleMapping.role == UserRole.STAFF
        ).order_by(Cafe.created_at.desc())
        res_staff = await db.execute(stmt_staff)
        cafe = res_staff.scalars().first()

    if not cafe:
        return {
            "success": True,
            "data": {
                "status": "prospective",
                "cafe": None,
                "role": current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
            }
        }

    status_str = cafe.verification_status.value if hasattr(cafe.verification_status, "value") else str(cafe.verification_status)

    tier_repo = HardwareTierRepository(db)
    tiers = await tier_repo.get_by_cafe_id(cafe.id)
    tiers_data = [
        {
            "id": str(t.id),
            "name": t.name,
            "totalSeats": t.total_seats,
            "appBookableSeats": t.app_bookable_seats,
            "pricePerHour": float(t.price_per_hour),
            "gpu": t.specs.get("gpu") if isinstance(t.specs, dict) else "Pod"
        }
        for t in tiers
    ]

    return {
        "success": True,
        "data": {
            "status": status_str,
            "cafe": {
                "id": str(cafe.id),
                "name": cafe.name,
                "slug": cafe.slug,
                "city": cafe.city,
                "verificationStatus": status_str,
                "rejectionReason": cafe.rejection_reason,
                "isActive": cafe.is_active,
                "isLeadListing": cafe.is_lead_listing,
                "bookableStations": cafe.bookable_stations,
                "appBookableSeats": cafe.app_bookable_seats,
                "totalSeats": cafe.total_seats or sum(t.total_seats for t in tiers),
                "tiers": tiers_data,
                "draftData": cafe.draft_data or {}
            },
            "role": current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
        }
    }

@router.get("/onboarding/draft", status_code=status.HTTP_200_OK)
async def get_onboarding_draft(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(Cafe).where(Cafe.owner_id == current_user.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()

    if not cafe:
        return {"success": True, "data": {"draft": {}, "cafeId": None}}

    if cafe.draft_data:
        return {"success": True, "data": {"draft": cafe.draft_data, "cafeId": str(cafe.id)}}

    if cafe.verification_status == VerificationStatus.DRAFT:
        # A brand-new café that hasn't gone through a full submission yet
        # and has no in-progress draft either — nothing to prefill.
        return {"success": True, "data": {"draft": {}, "cafeId": str(cafe.id)}}

    # The café was fully submitted at least once, which unconditionally
    # clears draft_data (see the submit handler) — reconstruct an
    # OnboardingState-shaped snapshot from the live Cafe + HardwareTier rows
    # instead of returning nothing, so re-entering the wizard (e.g. from a
    # CHANGES_REQUESTED café) doesn't start blank.
    tier_repo = HardwareTierRepository(db)
    tiers = await tier_repo.get_by_cafe_id(cafe.id)

    # UPI/bank details live on OwnerPayoutAccount, not Cafe, so they need
    # their own fetch here. The full (unencrypted) bank account number is
    # never reconstructed: only a masked display value is safe to send back
    # over the API, so the owner must re-enter it in full to change it.
    payout_repo = OwnerPayoutRepository(db)
    payout_account = await payout_repo.get_by_owner_id(cafe.owner_id)

    snapshot = {
        "name": cafe.name,
        "description": cafe.description or "",
        "addressLine1": cafe.address_line1,
        "addressLine2": cafe.address_line2 or "",
        "city": cafe.city,
        "state": cafe.state,
        "pincode": cafe.pincode,
        "latitude": float(cafe.latitude) if cafe.latitude is not None else None,
        "longitude": float(cafe.longitude) if cafe.longitude is not None else None,
        "googleMapsUrl": cafe.google_maps_url or "",
        "phoneNumber": cafe.phone_number,
        "email": cafe.email or "",
        "businessPan": cafe.business_pan or "",
        "hasGst": bool(cafe.gstin),
        "gstin": cafe.gstin or "",
        "legalDocumentUrl": cafe.legal_document_url or "",
        "openingTime": str(cafe.opening_time)[:5] if cafe.opening_time else "09:00",
        "closingTime": str(cafe.closing_time)[:5] if cafe.closing_time else "23:00",
        "amenities": cafe.amenities or [],
        "photos": cafe.photos or [],
        "menuPhotos": cafe.menu_photos or [],
        "supportedGames": cafe.supported_games or {},
        "cancellationPolicy": cafe.cancellation_policy or "",
        "houseRules": cafe.house_rules or [],
        "instagram": (cafe.social_links or {}).get("instagram", ""),
        "discord": (cafe.social_links or {}).get("discord", ""),
        "hardwareTiers": [
            {
                "id": str(t.id),
                "platform": t.platform.value if t.platform else "other",
                "model": t.model or "",
                "totalSeats": t.total_seats,
                "appBookableSeats": t.app_bookable_seats,
                "pricePerHour": float(t.price_per_hour),
                "tierType": t.tier_type,
                "activityKind": t.activity_kind,
                "taxonomyKey": t.taxonomy_key,
                "attributes": t.attributes or {},
            }
            for t in tiers
        ],
    }
    if payout_account:
        snapshot["upiVpa"] = payout_account.upi_vpa or ""
        snapshot["paymentQrUrl"] = payout_account.payment_qr_url or ""
        snapshot["confirmUpiVpa"] = payout_account.upi_vpa or ""
        snapshot["accountHolderName"] = payout_account.account_holder_name or ""
        snapshot["bankIfsc"] = payout_account.bank_ifsc or ""
        snapshot["bankAccountNumberMasked"] = payout_account.bank_account_number_masked or ""
    return {"success": True, "data": {"draft": snapshot, "cafeId": str(cafe.id)}}

@router.post("/onboarding/draft", status_code=status.HTTP_200_OK)
async def save_onboarding_draft(
    payload: OnboardingDraftSaveRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(Cafe).where(Cafe.owner_id == current_user.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()

    # The `step` field round-trips through GET /onboarding/draft as part of
    # this same JSON blob (draft_data has no dedicated `step` column) — it
    # was previously accepted here but discarded, so a reload always landed
    # back on Step 1 even though the filled-in field data survived.
    draft_data = {**payload.draft_data, "step": payload.step}

    if not cafe:
        # Create a draft cafe record
        draft_name = payload.draft_data.get("name") or f"{current_user.full_name}'s Café"
        cafe = Cafe(
            owner_id=current_user.id,
            name=draft_name,
            address_line1=payload.draft_data.get("addressLine1") or "Pending Setup",
            city=payload.draft_data.get("city") or "Bengaluru",
            state=payload.draft_data.get("state") or "Karnataka",
            pincode=payload.draft_data.get("pincode") or "560001",
            phone_number=payload.draft_data.get("phoneNumber") or current_user.phone_number or "+910000000000",
            email=payload.draft_data.get("email") or current_user.email,
            verification_status=VerificationStatus.DRAFT,
            draft_data=draft_data,
            is_active=False
        )
        db.add(cafe)

        # Grant CAFE_OWNER as soon as a draft café exists, not only at final
        # submit — photo upload (presign endpoints) requires this role, and
        # the onboarding wizard's own copy tells the owner they can upload
        # venue/menu photos as soon as their café is created. Without this,
        # every upload attempt made before final submit 403'd, and — since
        # nothing else prompted the owner to upload again post-approval —
        # admin's verification queue had no real photos to review.
        from app.models.user_role import UserRoleMapping
        import uuid as _uuid
        stmt_check_owner = select(UserRoleMapping).where(
            UserRoleMapping.user_id == current_user.id,
            UserRoleMapping.role == UserRole.CAFE_OWNER
        )
        res_owner = await db.execute(stmt_check_owner)
        if not res_owner.scalars().first():
            db.add(UserRoleMapping(
                id=_uuid.uuid4(),
                user_id=current_user.id,
                role=UserRole.CAFE_OWNER,
                cafe_id=None
            ))
    else:
        cafe.draft_data = draft_data
        if payload.draft_data.get("name"):
            cafe.name = payload.draft_data.get("name")

    await db.commit()
    await db.refresh(cafe)

    return {
        "success": True,
        "data": {
            "saved": True,
            "cafeId": str(cafe.id)
        }
    }

def _normalize_photos(value):
    """The onboarding wizard still POSTs `photos` as a flat list of URL
    strings (OnboardingSubmitRequest.photos: List[str]), but Cafe.photos is
    now stored as [{url, category}] (see migration 032 and this task's
    schema change). Normalize at the write boundary so onboarding-submitted
    cafés end up in the same shape as everywhere else and don't fail
    CafeBase/CafeResponse validation on the next read. Every entry defaults
    to 'exterior' — reasonable for test data (see spec), not a claim of
    accuracy. A list already made of {url, category} dicts (a
    forward-compatible client) passes through unchanged. Mirrors
    migrations/versions/032_changes_requested_and_photo_categories.py's
    _backfill_photos."""
    if not value:
        return []
    return [p if isinstance(p, dict) else {"url": p, "category": "exterior"} for p in value]


def _normalize_menu_photos(value):
    """Cafe.menu_photos is stored as a flat list of URL strings (see
    presign_menu_photo_upload's own comment: menu photos are already their
    own semantic category and don't get a category field like `photos`
    does). Normalize dict entries (e.g. a future {url, ...} draft
    round-trip) down to their url string; plain strings pass through."""
    if not value:
        return []
    return [p if isinstance(p, str) else p.get("url", "") for p in value]


@router.post("/onboarding/submit", status_code=status.HTTP_200_OK)
async def submit_onboarding_application(
    payload: OnboardingSubmitRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    from app.models.user_role import UserRoleMapping
    import uuid
    
    stmt_check_gamer = select(UserRoleMapping).where(
        UserRoleMapping.user_id == current_user.id,
        UserRoleMapping.role == UserRole.GAMER,
        UserRoleMapping.cafe_id.is_(None)
    )
    res_gamer = await db.execute(stmt_check_gamer)
    if not res_gamer.scalars().first():
        db.add(UserRoleMapping(
            id=uuid.uuid4(),
            user_id=current_user.id,
            role=UserRole.GAMER,
            cafe_id=None
        ))

    # Also grant CAFE_OWNER role
    stmt_check_owner = select(UserRoleMapping).where(
        UserRoleMapping.user_id == current_user.id,
        UserRoleMapping.role == UserRole.CAFE_OWNER
    )
    res_owner = await db.execute(stmt_check_owner)
    if not res_owner.scalars().first():
        db.add(UserRoleMapping(
            id=uuid.uuid4(),
            user_id=current_user.id,
            role=UserRole.CAFE_OWNER,
            cafe_id=None
        ))
    
    current_user.role = UserRole.CAFE_OWNER

    stmt = select(Cafe).where(Cafe.owner_id == current_user.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()

    if payload.location_id is not None:
        loc_stmt = select(Location).where(Location.id == payload.location_id)
        location = (await db.execute(loc_stmt)).scalars().first()
        if location and location.pincode and location.pincode != payload.pincode:
            raise ValidationException(
                message=(
                    f"Pincode {payload.pincode} doesn't match {location.name}'s pincode on file "
                    f"({location.pincode}). Please double-check your pincode."
                ),
                error_code="PINCODE_MISMATCH",
            )

    parts = payload.opening_time.split(":")
    opening_time_obj = time(hour=int(parts[0]), minute=int(parts[1]))
    
    parts = payload.closing_time.split(":")
    closing_time_obj = time(hour=int(parts[0]), minute=int(parts[1]))
    
    if not cafe:
        cafe = Cafe(
            owner_id=current_user.id,
            name=payload.name,
            description=payload.description,
            address_line1=payload.address_line1,
            address_line2=payload.address_line2,
            city=payload.city,
            state=payload.state,
            pincode=payload.pincode,
            location_id=payload.location_id,
            latitude=payload.latitude,
            longitude=payload.longitude,
            google_maps_url=payload.google_maps_url,
            phone_number=payload.phone_number or current_user.phone_number or "+919876543210",
            email=payload.email or current_user.email,
            opening_time=opening_time_obj,
            closing_time=closing_time_obj,
            total_seats=payload.total_seats,
            amenities=payload.amenities,
            photos=_normalize_photos(payload.photos),
            menu_photos=_normalize_menu_photos(payload.menu_photos),
            supported_games=payload.supported_games,
            business_pan=payload.business_pan,
            gstin=payload.gstin,
            legal_document_url=payload.legal_document_url,
            cancellation_policy=payload.cancellation_policy,
            house_rules=payload.house_rules,
            social_links=payload.social_links,
            verification_status=VerificationStatus.PENDING,
            draft_data={},
            is_active=True
        )
        db.add(cafe)
    else:
        cafe.name = payload.name
        cafe.description = payload.description
        cafe.address_line1 = payload.address_line1
        cafe.address_line2 = payload.address_line2
        cafe.city = payload.city
        cafe.state = payload.state
        cafe.pincode = payload.pincode
        if payload.location_id: cafe.location_id = payload.location_id
        if payload.latitude: cafe.latitude = payload.latitude
        if payload.longitude: cafe.longitude = payload.longitude
        if payload.google_maps_url: cafe.google_maps_url = payload.google_maps_url
        cafe.phone_number = payload.phone_number
        cafe.email = payload.email
        cafe.opening_time = opening_time_obj
        cafe.closing_time = closing_time_obj
        cafe.total_seats = payload.total_seats
        cafe.amenities = payload.amenities
        cafe.photos = _normalize_photos(payload.photos)
        cafe.menu_photos = _normalize_menu_photos(payload.menu_photos)
        cafe.supported_games = payload.supported_games
        cafe.business_pan = payload.business_pan
        cafe.gstin = payload.gstin
        cafe.legal_document_url = payload.legal_document_url
        cafe.cancellation_policy = payload.cancellation_policy
        cafe.house_rules = payload.house_rules
        cafe.social_links = payload.social_links
        cafe.verification_status = VerificationStatus.PENDING
        cafe.draft_data = {}
        cafe.is_active = True

    await db.flush()

    # Save Owner Payout Account (UPI + optional bank fallback). upi_vpa is
    # required by OnboardingSubmitRequest, so this always runs.
    payout_repo = OwnerPayoutRepository(db)
    await payout_repo.upsert_payout_details(
        owner_id=current_user.id,
        upi_vpa=payload.upi_vpa,
        bank_account_number=payload.bank_account_number,
        bank_ifsc=payload.bank_ifsc,
        account_holder_name=payload.account_holder_name,
        bank_name=payload.bank_name,
        account_type=payload.account_type,
        business_pan=payload.business_pan,
        default_holder_name=current_user.full_name,
    )
    if payload.payment_qr_url:
        from app.services.storage_service import key_from_url
        qr_key = key_from_url(payload.payment_qr_url)
        if qr_key and qr_key.startswith(f"cafes/{current_user.id}/"):
            (await payout_repo.get_by_owner_id(current_user.id)).payment_qr_url = payload.payment_qr_url

    # Create Hardware Tiers if provided
    if payload.hardware_tiers:
        tier_repo = HardwareTierRepository(db)
        unit_repo = HardwareTierUnitRepository(db)
        await tier_repo.deactivate_all_for_cafe(cafe.id)
        for tier_item in payload.hardware_tiers:
            tot = int(tier_item.total_seats or 10)
            app_b = int(tier_item.app_bookable_seats if tier_item.app_bookable_seats is not None else max(1, int(tot * 0.25)))
            price = float(tier_item.hourly_rate or 100)

            # Activity tiers (Snooker, Air Hockey, etc.) never carry a real
            # platform/model — they used to fall through to the "else"
            # branch below and get created as platform=None GAMING tiers
            # indistinguishable from a legacy PC tier, silently losing which
            # activity they were (see HardwareTierService.add_hardware_tier,
            # the canonical /cafes/{id}/tiers path, for the shape this
            # mirrors).
            try:
                tx_key = taxonomy.validate_key(tier_item.taxonomy_key)
                tx_attrs = taxonomy.validate_attributes(tx_key, tier_item.attributes)
            except ValueError:
                tx_key, tx_attrs = None, {}

            if tier_item.tier_type == "activity":
                name = (tier_item.activity_kind or tier_item.name or "Activity").strip() or "Activity"
                created = await tier_repo.create({
                    "cafe_id": cafe.id,
                    "name": name,
                    "specs": {},
                    "price_per_hour": price,
                    "total_seats": tot,
                    "app_bookable_seats": app_b,
                    "active_seats_count": tot,
                    "preset_category": tier_item.preset_category,
                    "platform": None,
                    "model": None,
                    "tier_type": TierType.ACTIVITY,
                    "activity_kind": tier_item.activity_kind,
                    "taxonomy_key": tx_key,
                    "attributes": tx_attrs,
                    "is_active": True
                })
                if tier_item.individual_units:
                    await unit_repo.sync_units_to_quantity(created.id, created.total_seats, created.activity_kind or created.name or "Unit")
                continue

            raw_platform = tier_item.platform
            model = tier_item.model
            try:
                platform = PlatformType(raw_platform) if raw_platform else None
                if platform is not None:
                    derived_specs, suggested_name = derive_tier_display(platform, model, tier_item.is_custom_model)
                    specs = derived_specs
                    # An explicitly-supplied, non-blank name must survive —
                    # the derived name only fills in when none was given (or
                    # it was blank). See I7.
                    explicit_name = tier_item.name.strip() if tier_item.name else ""
                    name = explicit_name or suggested_name
                else:
                    # Legacy shape (pre-Platform V2 clients): free-text gpu/cpu.
                    gpu_str = tier_item.gpu or "NVIDIA RTX 4060 / 16GB"
                    specs = {"gpu": gpu_str, "ram": "16GB"}
                    name = tier_item.name or "Standard Pod"
            except ValueError as e:
                raise ValidationException(message=str(e), error_code="INVALID_PLATFORM_MODEL")

            await tier_repo.create({
                "cafe_id": cafe.id,
                "name": name,
                "specs": specs,
                "price_per_hour": price,
                "total_seats": tot,
                "app_bookable_seats": app_b,
                "active_seats_count": tot,
                "preset_category": tier_item.preset_category,
                "platform": platform,
                "model": model,
                "taxonomy_key": tx_key or taxonomy.classify_gaming_tier(name, platform.value if platform else None),
                "attributes": tx_attrs,
                **_onboarding_extras(tier_item, platform),
                "is_active": True
            })

    await db.commit()
    await db.refresh(cafe)
    await alert_admins(db, "New café application", f"{cafe.name} is waiting for verification.", "/admin/joining")

    return {
        "success": True,
        "data": {
            "cafeId": str(cafe.id),
            "status": "pending"
        }
    }

@router.get("/dashboard", status_code=status.HTTP_200_OK)
async def get_owner_dashboard(
    current_owner: User = Depends(require_staff_or_owner),
    db: AsyncSession = Depends(get_db)
):
    booking_repo = BookingRepository(db)
    cafe_repo = CafeRepository(db)
    service = OwnerService(booking_repo, cafe_repo)
    result = await service.get_dashboard_stats(owner_id=current_owner.id)
    return {
        "success": True,
        "data": result
    }

@router.get("/bookings", status_code=status.HTTP_200_OK)
async def get_owner_bookings(
    cafeId: Optional[UUID] = Query(None, alias="cafeId"),
    status: Optional[str] = Query(None),
    date: Optional[date] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    current_user: User = Depends(require_staff_or_owner),
    db: AsyncSession = Depends(get_db)
):
    booking_repo = BookingRepository(db)
    cafe_repo = CafeRepository(db)
    service = OwnerService(booking_repo, cafe_repo)
    result = await service.get_owner_bookings(
        owner_id=current_user.id,
        cafe_id=cafeId,
        status_filter=status,
        date_filter=date,
        page=page,
        limit=limit
    )
    return {
        "success": True,
        "data": result
    }

@router.get("/upcoming-bookings-count", status_code=status.HTTP_200_OK)
async def get_upcoming_bookings_count(
    current_user: User = Depends(require_staff_or_owner),
    db: AsyncSession = Depends(get_db),
):
    """Paid bookings still waiting for their check-in time, for the owner's
    bottom-nav and bell badges. A booking leaves the count the moment its start
    time passes (or it is checked in or cancelled), so the number shrinks on its own."""
    cafe_repo = CafeRepository(db)
    role_val = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
    cafe_ids: list = []
    if role_val in ("cafe_owner", "owner"):
        cafe_ids = [c.id for c in await cafe_repo.get_by_owner_id(current_user.id)]
    else:
        cafe = await _resolve_owner_cafe(current_user, db)
        if cafe:
            cafe_ids = [cafe.id]
    if not cafe_ids:
        return {"success": True, "data": {"count": 0}}

    now_ist = datetime.now(IST)
    today, now_t = now_ist.date(), now_ist.time().replace(tzinfo=None)
    count = (await db.execute(
        select(func.count()).select_from(Booking).where(
            Booking.cafe_id.in_(cafe_ids),
            Booking.status == BookingStatus.CONFIRMED,
            (Booking.session_date > today) | ((Booking.session_date == today) & (Booking.start_time > now_t)),
        )
    )).scalar_one()
    return {"success": True, "data": {"count": int(count)}}


@router.patch("/bookings/{booking_id}/status", status_code=status.HTTP_200_OK)
async def update_booking_status(
    booking_id: UUID,
    payload: OwnerStatusUpdateRequest,
    current_user: User = Depends(require_staff_or_owner),
    db: AsyncSession = Depends(get_db)
):
    booking_repo = BookingRepository(db)
    cafe_repo = CafeRepository(db)
    service = OwnerService(booking_repo, cafe_repo)
    result = await service.update_booking_status(
        booking_id=booking_id,
        current_user=current_user,
        new_status=payload.status
    )
    return {
        "success": True,
        "data": {
            "booking": result
        }
    }

@router.post("/bookings/{booking_id}/checkin", status_code=status.HTTP_200_OK)
async def checkin_booking(
    booking_id: UUID,
    payload: CheckinRequest = Body(default_factory=CheckinRequest),
    current_user: User = Depends(require_staff_or_owner),
    db: AsyncSession = Depends(get_db)
):
    booking_repo = BookingRepository(db)
    cafe_repo = CafeRepository(db)
    service = OwnerService(booking_repo, cafe_repo)
    result = await service.checkin_booking(
        booking_id=booking_id,
        current_user=current_user,
        checkin_method=payload.method
    )
    return {
        "success": True,
        "data": {
            "booking": result
        }
    }

@router.post("/bookings/validate-qr", status_code=status.HTTP_200_OK)
async def validate_qr_code(
    payload: ValidateQRRequest,
    current_user: User = Depends(require_staff_or_owner),
    db: AsyncSession = Depends(get_db)
):
    import urllib.parse
    qr_data = payload.qr_data.strip()
    booking_id_str = None
    ref_str = None

    if "khelo://" in qr_data or "?" in qr_data:
        parsed = urllib.parse.urlparse(qr_data)
        params = urllib.parse.parse_qs(parsed.query)
        if "id" in params and params["id"]:
            booking_id_str = params["id"][0]
        if "ref" in params and params["ref"]:
            ref_str = params["ref"][0]
    else:
        if len(qr_data) == 36 and "-" in qr_data:
            booking_id_str = qr_data
        else:
            ref_str = qr_data

    booking_repo = BookingRepository(db)
    booking = None
    if booking_id_str:
        try:
            booking = await booking_repo.get_by_id(UUID(booking_id_str))
        except Exception:
            booking = None

    if not booking and ref_str:
        booking = await booking_repo.get_by_reference(ref_str)

    if not booking:
        return {
            "success": True,
            "data": {
                "valid": False,
                "alreadyCheckedIn": False,
                "message": "Booking not found or invalid QR code"
            }
        }

    cafe_repo = CafeRepository(db)
    service = OwnerService(booking_repo, cafe_repo)
    await service._validate_user_cafe_access(current_user, booking.cafe_id)

    user_repo = UserRepository(db)
    tier_repo = HardwareTierRepository(db)
    gamer = await user_repo.get_by_id(booking.gamer_id)
    tier = await tier_repo.get_by_id(booking.hardware_tier_id)

    already_checked_in = booking.status in (BookingStatus.CHECKED_IN, BookingStatus.ACTIVE, BookingStatus.COMPLETED)

    checked_in_by_name = None
    if booking.checked_in_by:
        staff_user = await user_repo.get_by_id(booking.checked_in_by)
        if staff_user:
            checked_in_by_name = staff_user.full_name

    return {
        "success": True,
        "data": {
            "valid": True,
            "alreadyCheckedIn": already_checked_in,
            "checkedInByName": checked_in_by_name,
            "checkedInAt": booking.checked_in_at.isoformat() if booking.checked_in_at else None,
            "booking": {
                "id": str(booking.id),
                "bookingReference": booking.booking_reference,
                "gamerName": gamer.full_name if gamer else "Gamer",
                "gamerEmail": gamer.email if gamer else None,
                "gamerPhone": gamer.phone_number if gamer else None,
                "tierName": tier.name if tier else "Setup",
                "sessionDate": booking.session_date.isoformat(),
                "startTime": booking.start_time.strftime("%H:%M"),
                "endTime": booking.end_time.strftime("%H:%M"),
                "durationHours": float(booking.duration_hours),
                "seatsCount": booking.seats_count,
                "playersCount": booking.players_count or booking.seats_count,
                "isRoom": bool(getattr(tier, "is_room", False)) if tier else False,
                "totalAmount": float(booking.total_amount),
                "gatewayFee": float(booking.gateway_fee),
                "convenienceFee": float(booking.convenience_fee),
                "kheloDiscount": float(booking.khelo_discount or 0),
                "status": booking.status.value,
            }
        }
    }

@router.get("/bookings/search-checkin", status_code=status.HTTP_200_OK)
async def search_checkin_candidates(
    q: str = Query(..., min_length=2, max_length=100),
    current_user: User = Depends(require_staff_or_owner),
    db: AsyncSession = Depends(get_db)
):
    """Manual scanner fallback: find today's booking by the customer's name
    or phone number when the QR pass can't be scanned and they don't have
    their booking reference handy. Scoped to the caller's own café and to
    today only — never a global lookup."""
    cafe_repo = CafeRepository(db)
    cafe = None

    # Resolved from UserRoleMapping, not the legacy users.role column — that
    # column can be stale relative to actually-granted roles and using it here
    # made a legitimate owner/staff account with a mismatched role value search
    # nothing (silent empty results) instead of their real café.
    owned_cafes = await cafe_repo.get_by_owner_id(current_user.id)
    if owned_cafes:
        cafe = owned_cafes[0]
    else:
        from app.models.user_role import UserRoleMapping
        stmt = select(UserRoleMapping).where(
            UserRoleMapping.user_id == current_user.id,
            UserRoleMapping.role == UserRole.STAFF
        )
        res = await db.execute(stmt)
        mapping = res.scalars().first()
        if mapping and mapping.cafe_id:
            cafe = await cafe_repo.get_by_id(mapping.cafe_id)

    if not cafe:
        return {"success": True, "data": {"results": []}}

    booking_repo = BookingRepository(db)
    today = datetime.now(IST).date()
    matches = await booking_repo.search_checkin_candidates(cafe.id, q, today)

    room_ids = await booking_repo.room_tier_ids([b.hardware_tier_id for b, *_ in matches])
    results = [
        {
            "id": str(booking.id),
            "bookingReference": booking.booking_reference,
            "gamerName": gamer_name or "Customer",
            "gamerPhone": gamer_phone,
            "startTime": booking.start_time.strftime("%H:%M"),
            "endTime": booking.end_time.strftime("%H:%M"),
            "seatsCount": booking.seats_count,
            "playersCount": booking.players_count or booking.seats_count,
            "isRoom": booking.hardware_tier_id in room_ids,
            "status": booking.status.value,
        }
        for booking, gamer_name, gamer_phone in matches
    ]

    return {"success": True, "data": {"results": results}}

@router.get("/occupancy", status_code=status.HTTP_200_OK)
async def get_owner_occupancy(
    current_user: User = Depends(require_staff_or_owner),
    db: AsyncSession = Depends(get_db)
):
    cafe_repo = CafeRepository(db)
    tier_repo = HardwareTierRepository(db)

    role_val = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
    cafe = None

    if role_val in ("cafe_owner", "owner"):
        cafes = await cafe_repo.get_by_owner_id(current_user.id)
        if cafes:
            cafe = cafes[0]
    elif role_val == "staff":
        from app.models.user_role import UserRoleMapping
        stmt = select(UserRoleMapping).where(
            UserRoleMapping.user_id == current_user.id,
            UserRoleMapping.role == UserRole.STAFF
        )
        res = await db.execute(stmt)
        mapping = res.scalars().first()
        if mapping and mapping.cafe_id:
            cafe = await cafe_repo.get_by_id(mapping.cafe_id)

    if not cafe:
        return {"success": True, "data": {"tiers": []}}

    tiers = await tier_repo.get_by_cafe_id(cafe.id)
    today = datetime.now(IST).date()

    stmt = select(Booking.hardware_tier_id, func.sum(Booking.seats_count)).where(
        Booking.cafe_id == cafe.id,
        Booking.session_date == today,
        Booking.status.in_([BookingStatus.CHECKED_IN, BookingStatus.ACTIVE])
    ).group_by(Booking.hardware_tier_id)

    res = await db.execute(stmt)
    occupancy_counts = dict(res.all())

    tiers_data = []
    for tier in tiers:
        occupied = int(occupancy_counts.get(tier.id, 0) or 0)
        total = tier.total_seats
        pct = round((occupied / total) * 100, 1) if total > 0 else 0.0
        tiers_data.append({
            "tierId": str(tier.id),
            "tierName": tier.name,
            "totalSeats": total,
            "appBookableSeats": tier.app_bookable_seats,
            "occupiedSeats": occupied,
            "occupancyPercent": pct,
            "pricePerHour": float(tier.price_per_hour)
        })

    return {
        "success": True,
        "data": {
            "tiers": tiers_data
        }
    }

async def _resolve_owner_cafe(current_user: User, db: AsyncSession) -> Optional[Cafe]:
    """Owner -> their café; staff -> the café they're mapped to. Shared by the
    live-capacity endpoints below (occupancy uses its own inline copy of this
    for now — not touched here to keep this change scoped)."""
    cafe_repo = CafeRepository(db)
    role_val = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)

    if role_val in ("cafe_owner", "owner"):
        cafes = await cafe_repo.get_by_owner_id(current_user.id)
        return cafes[0] if cafes else None
    elif role_val == "staff":
        from app.models.user_role import UserRoleMapping
        stmt = select(UserRoleMapping).where(
            UserRoleMapping.user_id == current_user.id,
            UserRoleMapping.role == UserRole.STAFF
        )
        res = await db.execute(stmt)
        mapping = res.scalars().first()
        if mapping and mapping.cafe_id:
            return await cafe_repo.get_by_id(mapping.cafe_id)
    return None

@router.get("/availability-timeline", status_code=status.HTTP_200_OK)
async def get_owner_availability_timeline(
    session_date: Optional[str] = Query(None, alias="date"),
    tier_id: Optional[str] = Query(None, alias="tierId"),
    current_user: User = Depends(require_staff_or_owner),
    db: AsyncSession = Depends(get_db)
):
    """Live-capacity view for the owner Availability screen: per-tier totals
    for 'right now', an hourly capacity timeline for the selected date/tier,
    and the real bookings behind the selected tier/date (the drill-down —
    there is no per-seat identity in the schema, so this lists bookings
    rather than fabricating individual station labels)."""
    cafe = await _resolve_owner_cafe(current_user, db)
    if not cafe:
        return {"success": True, "data": {"tiers": [], "date": None, "selectedTierId": None, "now": None, "timeline": [], "bookings": []}}

    tier_repo = HardwareTierRepository(db)
    tiers = await tier_repo.get_by_cafe_id(cafe.id)
    tiers = [t for t in tiers if t.is_active]

    # "Blocked" = machines the owner marked broken by name. The old stepper
    # (total - active_seats_count) never stopped customers booking, so it is no
    # longer what this number means.
    units_by_tier = await HardwareTierUnitRepository(db).list_by_tier_ids([t.id for t in tiers])

    def _broken(tier_id) -> int:
        return sum(1 for u in units_by_tier.get(tier_id, []) if u.status == "maintenance")

    tiers_summary = [
        {
            "id": str(t.id),
            "name": t.name,
            "tierType": t.tier_type,
            "platform": t.platform.value if t.platform else None,
            "model": t.model,
            "totalSeats": t.total_seats,
            "activeSeatsCount": t.active_seats_count,
            "blockedSeats": min(t.total_seats, _broken(t.id)),
            "appBookableSeats": t.app_bookable_seats,
            "pricePerHour": float(t.price_per_hour),
            "isRoom": bool(getattr(t, "is_room", False)),
        }
        for t in tiers
    ]

    # Launch drops show up as one more button next to the setups, drawn with the same grid.
    from app.models.drop import Drop
    from app.services import drop_service as dsvc
    live_drops = (await db.execute(
        select(Drop).where(Drop.cafe_id == cafe.id, Drop.status == "live").order_by(Drop.created_at)
    )).scalars().all()
    for d in live_drops:
        seats = d.daily_seats or 1
        tiers_summary.append({
            "id": f"drop-{d.id}", "name": d.title, "platform": None, "model": "launch drop",
            "totalSeats": seats, "activeSeatsCount": seats, "blockedSeats": 0, "appBookableSeats": seats,
            "pricePerHour": float(d.price_per_hour),
            "startsOn": d.starts_on.isoformat() if d.starts_on else None,
            "endsOn": d.ends_on.isoformat() if d.ends_on else None,
            "playsOn": next((t.model or t.name for t in tiers if t.id == d.hardware_tier_id), None),
        })

    if not tiers and not live_drops:
        return {"success": True, "data": {"cafeId": str(cafe.id), "tiers": [], "date": None, "selectedTierId": None, "now": None, "timeline": [], "bookings": []}}

    try:
        parsed_date = datetime.strptime(session_date, "%Y-%m-%d").date() if session_date else datetime.now(IST).date()
    except ValueError:
        parsed_date = datetime.now(IST).date()

    wanted_drop = next((d for d in live_drops if tier_id == f"drop-{d.id}"), None)
    if wanted_drop is None and not tiers:
        wanted_drop = live_drops[0]
    if wanted_drop is not None:
        timeline, bookings, now_stats = await dsvc.owner_day_grid(db, wanted_drop, parsed_date)
        return {"success": True, "data": {
            "cafeId": str(cafe.id), "tiers": tiers_summary, "date": parsed_date.isoformat(),
            "selectedTierId": f"drop-{wanted_drop.id}", "now": now_stats, "timeline": timeline, "bookings": bookings,
        }}

    selected_tier = next((t for t in tiers if str(t.id) == str(tier_id)), None) if tier_id else tiers[0]
    if not selected_tier:
        selected_tier = tiers[0]

    stmt = select(Booking.start_time, Booking.end_time, Booking.seats_count, Booking.status).where(
        Booking.hardware_tier_id == selected_tier.id,
        Booking.session_date == parsed_date,
        Booking.status.in_([
            BookingStatus.PENDING_PAYMENT,
            BookingStatus.CONFIRMED,
            BookingStatus.CHECKED_IN,
            BookingStatus.ACTIVE,
        ]),
    )
    res = await db.execute(stmt)
    real_rows = list(res.all())
    # Seats kept for a launch drop on this rig count as taken during its hours.
    dedicated = await dsvc.dedicated_windows(db, selected_tier.id, parsed_date)
    rows = real_rows + [(time(ds // 60, ds % 60), time(min(de, 1439) // 60, min(de, 1439) % 60), n, BookingStatus.CONFIRMED) for ds, de, n, _t in dedicated]

    total_seats = selected_tier.total_seats
    blocked_seats = min(total_seats, await HardwareTierUnitRepository(db).count_in_maintenance(selected_tier.id))

    def overlap_seats(window_start: time, window_end: time, statuses: set) -> int:
        count = 0
        for start_t, end_t, seats, st in rows:
            if st not in statuses:
                continue
            if start_t < window_end and end_t > window_start:
                count += seats or 1
        return count

    booked_statuses = {BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN, BookingStatus.ACTIVE}
    pending_statuses = {BookingStatus.PENDING_PAYMENT}

    open_time = cafe.opening_time or time(9, 0)
    close_time = cafe.closing_time or time(23, 0)
    if close_time <= open_time:
        open_time, close_time = time(9, 0), time(23, 0)

    timeline = []
    hour = open_time.hour
    while hour < close_time.hour:
        slot_start = time(hour, 0)
        slot_end = time(min(hour + 1, 23), 59, 59) if hour + 1 >= 24 else time(hour + 1, 0)
        booked = overlap_seats(slot_start, slot_end, booked_statuses)
        pending = overlap_seats(slot_start, slot_end, pending_statuses)
        available = max(0, total_seats - blocked_seats - booked - pending)
        timeline.append({
            "label": f"{hour % 24:02d}:00",
            "startTime": slot_start.strftime("%H:%M"),
            "endTime": slot_end.strftime("%H:%M"),
            "available": available,
            "booked": booked,
            "pending": pending,
            "blocked": blocked_seats,
            "total": total_seats,
        })
        hour += 1

    now_ist = datetime.now(IST)
    now_time = now_ist.time()
    is_today = parsed_date == now_ist.date()
    if is_today:
        # Point-in-time overlap: a booking covers "now" if now falls inside [start, end).
        now_booked = sum((seats or 1) for start_t, end_t, seats, st in rows if st in booked_statuses and start_t <= now_time < end_t)
        now_pending = sum((seats or 1) for start_t, end_t, seats, st in rows if st in pending_statuses and start_t <= now_time < end_t)
        now_available = max(0, total_seats - blocked_seats - now_booked - now_pending)
        now_stats = {
            "available": now_available,
            "occupied": now_booked,
            "pending": now_pending,
            "blocked": blocked_seats,
            "total": total_seats,
        }
    else:
        now_stats = None

    booking_list = [
        {
            "startTime": start_t.strftime("%H:%M"),
            "endTime": end_t.strftime("%H:%M"),
            "seatsCount": seats or 1,
            "status": st.value,
        }
        for start_t, end_t, seats, st in sorted(real_rows, key=lambda r: r[0])
    ] + [
        {"startTime": f"{ds // 60:02d}:{ds % 60:02d}", "endTime": f"{de // 60:02d}:{de % 60:02d}",
         "seatsCount": n, "status": "confirmed", "name": f"Kept for {title}"}
        for ds, de, n, title in dedicated
    ]

    return {
        "success": True,
        "data": {
            "cafeId": str(cafe.id),
            "tiers": tiers_summary,
            "date": parsed_date.isoformat(),
            "selectedTierId": str(selected_tier.id),
            "now": now_stats,
            "timeline": timeline,
            "bookings": booking_list,
        }
    }

@router.post("/cafes/{cafe_id}/emergency-close", status_code=status.HTTP_200_OK)
async def emergency_close_cafe(
    cafe_id: UUID,
    close_date: date = Query(..., alias="date"),
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    booking_repo = BookingRepository(db)
    cafe_repo = CafeRepository(db)
    service = OwnerService(booking_repo, cafe_repo)
    cancelled_bookings = await service.emergency_close_day(
        owner_id=current_owner.id,
        cafe_id=cafe_id,
        closure_date=close_date
    )
    return {
        "success": True,
        "data": {
            "cancelledBookings": cancelled_bookings
        }
    }

# --- PAYOUTS & RAZORPAY TRANSPARENCY ---
@router.get("/payouts/summary", status_code=status.HTTP_200_OK)
async def get_owner_payout_summary(
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    cafe_stmt = select(Cafe).where(Cafe.owner_id == current_owner.id)
    cafes = (await db.execute(cafe_stmt)).scalars().all()
    cafe_ids = [c.id for c in cafes]

    cafe_payout_repo = CafePayoutRepository(db)
    outstanding = Decimal("0")
    for c_id in cafe_ids:
        outstanding += await cafe_payout_repo.get_outstanding_amount(c_id)

    from app.models.cafe_payout import CafePayout, CafePayoutStatus
    already_paid_out_total = 0.0
    if cafe_ids:
        total_paid_out_stmt = select(func.sum(CafePayout.amount)).where(
            CafePayout.cafe_id.in_(cafe_ids), CafePayout.status == CafePayoutStatus.PAID
        )
        already_paid_out_total = float((await db.execute(total_paid_out_stmt)).scalar() or 0)

    stmt_payout = select(OwnerPayoutAccount).where(OwnerPayoutAccount.owner_id == current_owner.id)
    payout_account = (await db.execute(stmt_payout)).scalars().first()

    account_info = None
    if payout_account:
        account_info = {
            "accountHolderName": payout_account.account_holder_name,
            "bankAccountNumberMasked": payout_account.bank_account_number_masked,
            "bankIfsc": payout_account.bank_ifsc,
            "upiVpa": payout_account.upi_vpa,
        }

    payout_on_hold = any(c.payout_on_hold for c in cafes)
    hold_reasons = [c.payout_hold_reason for c in cafes if c.payout_on_hold and c.payout_hold_reason]

    return {
        "success": True,
        "data": {
            "summary": {
                "outstandingAmount": round(float(outstanding), 2),
                "alreadyPaidOut": round(already_paid_out_total, 2),
            },
            "account": account_info,
            "payoutOnHold": payout_on_hold,
            "payoutHoldReason": hold_reasons[0] if hold_reasons else None,
        },
    }

# --- ANALYTICS ---
# Bookings counted toward analytics: same "paid-and-live-or-completed" set
# used by /payouts/summary (a Route transfer/paid session is real revenue
# the instant it's CONFIRMED, not only once COMPLETED), minus any booking
# whose Payment was subsequently REFUNDED — refunded sessions are not real
# revenue/demand and must not be counted here either.
_ANALYTICS_COUNTED_STATUSES = [
    BookingStatus.CONFIRMED,
    BookingStatus.CHECKED_IN,
    BookingStatus.ACTIVE,
    BookingStatus.COMPLETED,
]


def _owner_settlement(booking, fee) -> float:
    """What the café actually earns on a booking.

    Booking.total_amount is the *customer's* bill — subtotal plus KHELO's
    platform fee — so it must never be shown to an owner as their revenue.
    The authoritative figure is PlatformFee.owner_settlement_amount; legacy
    rows predating that table fall back to the subtotal, which is the same
    definition (base minus discount), mirroring booking_repository.
    """
    if fee is not None and fee.owner_settlement_amount is not None:
        return float(fee.owner_settlement_amount)
    return float(booking.base_amount) - float(booking.discount_amount or 0)


def _hours_touched(booking) -> list[int]:
    """Every clock hour a session occupies, not just the one it starts in.

    A 18:00-21:00 booking occupies 18, 19 and 20; counting only the start hour
    reports start-time popularity while the UI labels it occupancy. Walking
    forward from the start hour modulo 24 also handles overnight sessions
    (22:00 + 4h -> 22, 23, 0, 1) without needing end_time rollover math.
    """
    start_hour = booking.start_time.hour
    spans = max(1, math.ceil(float(booking.duration_hours)))
    return [(start_hour + offset) % 24 for offset in range(spans)]


@router.get("/analytics", status_code=status.HTTP_200_OK)
async def get_owner_analytics(
    days: int = Query(30, ge=7, le=90, description="Insights period, in days"),
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    cafe_stmt = select(Cafe).where(Cafe.owner_id == current_owner.id)
    cafes_res = await db.execute(cafe_stmt)
    cafes = cafes_res.scalars().all()
    cafe_ids = [c.id for c in cafes]

    tier_revenue: list[dict] = []
    busy_hours: list[dict] = []
    top_games: list[dict] = []
    revenue_trend: list[dict] = []
    returning_customer_rate = 0.0
    average_duration_hours = 0.0
    peak_occupancy_percent = 0.0
    insights = None

    if cafe_ids:
        tier_stmt = select(HardwareTier).where(HardwareTier.cafe_id.in_(cafe_ids))
        tiers = (await db.execute(tier_stmt)).scalars().all()
        tiers_by_id = {t.id: t for t in tiers}
        total_seats = sum(t.total_seats for t in tiers) or 0

        # Real, non-refunded bookings only — no fabricated numbers below.
        # PlatformFee is outer-joined because every money figure on this page is
        # owner-facing and must come from owner_settlement_amount, never from
        # Booking.total_amount (which is what the *customer* paid, KHELO's
        # platform fee included). Payment.booking_id is UNIQUE, so neither join
        # can fan rows out.
        stmt_bookings = (
            select(Booking, PlatformFee)
            .join(Payment, Payment.booking_id == Booking.id)
            .outerjoin(PlatformFee, PlatformFee.booking_id == Booking.id)
            .where(
                Booking.cafe_id.in_(cafe_ids),
                Booking.status.in_(_ANALYTICS_COUNTED_STATUSES),
                Payment.status != PaymentStatus.REFUNDED,
            )
        )
        rows = (await db.execute(stmt_bookings)).all()
        bookings = [b for b, _ in rows]
        # booking id -> what the café actually earns on that booking.
        settlement_by_booking = {
            b.id: _owner_settlement(b, fee) for b, fee in rows
        }

        if bookings:
            # --- Returning customer rate: % of distinct gamers with >1 booking ---
            bookings_per_gamer: Dict[Any, int] = {}
            for b in bookings:
                bookings_per_gamer[b.gamer_id] = bookings_per_gamer.get(b.gamer_id, 0) + 1
            distinct_gamers = len(bookings_per_gamer)
            repeat_gamers = sum(1 for c in bookings_per_gamer.values() if c > 1)
            returning_customer_rate = round((repeat_gamers / distinct_gamers * 100), 1) if distinct_gamers else 0.0

            # --- Average session duration ---
            total_hours = sum(float(b.duration_hours) for b in bookings)
            average_duration_hours = round(total_hours / len(bookings), 2)

            # --- Busiest operating hours (bucketed by booking start hour) ---
            seats_by_hour: Dict[int, int] = {h: 0 for h in range(24)}
            for b in bookings:
                for hour in _hours_touched(b):
                    seats_by_hour[hour] += b.seats_count
            capacity_basis = max(total_seats, 1)
            hour_occupancy = [
                {
                    "hour": f"{h:02d}:00 - {(h + 1) % 24:02d}:00",
                    "occupancy": min(round(seats_by_hour[h] / capacity_basis * 100), 100),
                }
                for h in range(24) if seats_by_hour[h] > 0
            ]
            hour_occupancy.sort(key=lambda x: x["occupancy"], reverse=True)
            busy_hours = hour_occupancy[:6]
            peak_occupancy_percent = busy_hours[0]["occupancy"] if busy_hours else 0.0

            # --- Hardware tier revenue/bookings ---
            revenue_by_tier: Dict[Any, dict] = {}
            for b in bookings:
                tier = tiers_by_id.get(b.hardware_tier_id)
                if not tier:
                    continue
                entry = revenue_by_tier.setdefault(tier.id, {
                    "tierName": tier.name,
                    "seats": tier.total_seats,
                    "hourlyRate": float(tier.price_per_hour),
                    "revenue": 0.0,
                    "bookings": 0,
                })
                entry["revenue"] += settlement_by_booking[b.id]
                entry["bookings"] += 1
            tier_revenue = sorted(revenue_by_tier.values(), key=lambda t: t["revenue"], reverse=True)
            for t in tier_revenue:
                t["revenue"] = round(t["revenue"], 2)

            # --- Top requested games (only if bookings actually record a game) ---
            games_count: Dict[str, int] = {}
            for b in bookings:
                if b.game:
                    games_count[b.game] = games_count.get(b.game, 0) + 1
            if games_count:
                total_with_game = sum(games_count.values())
                ranked_games = sorted(games_count.items(), key=lambda kv: kv[1], reverse=True)[:5]
                top_games = [
                    {"name": name, "percentage": round(count / total_with_game * 100, 1)}
                    for name, count in ranked_games
                ]

            # --- Revenue trend, last 7 days ---
            # session_date is an IST wall-clock date (app/core/time.py), so the
            # window must be anchored in IST too — as every other "today" in
            # this file already is. Anchoring on UTC shifts the whole chart back
            # a day for the 5.5h each night that IST is a date ahead, silently
            # dropping the current day's revenue.
            today = datetime.now(IST).date()
            revenue_by_day: Dict[date, float] = {today - timedelta(days=i): 0.0 for i in range(6, -1, -1)}
            for b in bookings:
                if b.session_date in revenue_by_day:
                    revenue_by_day[b.session_date] += settlement_by_booking[b.id]
            revenue_trend = [
                {"date": d.isoformat(), "revenue": round(v, 2)}
                for d, v in revenue_by_day.items()
            ]

        insights = await build_insights(db, cafe_ids, tiers, bookings, settlement_by_booking, days)

    return {
        "success": True,
        "data": {
            "tierRevenue": tier_revenue,
            "busyHours": busy_hours,
            "topGames": top_games,
            "revenueTrend": revenue_trend,
            "returningCustomerRate": returning_customer_rate,
            "averageDurationHours": average_duration_hours,
            "peakOccupancyPercent": peak_occupancy_percent,
            "insights": insights,
        }
    }

# --- STAFF MANAGEMENT ---
@router.post("/staff/invitations", status_code=status.HTTP_201_CREATED)
async def create_staff_invitation(
    payload: StaffInviteRequest,
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt_cafe = select(Cafe).where(Cafe.owner_id == current_owner.id)
    res_cafe = await db.execute(stmt_cafe)
    owner_cafe = res_cafe.scalars().first()
    if not owner_cafe:
        raise BadRequestException("Café not found for current owner")

    repo = StaffInvitationRepository(db)
    token = secrets.token_hex(32)
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(days=7)

    invitation = await repo.create({
        "venue_id": owner_cafe.id,
        "email": payload.email.strip().lower(),
        "full_name": payload.full_name.strip(),
        "phone_number": payload.phone_number,
        "role": "staff",
        "token": token,
        "expires_at": expires_at,
        "status": "pending",
        "invited_by": current_owner.id,
        "created_at": now
    })

    invite_url = f"{settings.FRONTEND_URL}/accept-invitation?token={token}"
    notification_svc = NotificationService()
    await notification_svc.send_staff_invitation(
        email=invitation.email,
        full_name=invitation.full_name,
        venue_name=owner_cafe.name,
        invite_url=invite_url
    )

    # Insert in-app Notification record if target user account exists
    user_repo = UserRepository(db)
    target_user = await user_repo.get_by_email(invitation.email)
    if target_user:
        from app.models.notification import Notification
        from uuid import uuid4
        in_app_notif = Notification(
            id=uuid4(),
            user_id=target_user.id,
            title=f"Staff Invitation: {owner_cafe.name}",
            message=f"You've been invited by {current_owner.full_name or 'Café Owner'} to join {owner_cafe.name} as Staff!",
            notification_type="system",
            is_read=False,
            link=f"/accept-invitation?token={token}"
        )
        db.add(in_app_notif)
        await db.commit()

    return {
        "success": True,
        "data": {
            "invitation": {
                "id": str(invitation.id),
                "venueId": str(invitation.venue_id),
                "email": invitation.email,
                "fullName": invitation.full_name,
                "phoneNumber": invitation.phone_number,
                "role": invitation.role,
                "status": invitation.status,
                "token": invitation.token,
                "inviteUrl": invite_url,
                "expiresAt": invitation.expires_at.isoformat(),
                "createdAt": invitation.created_at.isoformat()
            }
        }
    }

@router.get("/staff/invitations", status_code=status.HTTP_200_OK)
async def list_staff_invitations(
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt_cafe = select(Cafe).where(Cafe.owner_id == current_owner.id)
    res_cafe = await db.execute(stmt_cafe)
    owner_cafe = res_cafe.scalars().first()
    if not owner_cafe:
        return {"success": True, "data": {"invitations": []}}

    repo = StaffInvitationRepository(db)
    invitations = await repo.get_by_venue(owner_cafe.id)

    return {
        "success": True,
        "data": {
            "invitations": [
                {
                    "id": str(inv.id),
                    "venueId": str(inv.venue_id),
                    "email": inv.email,
                    "fullName": inv.full_name,
                    "phoneNumber": inv.phone_number,
                    "role": inv.role,
                    "status": inv.status,
                    "token": inv.token,
                    "inviteUrl": f"{settings.FRONTEND_URL}/accept-invitation?token={inv.token}",
                    "expiresAt": inv.expires_at.isoformat(),
                    "createdAt": inv.created_at.isoformat()
                }
                for inv in invitations
            ]
        }
    }

@router.delete("/staff/invitations/{invitation_id}", status_code=status.HTTP_200_OK)
async def cancel_staff_invitation(
    invitation_id: UUID,
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt_cafe = select(Cafe).where(Cafe.owner_id == current_owner.id)
    res_cafe = await db.execute(stmt_cafe)
    owner_cafe = res_cafe.scalars().first()
    if not owner_cafe:
        raise NotFoundException("Café not found")

    repo = StaffInvitationRepository(db)
    invitation = await repo.get_by_id(invitation_id)
    if not invitation or invitation.venue_id != owner_cafe.id:
        raise NotFoundException("Invitation not found")

    await repo.update_status(invitation_id, "cancelled")
    return {
        "success": True,
        "data": {
            "message": "Invitation cancelled successfully"
        }
    }

@router.post("/staff", status_code=status.HTTP_201_CREATED)
async def create_staff_user(
    payload: StaffCreateRequest,
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    user_repo = UserRepository(db)
    existing = await user_repo.get_by_email(payload.email)
    if existing:
        raise BadRequestException("A user with this email address already exists.")

    stmt_cafe = select(Cafe).where(Cafe.owner_id == current_owner.id)
    res_cafe = await db.execute(stmt_cafe)
    owner_cafe = res_cafe.scalars().first()
    cafe_id = owner_cafe.id if owner_cafe else None

    staff_user = await user_repo.create({
        "email": payload.email,
        "password_hash": get_password_hash(payload.password),
        "full_name": payload.full_name,
        "phone_number": payload.phone_number,
        "role": UserRole.STAFF,
        "is_active": True,
    })

    # Link staff user role to owner cafe_id in user_roles join table
    await user_repo.update_role(staff_user.id, UserRole.STAFF, cafe_id=cafe_id)
    await db.commit()

    return {
        "success": True,
        "data": {
            "staff": {
                "id": str(staff_user.id),
                "fullName": staff_user.full_name,
                "email": staff_user.email,
                "phoneNumber": staff_user.phone_number,
                "role": "staff"
            }
        }
    }

@router.get("/staff", status_code=status.HTTP_200_OK)
async def list_staff_users(
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt_cafe = select(Cafe).where(Cafe.owner_id == current_owner.id)
    res_cafe = await db.execute(stmt_cafe)
    owner_cafe = res_cafe.scalars().first()

    if not owner_cafe:
        return {"success": True, "data": {"staff": []}}

    from app.models.user_role import UserRoleMapping
    stmt_staff = select(User).join(
        UserRoleMapping, UserRoleMapping.user_id == User.id
    ).where(
        UserRoleMapping.cafe_id == owner_cafe.id,
        UserRoleMapping.role == UserRole.STAFF,
        User.is_active == True
    )
    res_staff = await db.execute(stmt_staff)
    staff_members = res_staff.scalars().all()

    return {
        "success": True,
        "data": {
            "staff": [
                {
                    "id": str(s.id),
                    "fullName": s.full_name,
                    "email": s.email,
                    "phoneNumber": s.phone_number,
                    "role": "staff",
                    "isActive": s.is_active
                }
                for s in staff_members
            ]
        }
    }

@router.delete("/staff/{staff_id}", status_code=status.HTTP_200_OK)
async def delete_staff_user(
    staff_id: UUID,
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt_cafe = select(Cafe).where(Cafe.owner_id == current_owner.id)
    res_cafe = await db.execute(stmt_cafe)
    owner_cafe = res_cafe.scalars().first()
    if not owner_cafe:
        raise NotFoundException("Staff member not found")

    # Removes their staff access to this café only. Their KHEL-O account
    # stays, as a normal player account; access ends on their next request.
    if not await UserRepository(db).revoke_staff(staff_id, owner_cafe.id):
        raise NotFoundException("Staff member not found")
    return {
        "success": True,
        "data": {
            "message": "Staff member removed"
        }
    }

@router.patch("/cafes/{cafe_id}/emergency-mode", status_code=status.HTTP_200_OK)
async def toggle_emergency_mode(
    cafe_id: UUID,
    is_emergency_mode: bool = Query(..., alias="isEmergencyMode"),
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    """Toggle cafe emergency mode. When enabled, cafe won't appear in search and can't accept bookings."""
    stmt = select(Cafe).where(Cafe.id == cafe_id, Cafe.owner_id == current_owner.id)
    res = await db.execute(stmt)
    cafe = res.scalars().first()
    
    if not cafe:
        raise NotFoundException("Café not found")
    
    cafe.is_emergency_mode = is_emergency_mode
    await db.commit()
    await db.refresh(cafe)
    
    return {
        "success": True,
        "data": {
            "cafe": {
                "id": str(cafe.id),
                "isEmergencyMode": cafe.is_emergency_mode
            }
        }
    }


class TierAllocationItem(BaseModel):
    tier_id: UUID
    app_bookable_seats: int = Field(..., ge=0)
    
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class BookingControlsUpdate(BaseModel):
    bookable_stations: Optional[int] = Field(None, ge=0)
    app_bookable_seats: Optional[int] = Field(None, ge=0)
    bookings_paused: Optional[bool] = None
    tier_allocations: Optional[List[TierAllocationItem]] = None

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

@router.patch("/cafe/booking-controls", status_code=status.HTTP_200_OK)
async def update_owner_cafe_booking_controls(
    payload: BookingControlsUpdate,
    current_user: User = Depends(require_staff_or_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(Cafe).where(Cafe.owner_id == current_user.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()
    if not cafe:
        from app.models.user_role import UserRoleMapping
        stmt_staff = select(Cafe).join(
            UserRoleMapping, UserRoleMapping.cafe_id == Cafe.id
        ).where(
            UserRoleMapping.user_id == current_user.id,
            UserRoleMapping.role == UserRole.STAFF
        ).order_by(Cafe.created_at.desc())
        res_staff = await db.execute(stmt_staff)
        cafe = res_staff.scalars().first()
    
    if not cafe:
        raise NotFoundException("Café not found")
        
    tier_repo = HardwareTierRepository(db)
    tiers = await tier_repo.get_by_cafe_id(cafe.id)
    total_cafe_seats = sum(t.total_seats for t in tiers) if tiers else (cafe.total_seats or 20)
    cafe.total_seats = total_cafe_seats

    # Mode 1: Manual Per-Tier Allocation Updates
    if payload.tier_allocations is not None:
        for alloc in payload.tier_allocations:
            await tier_repo.update(alloc.tier_id, {
                "app_bookable_seats": alloc.app_bookable_seats,
                "app_bookable_seats_locked": True
            })
        
        # Re-fetch tiers to calculate total app stations
        updated_t = await tier_repo.get_by_cafe_id(cafe.id)
        new_total_app_seats = sum(t.app_bookable_seats for t in updated_t)
        cafe.bookable_stations = new_total_app_seats
        cafe.app_bookable_seats = new_total_app_seats
        if new_total_app_seats > 0:
            cafe.bookings_paused = False
        else:
            cafe.bookings_paused = True

    # Mode 2: Global Bookable Stations Adjuster
    else:
        if payload.bookings_paused is not None:
            cafe.bookings_paused = payload.bookings_paused
            if not payload.bookings_paused and cafe.bookable_stations == 0:
                cafe.bookable_stations = max(1, round(total_cafe_seats * 0.7))
                cafe.app_bookable_seats = cafe.bookable_stations

        if payload.bookable_stations is not None:
            cafe.bookable_stations = payload.bookable_stations
            cafe.app_bookable_seats = payload.bookable_stations
            if payload.bookable_stations > 0:
                cafe.bookings_paused = False
            else:
                cafe.bookings_paused = True

        # Scale tier app_bookable_seats. Pausing/emergency is an absolute
        # safety action and zeroes every tier regardless of lock state — a
        # locked tier must never stay bookable while the café is paused.
        # Otherwise, a tier the owner explicitly pinned via the per-tier
        # editor (app_bookable_seats_locked) is left untouched: this global
        # ratio is a coarse convenience control and must not silently
        # overwrite a deliberate per-tier seat cap (that overwrite was the
        # root cause of a seat-quota bypass — see model comment).
        if cafe.bookings_paused or cafe.is_emergency_mode or cafe.bookable_stations == 0:
            for t in tiers:
                await tier_repo.update(t.id, {"app_bookable_seats": 0})
        else:
            ratio = cafe.bookable_stations / total_cafe_seats if total_cafe_seats > 0 else 1.0
            for t in tiers:
                if t.app_bookable_seats_locked:
                    continue
                scaled_seats = max(0, min(t.total_seats, round(t.total_seats * ratio)))
                # Guarantee at least 1 app seat per tier if ratio > 0 and total_seats >= 1
                if scaled_seats == 0 and ratio > 0 and t.total_seats >= 1:
                    scaled_seats = 1
                await tier_repo.update(t.id, {"app_bookable_seats": scaled_seats})

    await db.commit()
    await db.refresh(cafe)
    
    # Re-query updated tiers
    updated_tiers = await tier_repo.get_by_cafe_id(cafe.id)
    tiers_data = [
        {
            "id": str(t.id),
            "name": t.name,
            "totalSeats": t.total_seats,
            "appBookableSeats": t.app_bookable_seats,
            "pricePerHour": float(t.price_per_hour),
            "gpu": t.specs.get("gpu") if isinstance(t.specs, dict) else "Pod"
        }
        for t in updated_tiers
    ]

    return {
        "success": True,
        "data": {
            "bookableStations": cafe.bookable_stations,
            "appBookableSeats": cafe.app_bookable_seats,
            "bookingsPaused": cafe.bookings_paused,
            "totalSeats": cafe.total_seats or 20,
            "tiers": tiers_data
        }
    }

class CafeHoursUpdate(BaseModel):
    opening_time: str = Field(..., pattern=r"^\d{2}:\d{2}:\d{2}$")
    closing_time: str = Field(..., pattern=r"^\d{2}:\d{2}:\d{2}$")

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class CafePricingUpdate(BaseModel):
    pricing: List[Dict[str, Any]]

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class CafeDetailsUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    description: Optional[str] = None
    address_line1: Optional[str] = Field(None, max_length=255)
    address_line2: Optional[str] = Field(None, max_length=255)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    pincode: Optional[str] = Field(None, max_length=10)
    location_id: Optional[int] = None
    phone_number: Optional[str] = Field(None, max_length=20)
    email: Optional[str] = None
    amenities: Optional[List[str]] = None
    photos: Optional[List[Dict[str, str]]] = None
    menu_photos: Optional[List[str]] = None
    description: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    google_maps_url: Optional[str] = None
    supported_games: Optional[Dict[str, List[str]]] = None

    @field_validator("city")
    @classmethod
    def _validate_city(cls, v: Optional[str]) -> Optional[str]:
        return validate_city(v) if v is not None else v

    @field_validator("pincode")
    @classmethod
    def _validate_pincode(cls, v: Optional[str]) -> Optional[str]:
        return validate_pincode(v) if v is not None else v

    @field_validator("google_maps_url")
    @classmethod
    def _validate_google_maps_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_google_maps_url(v)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


@router.patch("/cafes/{cafe_id}/booking-controls", status_code=status.HTTP_200_OK)
async def update_booking_controls(
    cafe_id: UUID,
    payload: BookingControlsUpdate,
    cafe: Cafe = Depends(require_cafe_ownership),
    db: AsyncSession = Depends(get_db)
):
    """Update booking controls: bookable stations count and pause/resume bookings."""
    if payload.bookable_stations is not None:
        cafe.bookable_stations = payload.bookable_stations
    
    if payload.bookings_paused is not None:
        cafe.bookings_paused = payload.bookings_paused
    
    await db.commit()
    await db.refresh(cafe)
    
    return {
        "success": True,
        "data": {
            "cafe": {
                "id": str(cafe.id),
                "bookableStations": cafe.bookable_stations,
                "bookingsPaused": cafe.bookings_paused
            }
        }
    }

@router.post("/cafes/{cafe_id}/pause-bookings", status_code=status.HTTP_200_OK)
async def pause_bookings(
    cafe_id: UUID,
    cafe: Cafe = Depends(require_cafe_ownership),
    db: AsyncSession = Depends(get_db)
):
    """Pause all online bookings for this cafe."""
    cafe.bookings_paused = True
    await db.commit()
    await db.refresh(cafe)
    
    return {
        "success": True,
        "data": {
            "cafe": {
                "id": str(cafe.id),
                "bookingsPaused": cafe.bookings_paused
            },
            "message": "Bookings paused successfully"
        }
    }

@router.post("/cafes/{cafe_id}/resume-bookings", status_code=status.HTTP_200_OK)
async def resume_bookings(
    cafe_id: UUID,
    cafe: Cafe = Depends(require_cafe_ownership),
    db: AsyncSession = Depends(get_db)
):
    """Resume online bookings for this cafe."""
    cafe.bookings_paused = False
    await db.commit()
    await db.refresh(cafe)
    
    return {
        "success": True,
        "data": {
            "cafe": {
                "id": str(cafe.id),
                "bookingsPaused": cafe.bookings_paused
            },
            "message": "Bookings resumed successfully"
        }
    }

@router.patch("/cafes/{cafe_id}/hours", status_code=status.HTTP_200_OK)
async def update_operating_hours(
    cafe_id: UUID,
    payload: CafeHoursUpdate,
    cafe: Cafe = Depends(require_cafe_ownership),
    db: AsyncSession = Depends(get_db)
):
    """Update cafe operating hours. Supports overnight ranges like 10:00-02:00."""
    try:
        parts = payload.opening_time.split(":")
        opening_time_obj = time(hour=int(parts[0]), minute=int(parts[1]))
    except Exception:
        raise BadRequestException("Invalid opening time format. Use HH:MM:SS")
    
    try:
        parts = payload.closing_time.split(":")
        closing_time_obj = time(hour=int(parts[0]), minute=int(parts[1]))
    except Exception:
        raise BadRequestException("Invalid closing time format. Use HH:MM:SS")
    
    cafe.opening_time = opening_time_obj
    cafe.closing_time = closing_time_obj
    await db.commit()
    await db.refresh(cafe)
    
    return {
        "success": True,
        "data": {
            "cafe": {
                "id": str(cafe.id),
                "openingTime": str(cafe.opening_time),
                "closingTime": str(cafe.closing_time)
            }
        }
    }

@router.patch("/cafes/{cafe_id}/pricing", status_code=status.HTTP_200_OK)
async def update_pricing(
    cafe_id: UUID,
    payload: CafePricingUpdate,
    cafe: Cafe = Depends(require_cafe_ownership),
    db: AsyncSession = Depends(get_db)
):
    """Update pricing for hardware tiers. Each tier must belong to this cafe."""
    tier_repo = HardwareTierRepository(db)
    
    for tier_update in payload.pricing:
        tier_id = tier_update.get("tierId") or tier_update.get("tier_id")
        if not tier_id:
            continue
        
        tier = await tier_repo.get_by_id(UUID(tier_id))
        if not tier or str(tier.cafe_id) != str(cafe_id):
            raise ForbiddenException(f"Tier {tier_id} does not belong to this café", error_code="TIER_NOT_OWNED")
        
        price_per_hour = tier_update.get("pricePerHour") or tier_update.get("price_per_hour")
        if price_per_hour is not None:
            tier.price_per_hour = float(price_per_hour)
    
    await db.commit()
    
    tiers = await tier_repo.get_by_cafe_id(cafe_id)
    
    return {
        "success": True,
        "data": {
            "tiers": [
                {
                    "id": str(t.id),
                    "name": t.name,
                    "pricePerHour": t.price_per_hour
                }
                for t in tiers
            ]
        }
    }

@router.delete("/cafes/{cafe_id}/tiers/{tier_id}", status_code=status.HTTP_200_OK)
async def delete_tier(
    cafe_id: UUID,
    tier_id: UUID,
    cafe: Cafe = Depends(require_cafe_ownership),
    db: AsyncSession = Depends(get_db)
):
    """Delete (deactivate) a gaming tier."""
    tier_repo = HardwareTierRepository(db)
    tier = await tier_repo.get_by_id(tier_id)
    
    if not tier or str(tier.cafe_id) != str(cafe_id):
        raise ForbiddenException("This tier does not belong to your café", error_code="TIER_NOT_OWNED")

    from app.models.drop import Drop as _Drop
    live_drop = (await db.execute(select(_Drop.title).where(
        _Drop.hardware_tier_id == tier_id, _Drop.status == "live").limit(1))).scalar_one_or_none()
    if live_drop:
        raise BadRequestException(
            message=f'"{live_drop}" runs on this setup. Cancel or end that launch drop first, then remove the setup.',
            error_code="TIER_HAS_DROP")

    await tier_repo.update(tier_id, {"is_active": False})
    await db.commit()
    
    return {
        "success": True,
        "data": {
            "message": "Tier deactivated successfully",
            "tierId": str(tier_id)
        }
    }


class ConfirmPlatformRequest(BaseModel):
    platform: str
    model: str = Field(..., max_length=100)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


@router.get("/tiers/needs-confirmation", status_code=status.HTTP_200_OK)
async def get_tiers_needing_confirmation(
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(Cafe).where(Cafe.owner_id == current_owner.id).order_by(Cafe.created_at.desc())
    res = await db.execute(stmt)
    cafe = res.scalars().first()
    if not cafe:
        return {"success": True, "data": {"needsConfirmation": False, "tiers": []}}

    tier_repo = HardwareTierRepository(db)
    tiers = await tier_repo.get_by_cafe_id(cafe.id, active_only=False)
    # Activity tiers (Snooker, Arcade, etc.) always have platform=None by
    # design — that's not a legacy-migration gap, so exclude them here.
    unmigrated = [t for t in tiers if t.platform is None and t.tier_type != TierType.ACTIVITY]

    tiers_data = []
    for t in unmigrated:
        guessed_platform, guessed_model = guess_platform_and_model(t)
        tiers_data.append({
            "id": str(t.id),
            "name": t.name,
            "specs": t.specs,
            "guessedPlatform": guessed_platform,
            "guessedModel": guessed_model,
        })

    return {
        "success": True,
        "data": {"needsConfirmation": len(unmigrated) > 0, "tiers": tiers_data}
    }


@router.patch("/tiers/{tier_id}/confirm-platform", status_code=status.HTTP_200_OK)
async def confirm_tier_platform(
    tier_id: UUID,
    payload: ConfirmPlatformRequest,
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    tier_repo = HardwareTierRepository(db)
    tier = await tier_repo.get_by_id(tier_id)
    if not tier:
        raise NotFoundException("Hardware tier not found", error_code="TIER_NOT_FOUND")

    cafe_repo = CafeRepository(db)
    cafe = await cafe_repo.get_by_id(tier.cafe_id)
    if not cafe or str(cafe.owner_id) != str(current_owner.id):
        raise ForbiddenException("You can only confirm tiers for your own café", error_code="FORBIDDEN")

    if tier.tier_type == TierType.ACTIVITY:
        raise ValidationException(
            message="This tier is an activity, not a gaming platform — platform confirmation doesn't apply to it",
            error_code="NOT_A_GAMING_TIER",
        )

    try:
        platform = PlatformType(payload.platform)
        derived_specs, suggested_name = derive_tier_display(platform, payload.model)
    except ValueError as e:
        raise ValidationException(message=str(e), error_code="INVALID_PLATFORM_MODEL")

    await tier_repo.update(tier_id, {
        "platform": platform,
        "model": payload.model,
        "specs": derived_specs,
        "name": suggested_name,
    })

    return {"success": True, "data": {"tierId": str(tier_id)}}


@router.patch("/cafes/{cafe_id}/details", status_code=status.HTTP_200_OK)
async def update_cafe_details(
    cafe_id: UUID,
    payload: CafeDetailsUpdate,
    cafe: Cafe = Depends(require_cafe_ownership),
    db: AsyncSession = Depends(get_db)
):
    """Update general cafe details (name, address, description, etc.)."""
    if payload.name is not None:
        cafe.name = payload.name
    if payload.description is not None:
        cafe.description = payload.description
    if payload.address_line1 is not None:
        cafe.address_line1 = payload.address_line1
    if payload.address_line2 is not None:
        cafe.address_line2 = payload.address_line2
    if payload.city is not None:
        cafe.city = payload.city
    if payload.state is not None:
        cafe.state = payload.state
    if payload.pincode is not None:
        cafe.pincode = payload.pincode
    if payload.location_id is not None:
        cafe.location_id = payload.location_id
    if payload.phone_number is not None:
        cafe.phone_number = payload.phone_number
    if payload.email is not None:
        cafe.email = payload.email
    if payload.amenities is not None:
        cafe.amenities = payload.amenities
    if payload.photos is not None:
        if len(payload.photos) > settings.CAFE_PHOTO_MAX_COUNT:
            raise BadRequestException(f"A café can have at most {settings.CAFE_PHOTO_MAX_COUNT} photos")
        for p in payload.photos:
            if not isinstance(p, dict) or "url" not in p or p.get("category") not in PHOTO_CATEGORIES:
                raise BadRequestException("Each photo must include a url and a valid category")
        cafe.photos = payload.photos
    if payload.menu_photos is not None:
        if len(payload.menu_photos) > settings.CAFE_PHOTO_MAX_COUNT:
            raise BadRequestException(f"A café can have at most {settings.CAFE_PHOTO_MAX_COUNT} menu photos")
        cafe.menu_photos = payload.menu_photos
    if payload.latitude is not None:
        cafe.latitude = payload.latitude
    if payload.longitude is not None:
        cafe.longitude = payload.longitude
    if payload.google_maps_url is not None:
        cafe.google_maps_url = payload.google_maps_url
    if payload.supported_games is not None:
        # Merge in only entries for platforms the café currently has an
        # active gaming tier for — mirrors onboarding's relevantGamingPlatforms
        # gate, so an owner can't set games for a platform with no matching
        # tier. Deliberately a merge, not a replace: a platform's games that
        # go dormant (its tier removed) are left untouched in storage rather
        # than wiped by this call, so they reappear automatically if a
        # matching tier is added back later instead of being lost for good.
        tier_repo = HardwareTierRepository(db)
        active_tiers = await tier_repo.get_by_cafe_id(cafe.id, active_only=True)
        active_gaming_platforms = {
            t.platform for t in active_tiers if t.tier_type != TierType.ACTIVITY and t.platform
        }
        merged_games = dict(cafe.supported_games or {})
        for platform, games in payload.supported_games.items():
            if platform in active_gaming_platforms:
                merged_games[platform] = games
        cafe.supported_games = merged_games

    await db.commit()
    await db.refresh(cafe)

    return {
        "success": True,
        "data": {
            "cafe": {
                "id": str(cafe.id),
                "name": cafe.name,
                "description": cafe.description,
                "city": cafe.city,
                "amenities": cafe.amenities,
                "photos": cafe.photos,
                "latitude": cafe.latitude,
                "longitude": cafe.longitude,
                "googleMapsUrl": cafe.google_maps_url,
                "supportedGames": cafe.supported_games or {}
            }
        }
    }


class PhotoPresignRequest(BaseModel):
    content_type: str = Field(..., min_length=1)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class CafePhotoPresignRequest(PhotoPresignRequest):
    """Presign request for the café gallery (`/photos/presign`) only.

    Menu photos keep using the base `PhotoPresignRequest` unchanged — per
    the design doc, `menu_photos` is already its own semantic category and
    doesn't get a `category` field.
    """
    category: str

    @field_validator("category")
    @classmethod
    def _validate_category(cls, v: str) -> str:
        if v not in PHOTO_CATEGORIES:
            raise ValueError(f"category must be one of {PHOTO_CATEGORIES}")
        return v


class PhotoDeleteRequest(BaseModel):
    url: str = Field(..., min_length=1)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


@router.post("/cafes/{cafe_id}/photos/presign", status_code=status.HTTP_200_OK)
async def presign_cafe_photo_upload(
    cafe_id: UUID,
    payload: CafePhotoPresignRequest,
    cafe: Cafe = Depends(require_cafe_ownership),
):
    """Issue a short-lived, cafe-scoped presigned URL for a direct browser-to-S3 upload."""
    from app.services.storage_service import create_presigned_upload

    existing_count = len(cafe.photos) if isinstance(cafe.photos, list) else 0
    if existing_count >= settings.CAFE_PHOTO_MAX_COUNT:
        raise BadRequestException(f"A café can have at most {settings.CAFE_PHOTO_MAX_COUNT} photos")

    result = create_presigned_upload(cafe.id, payload.content_type)
    return {
        "success": True,
        "data": result
    }


@router.post("/cafes/{cafe_id}/setup-photos/presign", status_code=status.HTTP_200_OK)
async def presign_setup_photo_upload(
    cafe_id: UUID,
    payload: PhotoPresignRequest,
    cafe: Cafe = Depends(require_cafe_ownership),
):
    """Presigned upload for a photo of one setup (PS5, PC, VR...). Kept apart from
    the café gallery so a full gallery never stops an owner adding setup photos.
    The photo is attached to the setup when the owner saves it (tier update)."""
    from app.services.storage_service import create_presigned_upload

    return {"success": True, "data": create_presigned_upload(cafe.id, payload.content_type)}


@router.delete("/cafes/{cafe_id}/photos", status_code=status.HTTP_200_OK)
async def delete_cafe_photo(
    cafe_id: UUID,
    payload: PhotoDeleteRequest,
    cafe: Cafe = Depends(require_cafe_ownership),
    db: AsyncSession = Depends(get_db)
):
    """Remove a photo from the café's gallery and delete the S3 object if it belongs to us."""
    from app.services.storage_service import key_from_url, delete_object

    current_photos = list(cafe.photos) if isinstance(cafe.photos, list) else []

    def _url_of(p):
        return p.get("url") if isinstance(p, dict) else p

    if not any(_url_of(p) == payload.url for p in current_photos):
        raise NotFoundException("Photo not found on this café")

    cafe.photos = [p for p in current_photos if _url_of(p) != payload.url]
    await db.commit()

    key = key_from_url(payload.url)
    if key:
        delete_object(key)

    return {
        "success": True,
        "data": {
            "photos": cafe.photos
        }
    }


@router.post("/cafes/{cafe_id}/menu-photos/presign", status_code=status.HTTP_200_OK)
async def presign_menu_photo_upload(
    cafe_id: UUID,
    payload: PhotoPresignRequest,
    cafe: Cafe = Depends(require_cafe_ownership),
):
    """Issue a short-lived, cafe-scoped presigned URL for a menu photo upload."""
    from app.services.storage_service import create_presigned_upload

    existing_count = len(cafe.menu_photos) if isinstance(cafe.menu_photos, list) else 0
    if existing_count >= settings.CAFE_PHOTO_MAX_COUNT:
        raise BadRequestException(f"A café can have at most {settings.CAFE_PHOTO_MAX_COUNT} menu photos")

    result = create_presigned_upload(cafe.id, payload.content_type)
    return {
        "success": True,
        "data": result
    }


@router.delete("/cafes/{cafe_id}/menu-photos", status_code=status.HTTP_200_OK)
async def delete_menu_photo(
    cafe_id: UUID,
    payload: PhotoDeleteRequest,
    cafe: Cafe = Depends(require_cafe_ownership),
    db: AsyncSession = Depends(get_db)
):
    """Remove a menu photo from the café and delete the S3 object if it belongs to us."""
    from app.services.storage_service import key_from_url, delete_object

    current_photos = list(cafe.menu_photos) if isinstance(cafe.menu_photos, list) else []
    if payload.url not in current_photos:
        raise NotFoundException("Menu photo not found on this café")

    cafe.menu_photos = [p for p in current_photos if p != payload.url]
    await db.commit()

    key = key_from_url(payload.url)
    if key:
        delete_object(key)

    return {"success": True, "data": {"menuPhotos": cafe.menu_photos}}


@router.post("/bookings/{booking_id}/cancel", status_code=status.HTTP_200_OK)
async def cancel_booking_as_owner(
    booking_id: UUID,
    reason: Optional[str] = Body(None, embed=True),
    current_user: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    """Cancel a booking as cafe owner. Follows payment_status-aware cancellation rules."""
    booking_repo = BookingRepository(db)
    cafe_repo = CafeRepository(db)
    tier_repo = HardwareTierRepository(db)
    
    booking = await booking_repo.get_by_id(booking_id)
    if not booking:
        raise NotFoundException("Booking not found", error_code="BOOKING_NOT_FOUND")
    
    cafe = await cafe_repo.get_by_id(booking.cafe_id)
    if not cafe or str(cafe.owner_id) != str(current_user.id):
        raise ForbiddenException("You can only cancel bookings for your own café", error_code="NOT_CAFE_OWNER")
    
    if booking.status not in (BookingStatus.PENDING_PAYMENT, BookingStatus.CONFIRMED):
        raise BadRequestException(
            f"Cannot cancel booking with status '{booking.status.value}'",
            error_code="INVALID_BOOKING_STATUS"
        )
    
    now_utc = datetime.now(timezone.utc)
    # No 2-hour-before-session cutoff here: that window protects the café from
    # last-minute cancellations BY THE GAMER. When the owner is the one cancelling
    # (hardware failure, venue issue, etc.) the gamer didn't choose this and should
    # always be able to be cancelled + refunded, no matter how close to session time.
    was_confirmed = booking.status == BookingStatus.CONFIRMED

    updated = await booking_repo.update(booking_id, {
        "status": BookingStatus.CANCELLED,
        "cancelled_at": now_utc,
        "cancellation_reason": reason or "Cancelled by cafe owner"
    })

    if was_confirmed:
        try:
            from app.services.payment_service import PaymentService
            from app.repositories.payment_repository import PaymentRepository

            payment_repo = PaymentRepository(db)
            payment_service = PaymentService(payment_repo, booking_repo)
            await payment_service.process_refund(booking_id, current_user.id)
        except Exception as e:
            from app.core.logging import logger
            logger.error(f"Failed to process refund for owner-cancelled booking {booking_id}: {e}")

    return {
        "success": True,
        "data": {
            "booking": {
                "id": str(updated.id),
                "status": updated.status.value,
                "cancelledAt": updated.cancelled_at.isoformat() if updated.cancelled_at else None
            },
            "message": "Booking cancelled successfully"
        }
    }


async def _release_pending_booking(
    booking_id: UUID,
    reason: Optional[str],
    current_user: User,
    db: AsyncSession,
    is_admin: bool = False,
) -> dict:
    """Shared by the owner and admin release endpoints. Never deletes the
    booking or touches historical payment records — only transitions
    PENDING_PAYMENT -> RELEASED_BY_OWNER so it stops counting toward
    capacity immediately (see booking_repository.get_overlapping_bookings_count),
    while released_by/released_at/release_reason keep it fully auditable.

    Row-locks the booking (get_by_id_with_lock) so this can't interleave
    with payment_service.verify_payment/handle_webhook confirming the same
    booking concurrently — whichever transaction commits first wins, and
    the other observes the fresh status once it acquires the lock. A late
    Razorpay confirmation arriving after release is refunded, not
    confirmed (see payment_service.py's RELEASED_BY_OWNER branches)."""
    booking_repo = BookingRepository(db)
    cafe_repo = CafeRepository(db)

    booking = await booking_repo.get_by_id_with_lock(booking_id)
    if not booking:
        raise NotFoundException("Booking not found", error_code="BOOKING_NOT_FOUND")

    if not is_admin:
        cafe = await cafe_repo.get_by_id(booking.cafe_id)
        if not cafe or str(cafe.owner_id) != str(current_user.id):
            raise ForbiddenException("You can only release bookings for your own café", error_code="NOT_CAFE_OWNER")

    if booking.status != BookingStatus.PENDING_PAYMENT:
        raise BadRequestException(
            f"Cannot release booking with status '{booking.status.value}' — only bookings awaiting payment can be released",
            error_code="INVALID_BOOKING_STATUS"
        )

    now_utc = datetime.now(timezone.utc)
    updated = await booking_repo.update(booking_id, {
        "status": BookingStatus.RELEASED_BY_OWNER,
        "released_by": current_user.id,
        "released_at": now_utc,
        "release_reason": reason or ("Released by admin" if is_admin else "Released by café owner — customer had not completed payment")
    })

    return {
        "success": True,
        "data": {
            "booking": {
                "id": str(updated.id),
                "status": updated.status.value,
                "releasedAt": updated.released_at.isoformat() if updated.released_at else None,
                "releaseReason": updated.release_reason
            },
            "message": "Slot released and made available again"
        }
    }


@router.patch("/bookings/{booking_id}/release", status_code=status.HTTP_200_OK)
async def release_pending_booking(
    booking_id: UUID,
    reason: Optional[str] = Body(None, embed=True),
    current_user: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    """Manually release a PENDING_PAYMENT booking's held slot before the
    natural 15-minute TTL — e.g. the owner can see in person the customer
    isn't paying and doesn't want to wait. See _release_pending_booking for
    the safety details."""
    return await _release_pending_booking(booking_id, reason, current_user, db, is_admin=False)


# Placeholder domain the seeded lead-listing accounts ship with. These addresses
# do not exist, so an account still on one has not been handed over yet.
LEAD_PLACEHOLDER_DOMAIN = "@khel-o.com"


@router.post("/cafe/claim", status_code=status.HTTP_200_OK)
async def claim_lead_listing(
    current_owner: User = Depends(require_cafe_owner),
    db: AsyncSession = Depends(get_db)
):
    """Turn a lead listing into a real, bookable cafe.

    A lead listing is a real business we listed from public information without
    asking. Claiming is the venue taking ownership, so it is also the point the
    "Booking soon" badge comes off. Two preconditions are enforced here rather
    than in the UI, because the UI is not the security or honesty boundary:

    1. The account must be off its @khel-o.com handover placeholder. Those
       addresses do not exist; while the account is still on one, nobody has
       proved they are the venue.
    2. The cafe must have real capacity. Most seeded cafes carry zero tiers
       because no hardware was ever confirmed, and seeded tiers have
       app_bookable_seats=0. Flipping the flag without opening capacity would
       replace an honest "Booking soon" with a bookable listing that can never
       return a slot -- worse for the player than saying nothing.

    Resolves the cafe from the authenticated owner rather than taking a cafe_id
    in the path, matching the other /cafe/* endpoints here and leaving no id for
    a caller to tamper with.
    """
    stmt = select(Cafe).where(Cafe.owner_id == current_owner.id).order_by(Cafe.created_at.desc())
    cafe = (await db.execute(stmt)).scalars().first()
    if not cafe:
        raise NotFoundException("Café not found", error_code="CAFE_NOT_FOUND")

    # Idempotent: a double-submit from the claim form is a no-op, and must not
    # re-scale seats the owner may have since tuned down by hand.
    if not cafe.is_lead_listing:
        return {
            "success": True,
            "data": {
                "isLeadListing": False,
                "bookableStations": cafe.bookable_stations,
                "alreadyClaimed": True,
            }
        }

    if current_owner.email.endswith(LEAD_PLACEHOLDER_DOMAIN):
        raise BadRequestException(
            message="Set your own email address and password before opening bookings.",
            error_code="CLAIM_REQUIRES_REAL_EMAIL",
        )

    # A café that came through the details form opens for bookings when KHEL-O taps Go live, not before.
    from app.models.acquisition import AcquisitionRecord
    given = (await db.execute(select(AcquisitionRecord.id).where(AcquisitionRecord.cafe_id == cafe.id, AcquisitionRecord.handed_over_at.is_not(None)))).first()
    if given:
        raise ForbiddenException(message="KHEL-O opens bookings for your café after a last check. We'll tell you the moment it's live.", error_code="KHELO_GOES_LIVE")

    tier_repo = HardwareTierRepository(db)
    tiers = await tier_repo.get_by_cafe_id(cafe.id)
    total_seats = sum(t.total_seats for t in tiers) if tiers else 0
    if total_seats <= 0:
        raise BadRequestException(
            message="Add your stations and their hourly rate before opening bookings.",
            error_code="CLAIM_REQUIRES_HARDWARE",
        )

    cafe.is_lead_listing = False

    # Seats were held at 0 for the whole lead-listing period, so the claim has
    # to open them or the cafe is bookable in name only. Mirrors the resume
    # branch of /cafe/bookings-pause: 70% of total to leave walk-in headroom,
    # proportionally spread across tiers, never overriding a locked tier.
    if cafe.bookable_stations == 0:
        cafe.bookable_stations = max(1, round(total_seats * 0.7))
        cafe.app_bookable_seats = cafe.bookable_stations
        ratio = cafe.bookable_stations / total_seats
        for t in tiers:
            if t.app_bookable_seats_locked:
                continue
            scaled = max(0, min(t.total_seats, round(t.total_seats * ratio)))
            if scaled == 0 and t.total_seats >= 1:
                scaled = 1
            await tier_repo.update(t.id, {"app_bookable_seats": scaled})

    await db.commit()
    await db.refresh(cafe)
    from app.services import waitlist_mailer
    waitlist_mailer.schedule_launch_notifications(cafe.id)

    return {
        "success": True,
        "data": {
            "isLeadListing": cafe.is_lead_listing,
            "bookableStations": cafe.bookable_stations,
            "alreadyClaimed": False,
        }
    }
