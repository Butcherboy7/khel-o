"""Counter (point of sale) records: walk-in sessions, food/other sales, and the nightly close.

Walk-ins are NOT bookings (no gamer account), but they take seats from the same
tier, so booking_repository.get_overlapping_bookings_count adds them in. One
availability maths for online, drops and the Counter.
"""
import uuid
from datetime import datetime, timezone, date, time
from sqlalchemy import String, Integer, Numeric, Date, Time, DateTime, ForeignKey, JSON, Text, Boolean, UniqueConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def _now():
    return datetime.now(timezone.utc)


class CounterSession(Base):
    __tablename__ = "counter_sessions"
    __table_args__ = (Index("ix_counter_sessions_cafe_date", "cafe_id", "session_date"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), nullable=False)
    tier_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("hardware_tiers.id"), nullable=False, index=True)
    machine_no: Mapped[int] = mapped_column(Integer, nullable=False)
    guest_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    guest_phone: Mapped[str | None] = mapped_column(String(15), nullable=True)
    session_date: Mapped[date] = mapped_column(Date, nullable=False)
    # Wall clock in IST, like bookings. For open sessions end_time is the rolling hold, not a promise.
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time] = mapped_column(Time, nullable=False)
    kind: Mapped[str] = mapped_column(String(10), default="timed", server_default="timed", nullable=False)  # timed|open|day
    status: Mapped[str] = mapped_column(String(12), default="playing", server_default="playing", nullable=False)  # held|playing|finished|cancelled
    planned_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    controllers: Mapped[int] = mapped_column(Integer, default=1, server_default="1", nullable=False)
    bill_amount: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)  # final, after discount; set at end
    # An agreed price per hour for this customer (an influencer's code, a friend): null = the setup's own price.
    rate_per_hour: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)
    rate_reason: Mapped[str | None] = mapped_column(String(40), nullable=True)   # why: influencer, friend, coupon...
    discount_amount: Mapped[float] = mapped_column(Numeric(10, 2), default=0, server_default="0", nullable=False)
    discount_reason: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # [{"mode":"cash|upi|card","amt":150,"at":"iso","stage":"start|during|end|later"}]
    payments: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    # Advance reservation for someone the café knows (owner|friend|regular|other). Free, no money taken,
    # and the seat goes back to online booking if they have not come 15 minutes after the start time.
    reserved_for: Mapped[str | None] = mapped_column(String(12), nullable=True)
    # Set when the café sent a pay link for this reservation and the customer started booking on Khelo:
    # from then on the booking is the truth (time, length, money) and this row stops holding a seat of its own.
    linked_booking_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("bookings.id", ondelete="SET NULL"), nullable=True)
    # When the café's pay link stops holding the seat (None = no expiry, the usual 15-minute no-show rule applies).
    pay_link_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # "Until they leave" walk-ins have no end time. When the café asks and the customer says when they will go,
    # that time is kept here so Khelo can show the machine free from then on (None = nobody has said).
    leave_by: Mapped[time | None] = mapped_column(Time, nullable=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now, nullable=False)


class CounterSale(Base):
    """Food, drinks or anything else sold at the counter. No stock, no menu."""
    __tablename__ = "counter_sales"
    __table_args__ = (Index("ix_counter_sales_cafe_date", "cafe_id", "sale_date"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), nullable=False)
    sale_date: Mapped[date] = mapped_column(Date, nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False)  # food|drinks|other
    amount: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    mode: Mapped[str] = mapped_column(String(10), nullable=False)  # cash|upi|card
    note: Mapped[str | None] = mapped_column(String(120), nullable=True)
    cancelled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class CounterDayClose(Base):
    __tablename__ = "counter_day_closes"
    __table_args__ = (UniqueConstraint("cafe_id", "close_date", name="uq_counter_day_close"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), nullable=False)
    close_date: Mapped[date] = mapped_column(Date, nullable=False)
    counted_cash: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    expected_cash: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    closed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    closed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class CounterHold(Base):
    """The café takes machines off the table for a stretch of time: an event, a private booking, a tournament.
    It feeds the same seat maths as online booking, so Khelo cannot sell those seats, and when `show_public`
    is on customers see the reason instead of a silent "sold out"."""
    __tablename__ = "counter_holds"
    __table_args__ = (Index("ix_counter_holds_tier_date", "tier_id", "hold_date"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    group_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)   # one event over several setups shares it
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), nullable=False)
    tier_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("hardware_tiers.id"), nullable=False)
    machine_nos: Mapped[list | None] = mapped_column(JSON, nullable=True)     # None = every working machine of the setup
    seats: Mapped[int] = mapped_column(Integer, nullable=False)               # how many machines this takes
    hold_date: Mapped[date] = mapped_column(Date, nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time] = mapped_column(Time, nullable=False)
    reason: Mapped[str] = mapped_column(String(80), nullable=False)
    show_public: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true", nullable=False)
    status: Mapped[str] = mapped_column(String(10), default="active", server_default="active", nullable=False)  # active|cancelled
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class CounterMenuItem(Base):
    """A café's own food and drinks list, typed in by the owner. Only a shortcut for the sale sheet:
    the price on a sale can always be typed over (a referral discount, a one-day offer)."""
    __tablename__ = "counter_menu_items"
    __table_args__ = (Index("ix_counter_menu_cafe", "cafe_id", "is_active"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    price: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    category: Mapped[str] = mapped_column(String(20), default="food", server_default="food", nullable=False)  # food|drinks|other
    section: Mapped[str | None] = mapped_column(String(30), nullable=True)  # the menu's own heading: Soup, Pizza, Shakes...
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
