"""Admin > People: dropouts, warm users, per-person timeline, notes, logged contact reveal.

Every route is admin-only. Phone and email are masked everywhere; only an admin
named in BEHAVIOUR_CONTACT_ADMIN_IDS can reveal them, one person at a time, and
each reveal is written to the audit log.
"""
import uuid

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.config import settings
from app.core.exceptions import BaseAppException, NotFoundException
from app.database import get_db
from app.models.admin_audit_log import AdminAuditLog
from app.models.user import User
from app.models.user_note import UserNote
from app.services import behaviour_people, cafe_weekly_report

router = APIRouter()


def can_see_contact(admin: User) -> bool:
    raw = (settings.BEHAVIOUR_CONTACT_ADMIN_IDS or "").strip()
    if not raw:
        return False
    allowed = {x.strip().lower() for x in raw.split(",") if x.strip()}
    return str(admin.id).lower() in allowed or (admin.email or "").lower() in allowed


@router.get("/dropouts", status_code=status.HTTP_200_OK)
async def get_dropouts(
    days: int = Query(30, ge=1, le=180), limit: int = Query(100, ge=1, le=300),
    admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db),
):
    data = await behaviour_people.dropouts(db, days, limit)
    return {"success": True, "data": {**data, "canSeeContact": can_see_contact(admin)}}


@router.get("/warm", status_code=status.HTTP_200_OK)
async def get_warm(
    order: str = Query("recent", pattern="^(recent|idle)$"), chase_only: bool = Query(False, alias="chaseOnly"),
    limit: int = Query(100, ge=1, le=300),
    admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db),
):
    data = await behaviour_people.warm(db, limit, order, chase_only)
    return {"success": True, "data": {**data, "canSeeContact": can_see_contact(admin)}}


@router.get("/users/{user_id}/timeline", status_code=status.HTTP_200_OK)
async def get_timeline(user_id: uuid.UUID, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    data = await behaviour_people.timeline(db, user_id)
    if not data:
        raise NotFoundException("User not found")
    from app.services.nudge_service import answers_for
    notes = await _notes(db, user_id)
    return {"success": True, "data": {**data, "notes": notes, "answers": await answers_for(db, user_id), "canSeeContact": can_see_contact(admin)}}


@router.post("/users/{user_id}/contact", status_code=status.HTTP_200_OK)
async def reveal_contact(user_id: uuid.UUID, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Show one person's phone and email to an allowed admin. Always logged."""
    if not can_see_contact(admin):
        raise BaseAppException(message="Contact details are limited to named admins.", error_code="CONTACT_RESTRICTED", status_code=403)
    user = (await db.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))).scalar_one_or_none()
    if user is None:
        raise NotFoundException("User not found")
    db.add(AdminAuditLog(
        admin_id=admin.id, admin_email=admin.email, action="user.contact_view", entity_type="user",
        entity_id=str(user.id), entity_name=user.full_name, reason="Revealed phone and email in Admin > People",
    ))
    await db.commit()
    return {"success": True, "data": {"phone": user.phone_number, "email": user.email}}


class NoteIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


async def _notes(db: AsyncSession, user_id: uuid.UUID) -> list[dict]:
    rows = (await db.execute(
        select(UserNote, User.full_name).join(User, User.id == UserNote.author_id)
        .where(UserNote.user_id == user_id).order_by(UserNote.created_at.desc())
    )).all()
    return [{"id": str(n.id), "body": n.body, "author": author, "at": n.created_at.isoformat()} for n, author in rows]


@router.post("/users/{user_id}/notes", status_code=status.HTTP_201_CREATED)
async def add_note(user_id: uuid.UUID, body: NoteIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    if (await db.execute(select(User.id).where(User.id == user_id, User.deleted_at.is_(None)))).first() is None:
        raise NotFoundException("User not found")
    db.add(UserNote(user_id=user_id, author_id=admin.id, body=body.body.strip()))
    await db.commit()
    return {"success": True, "data": {"notes": await _notes(db, user_id)}}


# ---- Café weekly report (admin-only for now; the service has no admin dependency, so an owner route can reuse it) ----
@router.get("/cafes", status_code=status.HTTP_200_OK)
async def cafes_overview(week: Optional[date] = Query(None), admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return {"success": True, "data": await cafe_weekly_report.weekly_overview(db, week)}


@router.get("/cafes/{cafe_id}/weekly", status_code=status.HTTP_200_OK)
async def cafe_weekly(cafe_id: uuid.UUID, week: Optional[date] = Query(None), admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    data = await cafe_weekly_report.weekly_cafe_report(db, cafe_id, week)
    if data is None:
        raise NotFoundException("Café not found")
    return {"success": True, "data": data}


@router.get("/cafes/{cafe_id}/weekly.csv")
async def cafe_weekly_csv(cafe_id: uuid.UUID, week: Optional[date] = Query(None), admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    data = await cafe_weekly_report.weekly_cafe_report(db, cafe_id, week)
    if data is None:
        raise NotFoundException("Café not found")
    name = "".join(c if c.isalnum() else "-" for c in data["cafe"]["name"]).strip("-").lower() or "cafe"
    return Response(content=cafe_weekly_report.report_csv(data), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{name}-week-{data["week"]["start"]}.csv"'})

