"""Two small tables beside reviews: how often the kindness check blocked a post (never the text), and who we asked to review."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class ReviewBlockedAttempt(Base):
    """One blocked post. Counts only: the words people typed are never stored."""
    __tablename__ = "review_blocked_attempts"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("cafes.id", ondelete="SET NULL"), nullable=True, index=True)
    subject: Mapped[str | None] = mapped_column(String(60), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)


class ReviewAsk(Base):
    """We sent this person the review link (by WhatsApp, from the admin list). One row per person per café/event."""
    __tablename__ = "review_asks"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), nullable=True, index=True)
    subject: Mapped[str | None] = mapped_column(String(60), nullable=True, index=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    asked_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    asked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    # What they wrote back on WhatsApp (pasted in by the admin), since WhatsApp replies never reach the app.
    reply_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    replied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
