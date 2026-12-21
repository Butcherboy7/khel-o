import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

# The wording shown to people. Bump it when the notice changes materially.
CONSENT_VERSION = "2026-12-v1"

# What a row says about the person's choice. The LATEST row per user decides.
#   accepted      - tapped Continue under the sign-up notice
#   acknowledged  - existing user tapped "Got it" on the one-time card
#   opted_in      - switched Personalised recommendations back on in Settings
#   opted_out     - switched it off in Settings (activity events stop and are deleted)
STATUSES = ("accepted", "acknowledged", "opted_in", "opted_out")
SOURCES = ("signup", "existing_card", "settings")


class TrackingConsent(Base):
    """Proof of the notice a person was shown and what they did with it (DPDP).

    An append-only log, never updated: the newest row for a user is their
    current state, the older rows are the history.
    """
    __tablename__ = "tracking_consent"
    __table_args__ = (Index("ix_tracking_consent_user_created", "user_id", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    source: Mapped[str] = mapped_column(String(20), nullable=False)
    version: Mapped[str] = mapped_column(String(20), nullable=False, default=CONSENT_VERSION)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
