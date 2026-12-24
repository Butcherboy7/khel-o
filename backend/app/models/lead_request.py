"""Slot requests for "Booking soon" (lead) cafés.

A lead café hasn't joined KHEL-O, so there is no inventory to allow against and no payment through us.
The player asks; the founder phones the café; the answer goes back to the player. On a yes the player gets a
hold code to show at the counter and pays the café directly.
status: requested | available | unavailable | alternative | not_joined | expired | cancelled
"""
import uuid
from datetime import date, datetime, time, timezone

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, JSON, String, Text, Time
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class LeadSlotRequest(Base):
    __tablename__ = "lead_slot_requests"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    reference: Mapped[str] = mapped_column(String(12), unique=True, index=True, nullable=False)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id"), nullable=False, index=True)
    # Set when the café's rigs are known and the player picked one; null when we don't know the rigs yet.
    tier_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("hardware_tiers.id"), nullable=True)
    # What the player wants: pc | ps5 | xbox | vr | any (used when no rig was picked).
    platform_pref: Mapped[str] = mapped_column(String(12), nullable=False, default="any", server_default="any")
    game: Mapped[str | None] = mapped_column(String(40), nullable=True)
    session_date: Mapped[date] = mapped_column(Date, nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    hours: Mapped[float] = mapped_column(Float, nullable=False, default=2.0)
    seats: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    status: Mapped[str] = mapped_column(String(12), nullable=False, default="requested", index=True)
    hold_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    hold_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    admin_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    suggestion: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # After the session: did the player go? null = not asked / not answered. This is the pitch's proof.
    attended: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)


class LeadCallLog(Base):
    """One line per sales touch on a lead café: a call, a WhatsApp, a note. Admin-only."""
    __tablename__ = "lead_call_logs"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), nullable=False, index=True)
    admin_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    # call_connected | no_answer | whatsapp_sent | wrong_number | note | slot_checked | player_told
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Structured extras for the acquisition workspace: {callbackAt, preferredTime, from, to, diff}
    meta: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
