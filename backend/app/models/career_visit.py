import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class CareerVisit(Base):
    """One row per browser that opened a role on the Careers page (not per page load).
    Name, email and phone are only what the person typed into the form themselves.
    stage: opened | started | lead (gave contact details) | left | applied."""
    __tablename__ = "career_visits"
    __table_args__ = (UniqueConstraint("role_slug", "visitor", name="uq_career_visit_role_visitor"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    role_slug: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    visitor: Mapped[str] = mapped_column(String(40), nullable=False)
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False, index=True)
    opens: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    stage: Mapped[str] = mapped_column(String(16), nullable=False, default="opened")
    ref: Mapped[str | None] = mapped_column(String(80), nullable=True)
    referrer: Mapped[str | None] = mapped_column(String(200), nullable=True)
    campaign: Mapped[str | None] = mapped_column(String(80), nullable=True)
    device: Mapped[str | None] = mapped_column(String(10), nullable=True)
    tz: Mapped[str | None] = mapped_column(String(60), nullable=True)
    lang: Mapped[str | None] = mapped_column(String(20), nullable=True)
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    email: Mapped[str | None] = mapped_column(String(200), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    filled: Mapped[str | None] = mapped_column(Text, nullable=True)
    city: Mapped[str | None] = mapped_column(String(80), nullable=True)
    linkedin: Mapped[str | None] = mapped_column(String(300), nullable=True)
    prior_experience: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    english: Mapped[str | None] = mapped_column(String(16), nullable=True)
    hindi: Mapped[str | None] = mapped_column(String(16), nullable=True)
    telugu: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    geo: Mapped[str | None] = mapped_column(String(160), nullable=True)  # rough place from the connection, e.g. "Hyderabad, Telangana, IN"
    google_verified: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
