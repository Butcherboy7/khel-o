"""Post-booking nudge: one skippable question per booking."""
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.exceptions import BadRequestException
from app.database import get_db
from app.models.user import User
from app.services import nudge_service

router = APIRouter()


class AnswerIn(BaseModel):
    booking_id: uuid.UUID = Field(alias="bookingId")
    question_key: str = Field(alias="questionKey", max_length=40)
    # Omit or send [] to skip.
    answer: Optional[list[str]] = Field(default=None, max_length=10)

    model_config = {"populate_by_name": True}


@router.get("/next", status_code=status.HTTP_200_OK)
async def next_question(
    booking_id: uuid.UUID = Query(alias="bookingId"),
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
):
    return {"success": True, "data": {"question": await nudge_service.next_question(db, user, booking_id)}}


@router.post("/answer", status_code=status.HTTP_200_OK)
async def post_answer(body: AnswerIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    try:
        await nudge_service.answer(db, user, body.booking_id, body.question_key, body.answer)
    except nudge_service.NudgeError as e:
        raise BadRequestException(message=str(e), error_code="NUDGE_REJECTED")
    return {"success": True, "data": {"saved": True}}
