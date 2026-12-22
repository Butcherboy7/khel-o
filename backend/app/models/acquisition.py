"""Café acquisition programme: one record per café an intern works on, and the follow-up tasks.

The `draft` JSON holds everything an intern collects that players would see (profile, setups, activities, photos).
It goes live only when an admin publishes it (services/listing_publisher.py). Internal sales fields (owner name,
Instagram, notes) are saved straight onto the café's existing lead_* columns.
"""
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, SmallInteger, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AcquisitionRecord(Base):
    __tablename__ = "acquisition_records"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), unique=True, nullable=False)
    assigned_to: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    priority: Mapped[int] = mapped_column(SmallInteger, default=2, server_default="2", nullable=False)
    stage: Mapped[str] = mapped_column(String(24), default="not_contacted", server_default="not_contacted", nullable=False, index=True)
    interest: Mapped[str | None] = mapped_column(String(16), nullable=True)
    research: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    draft: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    draft_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    # none | submitted | changes_requested | approved | published | rejected
    review_state: Mapped[str] = mapped_column(String(20), default="none", server_default="none", nullable=False, index=True)
    review_notes: Mapped[list[Any]] = mapped_column(JSON, default=list, nullable=False)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    owner_feedback: Mapped[list[Any]] = mapped_column(JSON, default=list, nullable=False)
    media_log: Mapped[list[Any]] = mapped_column(JSON, default=list, nullable=False)
    is_practice: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    # Who brought the café in: an intern ("intern") or the owner themselves ("self"). The claimant is the signed-in
    # account that submitted the details form; on approval the café is handed to that account.
    source: Mapped[str] = mapped_column(String(12), default="intern", server_default="intern", nullable=False)
    claimant_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    handed_over_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now, nullable=False)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)


class AcquisitionTask(Base):
    __tablename__ = "acquisition_tasks"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_to: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    # callback | promised_info | awaiting_photos | instagram_reply | awaiting_review | fix_changes | other
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(12), default="open", server_default="open", nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    escalated: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
