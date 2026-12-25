import uuid
from datetime import date, datetime, timezone, time
from typing import Any
from sqlalchemy import event, or_, select, String, Text, Boolean, Date, DateTime, Enum, ForeignKey, Numeric, Integer, Time, JSON
from sqlalchemy.orm import Mapped, mapped_column
import enum

from app.database import Base
from app.core.slug import cafe_base_slug, unique_slug

class VerificationStatus(str, enum.Enum):
    DRAFT = "draft"
    PENDING = "pending"
    VERIFIED = "verified"
    REJECTED = "rejected"
    SUSPENDED = "suspended"
    CHANGES_REQUESTED = "changes_requested"

class Cafe(Base):
    __tablename__ = "cafes"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Public URL key (/cafe/<slug>). Set once on insert and never changed on
    # rename, so shared and indexed links keep working.
    slug: Mapped[str | None] = mapped_column(String(160), unique=True, index=True, nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    address_line1: Mapped[str] = mapped_column(String(255), nullable=False)
    address_line2: Mapped[str | None] = mapped_column(String(255), nullable=True)
    city: Mapped[str] = mapped_column(String(100), nullable=False)
    state: Mapped[str] = mapped_column(String(100), nullable=False)
    pincode: Mapped[str] = mapped_column(String(10), nullable=False)
    # Nullable FK into the owner-populated locations picklist (see
    # app/models/location.py). city/state/pincode above stay the source of
    # truth for discovery filtering; this just links a café to the
    # normalized location record it was created/edited from, where known.
    location_id: Mapped[int | None] = mapped_column(ForeignKey("locations.id"), nullable=True)
    latitude: Mapped[float | None] = mapped_column(Numeric(10, 7), nullable=True)
    longitude: Mapped[float | None] = mapped_column(Numeric(10, 7), nullable=True)
    google_maps_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    phone_number: Mapped[str] = mapped_column(String(20), nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    opening_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    closing_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    verification_status: Mapped[VerificationStatus] = mapped_column(
        Enum(VerificationStatus, values_callable=lambda x: [e.value for e in x]),
        default=VerificationStatus.PENDING,
        nullable=False
    )
    rejection_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_emergency_mode: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    total_seats: Mapped[int | None] = mapped_column(Integer, nullable=True)
    app_bookable_seats: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reserved_walkin_seats: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    bookable_stations: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    bookings_paused: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    payout_on_hold: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    payout_hold_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Listed by KHEL-O from research; the venue has not yet agreed to take
    # bookings. Deliberately NOT part of the customer search filter in
    # cafe_repository.search -- these cafés must stay visible (that is the
    # whole point), while booking creation rejects them.
    is_lead_listing: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # On: nobody books this café straight away. The player asks, an admin checks with the café and allows it.
    # New cafés start with it on; only admins change it (admin_cafe_edit.py).
    ask_first: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true", nullable=False)
    # Outreach target shown to visitors as "X / goal requested" on a lead
    # listing's waitlist — tunable per café so outreach can set a lower bar
    # for a café they're already mid-conversation with.
    waitlist_goal: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    # Sales profile for a lead listing (admin only, except rigs/games once confirmed by phone).
    # lead_status: new | contacted | interested | onboarding | joined | declined | dead
    lead_status: Mapped[str] = mapped_column(String(16), default="new", server_default="new", nullable=False, index=True)
    lead_owner_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    lead_owner_phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    lead_instagram: Mapped[str | None] = mapped_column(String(80), nullable=True)
    lead_ig_followers: Mapped[int | None] = mapped_column(Integer, nullable=True)
    lead_website: Mapped[str | None] = mapped_column(String(255), nullable=True)
    lead_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    lead_sources: Mapped[list[Any]] = mapped_column(JSON, default=list, nullable=False)
    # Set when KHEL-O phoned the café and confirmed what it has; the café page then says "Confirmed by phone".
    lead_rigs_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # {"gta6": "yes|no|unknown", "valorant": ..., "gta5": ...}: only shown to players once rigs are confirmed.
    lead_games: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    lead_last_contacted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    lead_next_follow_up: Mapped[date | None] = mapped_column(Date, nullable=True)
    amenities: Mapped[dict[str, Any]] = mapped_column(JSON, default=list, nullable=False)
    # Owner-stated prices that change by time or day ({"slots":[...],"weekendDifferent":bool,"types":[...]}). Shown on the page; bookings
    # still charge the hourly price until the pricing engine learns time bands.
    time_prices: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    photos: Mapped[dict[str, Any]] = mapped_column(JSON, default=list, nullable=False)
    supported_games: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    menu_photos: Mapped[dict[str, Any]] = mapped_column(JSON, default=list, nullable=False)
    business_pan: Mapped[str | None] = mapped_column(String(20), nullable=True)
    gstin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    legal_document_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    cancellation_policy: Mapped[str | None] = mapped_column(Text, nullable=True)
    house_rules: Mapped[dict[str, Any]] = mapped_column(JSON, default=list, nullable=False)
    social_links: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    draft_data: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    booking_cap_total: Mapped[float] = mapped_column(Numeric(10, 2), default=0.00, nullable=False)
    booking_cap_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc), nullable=False)


@event.listens_for(Cafe, "before_insert")
def _assign_slug(mapper, connection, target: Cafe) -> None:
    if target.slug:
        return
    base = cafe_base_slug(target.name, target.city)
    taken = set(connection.execute(
        select(Cafe.slug).where(or_(Cafe.slug == base, Cafe.slug.like(f"{base}-%")))
    ).scalars())
    target.slug = unique_slug(base, taken)
