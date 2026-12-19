"""Café details form.

/acquisition/cafes/{id}/owner-form   intern/admin: make (or re-share) the café's private link
/owner-form/{token}                  public, no login: the owner opens, saves, uploads photos, submits
"""
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_intern_or_admin
from app.database import get_db
from app.models.user import User
from app.services import acquisition_service as svc
from app.services import owner_form as of

intern_router = APIRouter(prefix="/acquisition", tags=["Intern acquisition"])
public_router = APIRouter(prefix="/owner-form", tags=["Café details form"])


def _ok(data):
    return {"success": True, "data": data}


class SaveIn(BaseModel):
    answers: dict[str, Any]


class SubmitIn(BaseModel):
    answers: dict[str, Any]
    consent: bool = False


class PresignIn(BaseModel):
    content_type: str = Field("image/jpeg", alias="contentType", min_length=3, max_length=60)
    model_config = {"populate_by_name": True}


@intern_router.post("/cafes/{cafe_id}/owner-form")
async def make_link(cafe_id: UUID, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, user, bool(getattr(user, "_is_admin", False)))
    return _ok(await of.create_link(db, cafe, rec, user))


@public_router.get("/{token}")
async def open_form(token: str, db: AsyncSession = Depends(get_db)):
    return _ok(await of.open_form(db, token))


@public_router.put("/{token}")
async def save(token: str, payload: SaveIn, db: AsyncSession = Depends(get_db)):
    return _ok(await of.save(db, token, payload.answers))


@public_router.post("/{token}/photos/presign")
async def presign(token: str, payload: PresignIn, db: AsyncSession = Depends(get_db)):
    return _ok(await of.presign(db, token, payload.content_type))


@public_router.post("/{token}/submit")
async def submit(token: str, payload: SubmitIn, db: AsyncSession = Depends(get_db)):
    return _ok(await of.submit(db, token, payload.answers, payload.consent))
