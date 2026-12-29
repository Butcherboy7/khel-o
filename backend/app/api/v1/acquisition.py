"""Intern acquisition workspace API.

/acquisition/*        interns (only their assigned cafés) and admins (every café)
/admin/acquisition/*  admins only: overview, review, publish, interns, assignment, import/export
"""
from typing import Optional
from pydantic import BaseModel, Field
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin, require_intern_or_admin
from app.core.exceptions import ValidationException
from app.database import get_db
from app.models.user import User
from app.schemas import acquisition as sch
from app.services import acquisition_actions as act
from app.services import acquisition_admin as adm
from app.services import acquisition_review as rev
from app.services import acquisition_service as svc
from app.services import cafe_joining as joining
from app.services import founder_priority

router = APIRouter(prefix="/acquisition", tags=["Intern acquisition"])
admin_router = APIRouter(prefix="/admin/acquisition", tags=["Admin acquisition"])


class PriorityIn(BaseModel):
    got: list[int] = Field(default_factory=list, max_length=20)
    note: str = Field("", max_length=2000)
    done: bool = False


def _ok(data):
    return {"success": True, "data": data}


def _is_admin(u: User) -> bool:
    return bool(getattr(u, "_is_admin", False))


# ------------------------------------------------------------------ read
@router.get("/today")
async def get_today(user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await act.today(db, user))


@router.get("/next")
async def get_next(after: Optional[UUID] = None, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    return _ok({"cafe": await act.next_cafe(db, user, after)})


@router.get("/cafes")
async def get_cafes(stage: Optional[str] = None, q: Optional[str] = Query(None, max_length=80), sort: str = "priority",
                    page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=500), assigned: Optional[str] = None,
                    user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    if _is_admin(user):
        await svc.ensure_lead_records(db)
    return _ok(await act.list_cafes(db, user, _is_admin(user), stage=stage, q=q, sort=sort, page=page, page_size=page_size,
                                    assigned=assigned, include_practice=not _is_admin(user)))


@router.get("/areas")
async def get_areas(city: str = Query("Hyderabad", max_length=60), user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    """Known areas of a city (from every café), most used first, so interns pick instead of typing."""
    return _ok({"items": await act.known_areas(db, city)})


@router.post("/cafes", status_code=201)
async def add_cafe(payload: sch.NewCafeIn, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await act.add_new_cafe(db, user, payload))


@router.get("/cafes/{cafe_id}")
async def get_workspace(cafe_id: UUID, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    out = await svc.workspace(db, cafe, rec, user, _is_admin(user))
    await db.commit()  # an admin opening a café for the first time creates its record
    return _ok(out)


@router.get("/cafes/{cafe_id}/history")
async def get_history(cafe_id: UUID, before: Optional[str] = None, limit: int = Query(40, ge=1, le=100),
                      user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, _rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    logs = await svc.recent_logs(db, cafe.id, 300)
    if before:
        cut = svc.parse_due(before)
        logs = [l for l in logs if svc.aware(l.created_at) < cut]
    logs = logs[:limit]
    names = await svc.user_names(db, [l.admin_id for l in logs])
    return _ok({"items": [svc.log_out(l, names) for l in logs]})


# ------------------------------------------------------------------ write
@router.patch("/cafes/{cafe_id}/draft")
async def patch_draft(cafe_id: UUID, payload: sch.DraftPatchIn, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    return _ok(await svc.save_draft(db, cafe, rec, user, _is_admin(user), payload.draft_version, payload.patch))


@router.patch("/cafes/{cafe_id}/internal")
async def patch_internal(cafe_id: UUID, payload: sch.InternalPatchIn, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    return _ok(await act.patch_internal(db, cafe, rec, user, _is_admin(user), payload))


@router.post("/cafes/{cafe_id}/calls", status_code=201)
async def add_call(cafe_id: UUID, payload: sch.CallIn, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    if payload.kind in ("submitted", "review", "stage_change"):
        raise ValidationException(message="That entry is added by the system.", error_code="KIND_RESERVED")
    return _ok(await act.add_call(db, cafe, rec, user, payload))


@router.delete("/calls/{log_id}")
async def undo_call(log_id: UUID, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await act.delete_call(db, log_id, user))


@router.post("/cafes/{cafe_id}/photos/presign")
async def presign(cafe_id: UUID, payload: sch.PresignIn, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    ok, why = svc.can_edit(cafe, rec, _is_admin(user))
    if not ok:
        raise ValidationException(message=why or "Can't add photos now.", error_code="READ_ONLY")
    return _ok(await rev.stage_photo_presign(cafe, payload))


@router.get("/owner-jobs")
async def owner_jobs(user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    """The owners this intern should message, and exactly what to ask each one."""
    return _ok({"items": await joining.owner_jobs(db, user), "onHold": await joining.held(db, user)})


@router.put("/cafes/{cafe_id}/priority")
async def save_priority(cafe_id: UUID, body: PriorityIn, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    """Ticks and notes on a High priority café; `done` finishes it and tells the founder."""
    cafe, rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    return _ok(await founder_priority.save(db, cafe, rec, user, body.got, body.note, body.done))


@router.post("/cafes/{cafe_id}/message-owner")
async def message_owner(cafe_id: UUID, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    return _ok(await joining.message_owner(db, cafe, rec, user))


@router.post("/cafes/{cafe_id}/nudge")
async def intern_nudges_owner(cafe_id: UUID, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    """The intern's own reminder button: a notification to the owner naming what is still needed."""
    cafe, rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    return _ok(await joining.nudge_owner(db, cafe, rec))


@router.post("/cafes/{cafe_id}/submit")
async def submit(cafe_id: UUID, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    return _ok(await rev.submit(db, cafe, rec, user, _is_admin(user)))


@router.post("/cafes/{cafe_id}/withdraw")
async def withdraw(cafe_id: UUID, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, user, _is_admin(user))
    return _ok(await rev.withdraw(db, cafe, rec, user))


# ------------------------------------------------------------------ follow-ups
@router.get("/tasks")
async def get_tasks(scope: str = Query("mine", pattern="^(mine|all)$"), user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await act.list_tasks(db, user, _is_admin(user), scope))


@router.post("/tasks", status_code=201)
async def new_task(payload: sch.TaskIn, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, UUID(payload.cafe_id), user, _is_admin(user))
    return _ok(await act.create_task(db, cafe, rec, user, payload.kind, payload.due_at, payload.note))


@router.patch("/tasks/{task_id}")
async def change_task(task_id: UUID, payload: sch.TaskPatchIn, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await act.patch_task(db, task_id, user, _is_admin(user), payload.status, payload.due_at, payload.escalate, payload.note))


# ------------------------------------------------------------------ admin
@admin_router.get("/overview")
async def overview(range: str = Query("week", pattern="^(today|week|month|all)$"), _a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await adm.overview(db, range))


@admin_router.get("/review")
async def review_queue(_a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok({"items": await adm.review_queue(db)})


@admin_router.get("/joining")
async def joining_board(_a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Every café on its way in, once each, with what is missing and the next step."""
    return _ok({**await joining.board(db), "interns": await joining.interns(db)})


@admin_router.post("/cafes/{cafe_id}/hand-to/{user_id}")
async def hand_to_intern(cafe_id: UUID, user_id: UUID, _a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await joining.hand_to_intern(db, cafe_id, user_id))


class InternPhoneIn(BaseModel):
    phone: str = Field(min_length=6, max_length=20)


@admin_router.put("/interns/{user_id}/phone")
async def save_intern_phone(user_id: UUID, payload: InternPhoneIn, _a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await joining.set_intern_phone(db, user_id, payload.phone))


class AskIn(BaseModel):
    items: list[str] = Field(default_factory=list, max_length=20)
    note: str = Field("", max_length=400)          # the founder's own words
    via_intern: bool = Field(False, alias="viaIntern")


@admin_router.post("/cafes/{cafe_id}/ask")
async def ask_owner(cafe_id: UUID, payload: AskIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await joining.ask(db, cafe_id, admin, payload.items, payload.via_intern, payload.note))


@admin_router.post("/cafes/{cafe_id}/new-form")
async def send_new_form(cafe_id: UUID, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """An owner from the old sign-up page: move them to the details form, with what they already told us filled in."""
    return _ok(await joining.send_new_form(db, cafe_id, admin))


@admin_router.post("/cafes/{cafe_id}/nudge")
async def nudge_owner(cafe_id: UUID, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await joining.nudge(db, cafe_id))


@admin_router.post("/cafes/{cafe_id}/nudge-intern")
async def nudge_intern(cafe_id: UUID, _a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await joining.nudge_intern(db, cafe_id))


@admin_router.get("/cafes/{cafe_id}/diff")
async def diff(cafe_id: UUID, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, admin, True)
    return _ok(await adm.diff_for(db, cafe, rec))


@admin_router.post("/cafes/{cafe_id}/publish")
async def publish(cafe_id: UUID, payload: sch.PublishIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await rev.publish(db, cafe_id, admin, payload.draft_version, payload.exclude_photo_urls, payload.hand_over, payload.owner_email))


@admin_router.post("/cafes/{cafe_id}/take-back")
async def take_back(cafe_id: UUID, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await rev.take_back(db, cafe_id, admin))


@admin_router.post("/cafes/{cafe_id}/give-dashboard")
async def give_dashboard(cafe_id: UUID, payload: sch.GiveDashboardIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await rev.give_dashboard(db, cafe_id, admin, payload.owner_email))


@admin_router.post("/cafes/{cafe_id}/request-changes")
async def request_changes(cafe_id: UUID, payload: sch.RequestChangesIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, admin, True)
    return _ok(await rev.request_changes(db, cafe, rec, admin, payload.notes))


@admin_router.post("/cafes/{cafe_id}/reject")
async def reject(cafe_id: UUID, payload: sch.RejectIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, admin, True)
    return _ok(await rev.reject(db, cafe, rec, admin, payload.reason, payload.not_interested))


@admin_router.post("/assign")
async def assign(payload: sch.AssignIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    if not payload.cafe_ids:
        raise ValidationException(message="Pick at least one café.", error_code="NO_CAFES")
    return _ok(await adm.assign(db, admin, payload.cafe_ids, payload.intern_id, payload.priority))


@admin_router.get("/interns")
async def interns(range: str = Query("week", pattern="^(today|week|month|all)$"), _a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok({"items": await adm.list_interns(db, range)})


@admin_router.post("/interns", status_code=201)
async def create_intern(payload: sch.InternCreateIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await adm.create_intern(db, admin, payload.full_name, payload.email, payload.password))


@admin_router.patch("/interns/{user_id}")
async def patch_intern(user_id: UUID, payload: sch.InternPatchIn, _a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await adm.set_intern_active(db, user_id, payload.is_active))


@admin_router.post("/import")
async def import_cafes(payload: sch.ImportIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await adm.import_csv(db, admin, payload.csv, payload.apply, payload.intern_id))


@admin_router.get("/export.csv")
async def export_csv(admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return Response(content=await adm.export_csv(db, admin), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="acquisition.csv"'})


class AreaResolveIn(BaseModel):
    city: str = Field(max_length=60)
    name: str = Field(max_length=80)
    mergeInto: Optional[str] = Field(None, max_length=80)


@admin_router.get("/areas/new")
async def admin_new_areas(_a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok({"items": await adm.new_areas(db)})


@admin_router.post("/areas/resolve")
async def admin_resolve_area(payload: AreaResolveIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await adm.resolve_area(db, admin, payload.city, payload.name, payload.mergeInto))


@admin_router.get("/activity")
async def admin_activity(internId: Optional[str] = Query(None), days: int = Query(7, ge=0, le=365), _a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok(await adm.activity_feed(db, internId, days))


@admin_router.get("/indexing")
async def admin_indexing(_a: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return _ok({"items": await adm.indexing_list(db)})
