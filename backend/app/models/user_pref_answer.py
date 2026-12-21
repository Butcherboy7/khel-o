import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, ForeignKey, JSON, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class UserPrefAnswer(Base):
    """One answer (or skip) to a post-booking question. One question per booking, each question asked once per person."""
    __tablename__ = "user_prefs_answers"
    __table_args__ = (
        UniqueConstraint("user_id", "question_key", name="uq_prefs_user_question"),
        UniqueConstraint("booking_id", name="uq_prefs_booking"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    question_key: Mapped[str] = mapped_column(String(40), nullable=False)
    booking_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("bookings.id", ondelete="SET NULL"), nullable=True)
    # Option keys picked (a list, even for single-choice questions). Empty when skipped.
    answer: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    skipped: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
