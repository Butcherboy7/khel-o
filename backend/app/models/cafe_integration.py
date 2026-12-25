"""A café's link to outside management software (today: CafeSynk), read only."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class CafeIntegration(Base):
    __tablename__ = "cafe_integrations"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cafe_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cafes.id", ondelete="CASCADE"), unique=True, nullable=False)
    provider: Mapped[str] = mapped_column(String(20), default="cafesynk", nullable=False)
    base_url: Mapped[str] = mapped_column(String(200), nullable=False)
    api_key_encrypted: Mapped[str] = mapped_column(Text, nullable=False)
    # The KHEL-O setup the café's PCs belong to: its page shows the live count there.
    tier_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("hardware_tiers.id", ondelete="CASCADE"), nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now, nullable=False)
