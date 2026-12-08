import uuid
from datetime import datetime, timezone
from sqlalchemy import JSON, Text, Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

class Review(Base):
    __tablename__ = "reviews"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id"), nullable=False)
    gamer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    booking_id: Mapped[uuid.UUID] = mapped_column(unique=True, nullable=False)  # no FK: walk-in reviews hold a placeholder id (migration 073r)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_visible: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    owner_reply: Mapped[str | None] = mapped_column(Text, nullable=True)
    owner_replied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Set when the reviewer changes their rating or text (not when the owner
    # replies or admin hides it — updated_at moves for those too).
    # positive | neutral | negative, read from the stars and the words (no AI). Null on reviews written before this.
    sentiment: Mapped[str | None] = mapped_column(String(10), nullable=True, index=True)
    # Set for a review of an event (e.g. 'valorant-5v5-xqz') rather than of the café itself; kept apart from the café's own reviews.
    subject: Mapped[str | None] = mapped_column(String(60), nullable=True, index=True)
    # Up to 3 photo URLs the reviewer added (uploaded to our bucket under reviews/).
    photos: Mapped[list | None] = mapped_column(JSON, nullable=True)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc), nullable=False)
