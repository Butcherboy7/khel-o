"""'What's one thing you'd love to see on KHEL-O?': players answer in a line; admin reads the list.
Signed-in only (asked on the booking pass), a few per day at most, so it can't be used as a spam pipe."""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_active_user, require_admin
from app.core.exceptions import ValidationException
from app.database import get_db
from app.models.product_feedback import ProductFeedback
from app.models.user import User

public_router = APIRouter(prefix="/feedback", tags=["Feedback"])
admin_router = APIRouter(prefix="/admin/feedback", tags=["Admin Feedback"])

PER_DAY = 3


class FeedbackRequest(BaseModel):
    text: str = Field(min_length=3, max_length=300)
    source: str = Field(default="booking_pass", max_length=40, pattern=r"^[a-z0-9_]+$")

    @field_validator("text")
    @classmethod
    def _text(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 3:
            raise ValueError("Write a few words")
        return v


@public_router.post("", status_code=status.HTTP_201_CREATED)
async def send_feedback(payload: FeedbackRequest, user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    since = datetime.now(timezone.utc) - timedelta(days=1)
    recent = (await db.execute(
        select(func.count()).select_from(ProductFeedback).where(ProductFeedback.user_id == user.id, ProductFeedback.created_at >= since)
    )).scalar_one()
    if recent >= PER_DAY:
        raise ValidationException(message="Thanks, we have your ideas for today.", error_code="FEEDBACK_LIMIT")
    db.add(ProductFeedback(user_id=user.id, text=payload.text, source=payload.source))
    await db.commit()
    return {"success": True, "data": {"received": True}}


@admin_router.get("")
async def list_feedback(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    rows = (await db.execute(
        select(ProductFeedback, User.full_name)
        .join(User, User.id == ProductFeedback.user_id)
        .order_by(ProductFeedback.created_at.desc())
        .limit(300)
    )).all()
    return {"success": True, "data": [
        {"id": str(f.id), "text": f.text, "source": f.source, "name": name or "A player", "createdAt": f.created_at.isoformat()}
        for f, name in rows
    ]}
