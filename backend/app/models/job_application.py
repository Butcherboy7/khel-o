import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class JobApplication(Base):
    """An application from the public Careers page. The résumé PDF is kept in this row
    (private; only the admin download endpoint can read it), not in the public photo bucket.
    status: new | shortlisted | interview | hired | rejected."""
    __tablename__ = "job_applications"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    role_slug: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    role_title: Mapped[str] = mapped_column(String(120), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(254), nullable=False, index=True)
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    city: Mapped[str] = mapped_column(String(80), nullable=False)
    english_level: Mapped[str] = mapped_column(String(16), nullable=False)
    hindi_level: Mapped[str] = mapped_column(String(16), nullable=False)
    knows_telugu: Mapped[bool] = mapped_column(nullable=False, default=False)
    linkedin_url: Mapped[str | None] = mapped_column(String(300), nullable=True)
    why: Mapped[str] = mapped_column(Text, nullable=False)
    resume_name: Mapped[str] = mapped_column(String(200), nullable=False)
    resume_size: Mapped[int] = mapped_column(Integer, nullable=False)
    resume_data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="new", server_default="new", index=True)
    admin_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str | None] = mapped_column(String(80), nullable=True)
    fit_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fit_notes: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON list of plain-language reasons
    prior_experience: Mapped[bool | None] = mapped_column(nullable=True)  # done a similar internship before (their word)
    geo: Mapped[str | None] = mapped_column(String(160), nullable=True)
    email_verified: Mapped[bool | None] = mapped_column(nullable=True)  # email confirmed through Google sign-in
    visitor: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # The video step: the letter with the guide goes out when they apply; they paste a Drive link back.
    assignment_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    whatsapp_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # last WhatsApp the founder sent from admin
    video_url: Mapped[str | None] = mapped_column(String(400), nullable=True)
    video_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    video_review: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON: five 1-5 ratings from the founders
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
