"""One WhatsApp message the team sent from the admin WhatsApp tab, so nobody is messaged twice about the same thing."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class WhatsappSend(Base):
    """segment is e.g. 'visited' or 'tournament'; phone is +E.164 so the same person never shows twice."""
    __tablename__ = "whatsapp_sends"
    __table_args__ = (UniqueConstraint("segment", "phone", name="uq_whatsapp_sends_segment_phone"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    segment: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    sent_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
