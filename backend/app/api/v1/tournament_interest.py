"""'Count me in for the next tournament': one list, with the game people came from.

Logged in: one tap, we already have their details. Logged out: an email or a WhatsApp number.
"""
from __future__ import annotations

import csv
import io
import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_optional_user, require_admin
from app.core.exceptions import BadRequestException
from app.database import get_db
from app.models.tournament_interest import TournamentInterest
from app.models.user import User

router = APIRouter(prefix="/tournaments/interest", tags=["Tournament interest"])
admin_router = APIRouter(prefix="/admin/tournament-interest", tags=["Admin tournament interest"])

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_GAMES = {"valorant", "tekken", "fc", "other"}


class _Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class InterestIn(_Camel):
    game: str = Field(default="valorant", max_length=40)
    source: Optional[str] = Field(default=None, max_length=60)
    email: Optional[str] = Field(default=None, max_length=254)
    phone: Optional[str] = Field(default=None, max_length=20)
    device_id: Optional[str] = Field(default=None, max_length=64)


def _game(g: str) -> str:
    g = re.sub(r"[^a-z0-9-]", "", (g or "").lower())[:40]
    return g or "valorant"


async def _mine(db: AsyncSession, user: Optional[User], game: str, email: Optional[str], phone: Optional[str]):
    conds = []
    if user is not None:
        conds.append(TournamentInterest.user_id == user.id)
    if email:
        conds.append(TournamentInterest.email == email)
    if phone:
        conds.append(TournamentInterest.phone == phone)
    if not conds:
        return None
    return (await db.execute(
        select(TournamentInterest).where(TournamentInterest.game == game, or_(*conds)).limit(1)
    )).scalars().first()


@router.get("/me")
async def am_i_in(game: str = Query("valorant"), db: AsyncSession = Depends(get_db), user: Optional[User] = Depends(get_optional_user)):
    if user is None:
        return {"success": True, "data": {"in": False}}
    row = await _mine(db, user, _game(game), None, None)
    return {"success": True, "data": {"in": row is not None}}


@router.post("")
async def count_me_in(payload: InterestIn, db: AsyncSession = Depends(get_db), user: Optional[User] = Depends(get_optional_user)):
    game = _game(payload.game)
    email = (payload.email or "").strip().lower() or None
    phone = re.sub(r"[^\d+]", "", payload.phone or "") or None
    if email and not _EMAIL_RE.match(email):
        raise BadRequestException(message="That email does not look right.", error_code="BAD_EMAIL")
    if phone and not re.match(r"^\+?\d{10,15}$", phone):
        raise BadRequestException(message="That number does not look right.", error_code="BAD_PHONE")
    if user is not None:
        email = email or user.email
        phone = phone or user.phone_number
    elif not email and not phone:
        raise BadRequestException(message="Add an email or a WhatsApp number.", error_code="INTEREST_EMPTY")
    device = (payload.device_id or "").strip()[:64] or None
    if user is None and device:
        since = datetime.now(timezone.utc) - timedelta(days=1)
        recent = (await db.execute(
            select(func.count()).select_from(TournamentInterest).where(
                TournamentInterest.device_id == device, TournamentInterest.created_at >= since)
        )).scalar_one()
        if recent >= 5:
            raise BadRequestException(message="That is enough for today.", error_code="INTEREST_LIMIT")
    existing = await _mine(db, user, game, email, phone)
    if existing is None:
        db.add(TournamentInterest(
            user_id=user.id if user else None, device_id=device, email=email, phone=phone,
            game=game, source=(payload.source or "")[:60] or None))
    else:
        existing.user_id = existing.user_id or (user.id if user else None)
        existing.email = existing.email or email
        existing.phone = existing.phone or phone
    await db.commit()
    return {"success": True, "data": {"in": True}}


@admin_router.get("")
async def admin_list(game: Optional[str] = None, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    q = select(TournamentInterest, User.full_name).join(User, User.id == TournamentInterest.user_id, isouter=True)
    if game:
        q = q.where(TournamentInterest.game == _game(game))
    rows = (await db.execute(q.order_by(TournamentInterest.created_at.desc()).limit(2000))).all()
    return {"success": True, "data": {
        "total": len(rows),
        "items": [{
            "id": str(r.id), "name": name, "email": r.email, "phone": r.phone, "game": r.game, "source": r.source,
            "createdAt": r.created_at.isoformat(),
        } for r, name in rows],
    }}


@admin_router.get("/export.csv")
async def admin_csv(game: Optional[str] = None, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    q = select(TournamentInterest, User.full_name).join(User, User.id == TournamentInterest.user_id, isouter=True)
    if game:
        q = q.where(TournamentInterest.game == _game(game))
    rows = (await db.execute(q.order_by(TournamentInterest.created_at.desc()))).all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["name", "email", "phone", "game", "source", "joined"])
    for r, name in rows:
        w.writerow([name or "", r.email or "", r.phone or "", r.game, r.source or "", r.created_at.date().isoformat()])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="next-tournament-list.csv"'})
