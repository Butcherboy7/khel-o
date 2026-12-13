import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ProductFeedback(Base):
    """'What's one thing you'd love to see on KHEL-O?': one short answer from a signed-in player,
    asked once, after a paid booking. Admin reads them in the Community admin."""
    __tablename__ = "product_feedback"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    text: Mapped[str] = mapped_column(String(300), nullable=False)
    # Where it was asked ("booking_pass"), so later asks elsewhere stay comparable.
    source: Mapped[str] = mapped_column(String(40), nullable=False, default="booking_pass")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False, index=True
    )
