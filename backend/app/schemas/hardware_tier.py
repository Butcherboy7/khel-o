from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator, AliasChoices, computed_field
from typing import Optional, Dict, Any, List
from uuid import UUID
from datetime import datetime
from app.models.hardware_tier import PlatformType, TierType
from app.core.fps_estimate import expected_fps as _expected_fps, console_info as _console_info
from app.core.duration import allowed_minutes as _allowed_minutes, DEFAULT_LONGEST, MAX_BOOKING_CHOICES, PACKAGE_LENGTHS


def check_length_rules(
    min_booking_minutes: int,
    max_booking_minutes: Optional[int],
    default_booking_minutes: Optional[int],
    length_prices: Optional[Dict[int, float]],
) -> Optional[str]:
    """The longest-booking / package-price rules, shared by create (schema)
    and update (re-checked on the merged row in HardwareTierService).
    Returns the problem in plain words, or None when it all fits."""
    if max_booking_minutes is not None and max_booking_minutes not in MAX_BOOKING_CHOICES:
        return "Longest booking must be between 1 and 12 hours, in 30-minute steps"
    longest = max_booking_minutes or DEFAULT_LONGEST
    if default_booking_minutes is not None and default_booking_minutes > longest:
        return "Checkout can't start on a length longer than the longest booking"
    for minutes, price in (length_prices or {}).items():
        if minutes not in PACKAGE_LENGTHS:
            return "Package prices can be set for 1 hr 30 up to 12 hours, in 30-minute steps"
        if minutes > longest:
            return "A package price is set for a length longer than the longest booking"
        if price is None or price <= 0 or price > 1_000_000:
            return "Package prices must be more than ₹0"
    return None

def to_camel(string: str) -> str:
    components = string.split('_')
    return components[0] + ''.join(x.title() for x in components[1:])

class HardwareTierBase(BaseModel):
    name: Optional[str] = Field(None, max_length=100)
    description: Optional[str] = None
    specs: Dict[str, Any] = Field(default_factory=dict)
    total_seats: int = Field(..., gt=0)
    app_bookable_seats: int = Field(..., ge=0)
    reserved_walkin_seats: Optional[int] = Field(None, ge=0)
    preset_category: Optional[str] = Field(None, max_length=50)
    price_per_hour: float = Field(..., gt=0.0)
    platform: Optional[PlatformType] = None
    model: Optional[str] = Field(None, max_length=100)
    # Owner typed a free-text model description (the "Custom" escape hatch
    # in the model dropdown) rather than picking a fixed preset — see
    # derive_tier_display's is_custom parameter.
    is_custom_model: bool = False
    tier_type: TierType = TierType.GAMING
    activity_kind: Optional[str] = Field(None, max_length=50)
    taxonomy_key: Optional[str] = Field(None, max_length=80)
    attributes: Dict[str, Any] = Field(default_factory=dict)
    coop_enabled: bool = False
    # 8 so a private room (cabin) can hold a whole team; consoles stay 2-4 in the UI.
    coop_max_players: int = Field(2, ge=2, le=8)
    coop_extra_player_price: float = Field(0.0, ge=0.0)
    is_room: bool = False
    refresh_rate_hz: Optional[int] = Field(None, ge=24, le=1000)
    fps_overrides: Dict[str, int] = Field(default_factory=dict)
    # Only 15/30/60 are valid "shortest booking" values now — above 1 hour,
    # every setup allows 30-minute steps regardless of this field.
    min_booking_minutes: int = Field(60, ge=15, le=60)
    default_booking_minutes: Optional[int] = Field(None, ge=15, le=720)
    price_15m: Optional[float] = Field(None, gt=0.0, validation_alias=AliasChoices("price15m", "price15M", "price_15m"), serialization_alias="price15m")
    price_30m: Optional[float] = Field(None, gt=0.0, validation_alias=AliasChoices("price30m", "price30M", "price_30m"), serialization_alias="price30m")
    coop_price_30m: Optional[float] = Field(None, gt=0.0, validation_alias=AliasChoices("coopPrice30m", "coopPrice30M", "coop_price_30m"), serialization_alias="coopPrice30m")
    # Owner-set package prices, minutes -> ₹ (e.g. {120: 280, 180: 400}).
    # Empty = every length is the hourly rate x length.
    length_prices: Dict[int, float] = Field(default_factory=dict)
    # Longest session customers can book; None = 8 hours.
    max_booking_minutes: Optional[int] = Field(None, ge=60, le=720)
    # A game with its own price here, e.g. {"gta6": {"name": "GTA 6", "hour": 250, "half": null, "lengths": {"180": 650}}}.
    game_prices: Dict[str, Any] = Field(default_factory=dict)

    @field_validator("game_prices", mode="before")
    @classmethod
    def _game_prices(cls, v):
        from app.services.pricing_service import clean_game_prices
        return clean_game_prices(v)

    @model_validator(mode='after')
    def validate_seats(self) -> 'HardwareTierBase':
        if self.app_bookable_seats > self.total_seats:
            self.app_bookable_seats = self.total_seats
        if self.reserved_walkin_seats is None or (self.app_bookable_seats + self.reserved_walkin_seats != self.total_seats):
            self.reserved_walkin_seats = max(0, self.total_seats - self.app_bookable_seats)
        return self

    @model_validator(mode='after')
    def validate_duration_ladder(self) -> 'HardwareTierBase':
        if self.min_booking_minutes not in (15, 30, 60):
            raise ValueError("minBookingMinutes must be 15, 30, or 60")
        allowed = _allowed_minutes(self.min_booking_minutes)
        if self.default_booking_minutes is not None and self.default_booking_minutes not in allowed:
            raise ValueError("defaultBookingMinutes must be one of the setup's allowed lengths")
        if self.min_booking_minutes > 15 and self.price_15m is not None:
            raise ValueError("price15m only applies when shortest booking is 15 minutes")
        if self.min_booking_minutes > 30 and self.price_30m is not None:
            raise ValueError("price30m only applies when shortest booking is 15 or 30 minutes")
        if self.price_15m is not None and self.price_30m is not None and self.price_15m > self.price_30m:
            raise ValueError("price15m cannot be greater than price30m")
        if self.price_30m is not None and self.price_30m > self.price_per_hour:
            raise ValueError("price30m cannot be greater than the hourly price")
        if self.min_booking_minutes > 30 and self.coop_price_30m is not None:
            raise ValueError("coopPrice30m only applies when shortest booking is 15 or 30 minutes")
        problem = check_length_rules(
            self.min_booking_minutes, self.max_booking_minutes, self.default_booking_minutes, self.length_prices
        )
        if problem:
            raise ValueError(problem)
        return self

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class HardwareTierCreate(HardwareTierBase):
    # Create-only, never persisted as its own column and never echoed back
    # on HardwareTierResponse — whether to generate named hardware_tier_units
    # rows ("Snooker 1".."Snooker N") for this activity right now. False (the
    # default) = pooled capacity (e.g. Arcade Zone), no unit rows ever. This
    # is a one-time choice at creation; HardwareTierUpdate has no equivalent
    # field — whether a later update resyncs units is decided by whether
    # units already exist for that tier, not by a stored flag.
    individual_units: bool = False

HardwareTierCreateRequest = HardwareTierCreate

class HardwareTierUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=100)
    description: Optional[str] = None
    specs: Optional[Dict[str, Any]] = None
    total_seats: Optional[int] = Field(None, gt=0)
    app_bookable_seats: Optional[int] = Field(None, ge=0)
    reserved_walkin_seats: Optional[int] = Field(None, ge=0)
    active_seats_count: Optional[int] = Field(None, ge=0)
    preset_category: Optional[str] = Field(None, max_length=50)
    price_per_hour: Optional[float] = Field(None, gt=0.0)
    is_active: Optional[bool] = None
    platform: Optional[PlatformType] = None
    model: Optional[str] = Field(None, max_length=100)
    is_custom_model: Optional[bool] = None
    activity_kind: Optional[str] = Field(None, max_length=50)
    taxonomy_key: Optional[str] = Field(None, max_length=80)
    attributes: Optional[Dict[str, Any]] = None
    coop_enabled: Optional[bool] = None
    coop_max_players: Optional[int] = Field(None, ge=2, le=8)
    coop_extra_player_price: Optional[float] = Field(None, ge=0.0)
    is_room: Optional[bool] = None
    # Send null to clear the refresh rate; leave out to keep it.
    refresh_rate_hz: Optional[int] = Field(None, ge=24, le=1000)
    fps_overrides: Optional[Dict[str, int]] = None
    # Send [] to clear; at most 8 photos of this setup. Checked against the café in the service.
    photos: Optional[List[str]] = Field(None, max_length=8)
    min_booking_minutes: Optional[int] = Field(None, ge=15, le=60)
    default_booking_minutes: Optional[int] = Field(None, ge=15, le=720)
    price_15m: Optional[float] = Field(None, gt=0.0, validation_alias=AliasChoices("price15m", "price15M", "price_15m"), serialization_alias="price15m")
    price_30m: Optional[float] = Field(None, gt=0.0, validation_alias=AliasChoices("price30m", "price30M", "price_30m"), serialization_alias="price30m")
    coop_price_30m: Optional[float] = Field(None, gt=0.0, validation_alias=AliasChoices("coopPrice30m", "coopPrice30M", "coop_price_30m"), serialization_alias="coopPrice30m")
    # Send {} to clear every package price; leave out to keep them.
    length_prices: Optional[Dict[int, float]] = None
    # Send {} to clear every game price; leave out to keep them.
    game_prices: Optional[Dict[str, Any]] = None
    # Send null to go back to 8 hours; leave out to keep it.
    max_booking_minutes: Optional[int] = Field(None, ge=60, le=720)
    # Activity tiers only: switch between named units ("Table 1, 2…", True)
    # and one pooled count (False). Not a column — it adds or removes the
    # tier's hardware_tier_units rows. Units are never tied to bookings, so
    # switching is safe at any time.
    individual_units: Optional[bool] = Field(
        None, validation_alias=AliasChoices("individualUnits", "individual_units")
    )

    @field_validator("game_prices", mode="before")
    @classmethod
    def _game_prices(cls, v):
        from app.services.pricing_service import clean_game_prices
        return None if v is None else clean_game_prices(v)

    @model_validator(mode='after')
    def validate_seats_update(self) -> 'HardwareTierUpdate':
        total = self.total_seats
        bookable = self.app_bookable_seats
        walkin = self.reserved_walkin_seats
        if total is not None and bookable is not None and walkin is not None:
            if bookable + walkin != total:
                raise ValueError("totalSeats must equal appBookableSeats + reservedWalkinSeats")
        elif total is not None and bookable is not None and bookable > total:
            raise ValueError("appBookableSeats cannot exceed totalSeats")
        return self

    @model_validator(mode='after')
    def validate_duration_ladder_update(self) -> 'HardwareTierUpdate':
        if self.min_booking_minutes is not None and self.min_booking_minutes not in (15, 30, 60):
            raise ValueError("minBookingMinutes must be 15, 30, or 60")
        if self.price_15m is not None and self.price_30m is not None and self.price_15m > self.price_30m:
            raise ValueError("price15m cannot be greater than price30m")
        # min_booking_minutes/default_booking_minutes/price cross-field
        # consistency (e.g. price15m needs min_booking_minutes == 15) is
        # re-checked against the merged row in HardwareTierService.update_tier,
        # the same pattern PromotionService.update_promotion uses — a PATCH
        # here may not carry every field needed to validate in isolation.
        return self

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

HardwareTierUpdateRequest = HardwareTierUpdate

class HardwareTierResponse(HardwareTierBase):
    id: UUID
    cafe_id: UUID
    # Overrides HardwareTierBase's gt=0: create/update requests must specify a
    # real capacity, but persisted rows can legitimately have total_seats=0
    # for a tier whose real-world capacity was never published (see
    # seed_real_cafes.py's tier_rows_for) -- the response must still be able
    # to serialize those rows instead of raising on read.
    total_seats: int = Field(..., ge=0)
    reserved_walkin_seats: int = 0
    active_seats_count: int
    performance_rating: Optional[float] = None
    warning: Optional[str] = None
    is_active: bool
    active_promotion: Optional[Dict[str, Any]] = None
    coop_promotion: Optional[Dict[str, Any]] = None
    created_at: datetime
    updated_at: datetime
    # Not a persisted column — set explicitly by CafeService._build_cafe_response
    # from whether this tier has HardwareTierUnit child rows. Defaults to
    # "pooled" for any path that doesn't set it (e.g. non-admin responses that
    # don't need it).
    tracking_mode: str = "pooled"
    photos: List[str] = Field(default_factory=list)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def expected_fps(self) -> List[Dict[str, Any]]:
        """Per-game FPS for PC setups: the owner's number when set, otherwise an
        ESTIMATE from the GPU (each row says which). Empty for consoles/activities."""
        platform = self.platform.value if self.platform is not None else None
        if self.tier_type != TierType.GAMING:
            return []
        return _expected_fps(platform, self.specs, self.fps_overrides, self.name, self.model)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def runs_gta6(self) -> bool:
        """Can this setup run GTA 6 (PS5, PS5 Pro, Xbox Series)? Drives the GTA 6 request question at checkout."""
        from app.core.game_platforms import tier_runs_gta6
        return tier_runs_gta6(self)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def console_info(self) -> Optional[Dict[str, Any]]:
        """What this console is, in plain facts, when we recognise it."""
        if self.tier_type != TierType.GAMING:
            return None
        platform = self.platform.value if self.platform is not None else None
        return _console_info(platform, self.specs, self.name, self.model)

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True
    )

class HardwareTierListResponse(BaseModel):
    items: List[HardwareTierResponse]
    total: int
    page: int
    page_size: int

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True
    )
