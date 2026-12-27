from pydantic import BaseModel, ConfigDict, Field
from typing import Optional, List, Dict, Any
from uuid import UUID
from datetime import datetime, date, time
from app.models.cafe import VerificationStatus
from app.models.user import UserRole
from app.models.booking import BookingStatus
from app.schemas.cafe import CafeResponse
from app.schemas.user import UserResponse

def to_camel(string: str) -> str:
    components = string.split('_')
    return components[0] + ''.join(x.title() for x in components[1:])

class AdminAnalyticsResponse(BaseModel):
    total_cafes: int
    cafes_by_status: Dict[str, int]
    total_users: int
    users_by_role: Dict[str, int]
    total_bookings_this_month: int
    total_revenue_this_month: float
    total_bookings_all_time: int
    total_revenue_all_time: float
    top_cafes_this_month: List[Dict[str, Any]]

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class AdminCafeListItem(CafeResponse):
    owner_email: str

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True
    )

class AdminCafeDetailResponse(CafeResponse):
    ask_first: bool = True      # admins only: players ask for a slot here instead of booking it straight away
    business_pan: Optional[str] = None
    gstin: Optional[str] = None
    legal_document_url: Optional[str] = None
    bank_account_number: Optional[str] = None
    bank_ifsc: Optional[str] = None
    account_holder_name: Optional[str] = None
    upi_vpa: Optional[str] = None
    payment_qr_url: Optional[str] = None
    payout_verification_status: Optional[str] = None
    verified_name: Optional[str] = None
    cancellation_policy: Optional[str] = None
    house_rules: List[str] = Field(default_factory=list)
    social_links: Dict[str, Any] = Field(default_factory=dict)
    draft_data: Dict[str, Any] = Field(default_factory=dict)
    owner: Optional[UserResponse] = None

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True
    )

class UserRoleUpdateRequest(BaseModel):
    role: str = Field(..., description="Target role: 'gamer', 'cafe_owner', or 'admin'")

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class CafeVerifyAdminRequest(BaseModel):
    status: VerificationStatus
    reason: Optional[str] = None

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class AdminBookingListItem(BaseModel):
    id: UUID
    booking_reference: str
    gamer_id: UUID
    cafe_id: UUID
    hardware_tier_id: UUID
    session_date: date
    start_time: time
    end_time: time
    duration_hours: float
    # How many setups were held and how many people are playing: without these a 2-player hour looks like a wrong price.
    seats_count: int = 1
    players_count: Optional[int] = None
    is_room: bool = False
    game: Optional[str] = None
    notes: Optional[str] = None
    base_amount: float
    discount_amount: float
    gateway_fee: float
    total_amount: float
    status: BookingStatus
    promotion_id: Optional[UUID] = None
    qr_code_url: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    # base_amount - discount_amount = owner_settlement_amount (what the café
    # is owed); platform_fee_amount = what KHELO earns; khelo_discount = KHEL-O's
    # own ₹1 price drop, which it pays the café. settlement + fee - khelo_discount
    # = total_amount (what the customer paid). None on rows with no fee record.
    owner_settlement_amount: Optional[float] = None
    platform_fee_amount: Optional[float] = None
    # Paid bookings with a usable number: {kind: before|during|after, url, sentAt}. See services/booking_whatsapp.py.
    whatsapp: Optional[dict] = None
    khelo_discount: float = 0.0
    first_booking_offer: bool = False
    offer_title: Optional[str] = None
    campaign_name: Optional[str] = None

    gamer_email: str
    gamer_name: str
    cafe_name: str
    tier_name: str

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True
    )
