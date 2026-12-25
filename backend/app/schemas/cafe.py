from pydantic import BaseModel, Field, ConfigDict, computed_field, field_validator
from typing import Optional, List, Dict, Any
from uuid import UUID
from datetime import datetime, time
from app.models.cafe import VerificationStatus
from app.schemas.hardware_tier import HardwareTierResponse
from app.constants import validate_city, validate_google_maps_url

def to_camel(string: str) -> str:
    components = string.split('_')
    return components[0] + ''.join(x.title() for x in components[1:])

def _parse_time_flexibly(v: Any) -> Any:
    if v == "" or v is None:
        return None
    if isinstance(v, str):
        v_clean = v.strip().upper()
        if "AM" in v_clean or "PM" in v_clean:
            try:
                return datetime.strptime(v_clean, "%I:%M %p").time()
            except ValueError:
                try:
                    return datetime.strptime(v_clean, "%I %p").time()
                except ValueError:
                    pass
    return v

class CafeBase(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    description: Optional[str] = None
    address_line1: str = Field(..., max_length=255)
    address_line2: Optional[str] = Field(None, max_length=255)
    city: str = Field(..., max_length=100)
    state: str = Field(..., max_length=100)
    pincode: str = Field(..., max_length=10)
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    google_maps_url: Optional[str] = None
    phone_number: str = Field(..., max_length=20)
    email: Optional[str] = Field(None, max_length=255)
    opening_time: Optional[time] = None
    closing_time: Optional[time] = None
    total_seats: Optional[int] = Field(None, ge=1)
    amenities: List[str] = Field(default_factory=list)
    supported_games: Dict[str, List[str]] = Field(default_factory=dict)
    photos: List[Dict[str, str]] = Field(default_factory=list)
    menu_photos: List[str] = Field(default_factory=list)

    @field_validator("opening_time", "closing_time", mode="before")
    @classmethod
    def parse_time_flexibly(cls, v: Any) -> Any:
        return _parse_time_flexibly(v)

    @field_validator("city")
    @classmethod
    def _validate_city(cls, v: str) -> str:
        return validate_city(v)

    @field_validator("google_maps_url")
    @classmethod
    def _validate_google_maps_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_google_maps_url(v)

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class CafeCreate(CafeBase):
    pass

CafeCreateRequest = CafeCreate

class CafeUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    description: Optional[str] = None
    address_line1: Optional[str] = Field(None, max_length=255)
    address_line2: Optional[str] = Field(None, max_length=255)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    pincode: Optional[str] = Field(None, max_length=10)
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    google_maps_url: Optional[str] = None
    phone_number: Optional[str] = Field(None, max_length=20)
    email: Optional[str] = Field(None, max_length=255)
    opening_time: Optional[time] = None
    closing_time: Optional[time] = None
    total_seats: Optional[int] = Field(None, ge=1)
    amenities: Optional[List[str]] = None
    photos: Optional[List[str]] = None
    is_active: Optional[bool] = None

    @field_validator("city")
    @classmethod
    def _validate_city(cls, v: Optional[str]) -> Optional[str]:
        return validate_city(v) if v is not None else v

    @field_validator("google_maps_url")
    @classmethod
    def _validate_google_maps_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_google_maps_url(v)

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

CafeUpdateRequest = CafeUpdate

class CafeVerifyRequest(BaseModel):
    status: VerificationStatus

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class CafeListItem(BaseModel):
    id: UUID
    slug: Optional[str] = None
    name: str
    # The locality ("Kompally") when the café keeps one in its second address line.
    address_line2: Optional[str] = None
    # When the café last changed (hours, prices, photos, details). Used for the sitemap's lastmod.
    updated_at: Optional[datetime] = None
    city: str
    state: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    average_rating: float = 0.0
    total_reviews: int = 0
    starting_price: Optional[float] = None
    tier_names: List[str] = Field(default_factory=list)
    platforms: List[str] = Field(default_factory=list)
    activity_kinds: List[str] = Field(default_factory=list)
    # Any active setup lets friends share one console (co-op pricing).
    has_coop: bool = False
    # Some setup here runs GTA 6 (PS5 / PS5 Pro / Xbox Series): the card shows a "Plays GTA 6" chip.
    has_gta6: bool = False
    # Normalized activity keys (app/core/activities.py) — what the filters use.
    activities: List[str] = Field(default_factory=list)
    # Taxonomy style keys the café offers ("pool.american"), for style filters.
    styles: List[str] = Field(default_factory=list)
    # True only when every active tier has a confirmed real platform. See
    # cafe_repository.py's computation and lib/platformTags.ts's consumer.
    platforms_complete: bool = False
    photos: List[Dict[str, str]] = Field(default_factory=list)
    amenities: List[str] = Field(default_factory=list)
    has_active_promotion: bool = False
    # The one deal shown on the explore card ({label, when, slotsRemaining,
    # isLiveNow, endsAt}); None when the café has no offer running.
    best_offer: Optional[Dict[str, Any]] = None
    # App-bookable stations free right now; None when closed, paused or a lead
    # listing (the card then shows no live count).
    free_now: Optional[int] = None
    verification_status: VerificationStatus
    is_active: bool
    opening_time: Optional[time] = None
    closing_time: Optional[time] = None
    # Listed from research; not bookable until the venue claims it.
    is_lead_listing: bool = False
    # Approved, and its owner is on KHEL-O; only the Go live switch is left. Never ask players to vote for it.
    booking_opens_soon: bool = False
    # True count. The '>= 5' hide-below rule is applied by the card, not here.
    waitlist_count: int = 0
    # The café's own vote target, so the card's progress bar matches its page.
    waitlist_goal: int = 30

    @field_validator("opening_time", "closing_time", mode="before")
    @classmethod
    def parse_time_flexibly(cls, v: Any) -> Any:
        return _parse_time_flexibly(v)

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True
    )

class CafeResponse(CafeBase):
    id: UUID
    slug: Optional[str] = None
    owner_id: UUID
    verification_status: VerificationStatus
    is_active: bool
    is_emergency_mode: bool = False
    bookings_paused: bool = False
    # Drives the café detail page's notify-me panel in place of the booking bar.
    # Without it here the search serializer reported the flag but the detail
    # response did not, so a lead listing opened as an ordinary café with a
    # booking bar that could never produce a slot.
    is_lead_listing: bool = False
    booking_opens_soon: bool = False
    # The setup that shows a live free-PC count (café linked to CafeSynk); None for everyone else.
    live_pc_tier_id: Optional[UUID] = None
    # Set when KHEL-O phoned the café and confirmed its setups; the page then says "Confirmed by phone".
    lead_rigs_confirmed_at: Optional[datetime] = None
    # {"gta6": "yes|no|unknown", ...}. Only meaningful (and only shown) once rigs are confirmed.
    lead_games: Dict[str, Any] = Field(default_factory=dict)
    # Prices that change by time of day / weekday vs weekend, as the owner stated them (shown on the page; bookings charge the hourly price).
    time_prices: Optional[Dict[str, Any]] = None
    average_rating: float = 0.0
    total_reviews: int = 0
    booking_cap_total: float = 0.0
    booking_cap_count: int = 0
    tiers: List[HardwareTierResponse] = Field(default_factory=list)
    active_promotions: List[Dict[str, Any]] = Field(default_factory=list)
    recent_reviews: List[Dict[str, Any]] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

    @computed_field  # type: ignore[prop-decorator]
    @property
    def has_gta6(self) -> bool:
        return any(t.runs_gta6 for t in self.tiers)

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True
    )

class CafeListResponse(BaseModel):
    items: List[CafeListItem]
    total: int
    page: int
    page_size: int
    total_pages: int

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True
    )
