"""Submit for review, withdraw, request changes, reject, publish: the review workflow and its audit trail."""
import uuid
from typing import Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.constants import PHOTO_CATEGORIES  # noqa: F401
from app.core.exceptions import BaseAppException, BadRequestException, ForbiddenException, ValidationException
from app.models.acquisition import AcquisitionRecord, AcquisitionTask
from app.models.admin_audit_log import AdminAuditLog
from app.models.cafe import Cafe
from app.models.lead_request import LeadCallLog
from app.models.user import User
from app.schemas.acquisition import ChangeNote, PresignIn
from app.services import acquisition_service as svc
from app.services import listing_publisher
from app.services.acquisition_stage import STAGE_LABELS


class NotReady(BaseAppException):
    def __init__(self, missing: list):
        super().__init__(message="This café isn't ready to submit yet. Open 'What's missing?' to see what to add.", error_code="NOT_READY",
                         status_code=422, details=missing)


def audit(db: AsyncSession, admin: User, action: str, cafe: Cafe, reason: Optional[str] = None) -> None:
    db.add(AdminAuditLog(id=uuid.uuid4(), admin_id=admin.id, admin_email=admin.email, action=action, entity_type="cafe",
                         entity_id=str(cafe.id), entity_name=cafe.name, reason=(reason or None) and reason[:500]))


def _log(db: AsyncSession, cafe: Cafe, user: User, kind: str, note: Optional[str], meta: Optional[dict] = None) -> None:
    db.add(LeadCallLog(cafe_id=cafe.id, admin_id=user.id, kind=kind, note=note, meta=meta))


async def _finish(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User) -> dict:
    rec.updated_by = user.id
    ready = await svc.recompute(db, cafe, rec)
    await db.commit()
    return {"reviewState": rec.review_state, "stage": rec.stage, "stageLabel": STAGE_LABELS.get(rec.stage, rec.stage), "readiness": ready}


async def submit(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User, is_admin: bool) -> dict:
    ok, why = svc.can_edit(cafe, rec, is_admin)
    if not ok:
        raise ForbiddenException(message=why or "Can't submit this café.", error_code="READ_ONLY")
    if rec.is_practice:
        raise ValidationException(message="This was practice. Well done! Real cafés can be submitted.", error_code="PRACTICE")
    tiers = await svc.live_tiers(db, cafe.id)
    from app.services import acquisition_readiness as rd
    kinds = {l.kind for l in await svc.recent_logs(db, cafe.id)}
    ready = rd.evaluate(svc.effective_listing(cafe, tiers, rec.draft or {}), kinds, {"research": rec.research, "interest": rec.interest})
    if not ready["basicReady"]:
        raise NotReady([m for m in ready["missing"] if m["level"] == "basic"])
    rec.review_state = "submitted"
    rec.submitted_at = svc.utcnow()
    rec.rejection_reason = None
    for t in await svc.open_tasks(db, cafe.id):
        if t.kind == "fix_changes":
            t.status, t.completed_at = "done", svc.utcnow()
    _log(db, cafe, user, "submitted", "Submitted for review")
    audit(db, user, "acq.submitted", cafe)
    db.add(AcquisitionTask(cafe_id=cafe.id, assigned_to=None, kind="awaiting_review", due_at=svc.utcnow(), note="Review this café", created_by=user.id))
    await db.flush()
    out = await _finish(db, cafe, rec, user)
    from app.services.admin_alerts import alert_admins
    await alert_admins(db, "New café to review", f"{cafe.name} was submitted by {user.full_name}.", "/admin/acquisition/review", dedupe=f"acq-submit-{rec.id}-{rec.draft_version}")
    return out


async def _close_review_tasks(db: AsyncSession, cafe: Cafe) -> None:
    for t in await svc.open_tasks(db, cafe.id):
        if t.kind == "awaiting_review":
            t.status, t.completed_at = "done", svc.utcnow()


async def withdraw(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User) -> dict:
    if rec.review_state != "submitted":
        raise ValidationException(message="This café isn't waiting for review.", error_code="NOT_SUBMITTED")
    rec.review_state = "none"
    rec.submitted_at = None
    await _close_review_tasks(db, cafe)
    _log(db, cafe, user, "review", "Withdrawn to edit")
    audit(db, user, "acq.withdrawn", cafe)
    return await _finish(db, cafe, rec, user)


async def request_changes(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, admin: User, notes: list[ChangeNote]) -> dict:
    now = svc.utcnow().isoformat()
    existing = [n for n in (rec.review_notes or []) if not n.get("resolved")]
    rec.review_notes = existing + [{"id": uuid.uuid4().hex[:8], "field": n.field, "message": n.message.strip(), "by": admin.full_name, "at": now, "resolved": False} for n in notes]
    rec.review_state = "changes_requested"
    rec.reviewed_at, rec.reviewed_by = svc.utcnow(), admin.id
    await _close_review_tasks(db, cafe)
    svc.add_task(db, cafe.id, rec.assigned_to, "fix_changes", svc.utcnow(), f"Fix {len(notes)} thing(s) the founder asked for", admin.id)
    _log(db, cafe, admin, "review", "Changes requested: " + "; ".join(n.message for n in notes)[:900])
    audit(db, admin, "acq.changes_requested", cafe, "; ".join(n.message for n in notes))
    return await _finish(db, cafe, rec, admin)


async def reject(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, admin: User, reason: str, not_interested: bool) -> dict:
    rec.review_state = "rejected"
    rec.rejection_reason = reason.strip()
    rec.reviewed_at, rec.reviewed_by = svc.utcnow(), admin.id
    if not_interested:
        rec.interest = "not_interested"
    await _close_review_tasks(db, cafe)
    _log(db, cafe, admin, "review", f"Rejected: {reason.strip()}")
    audit(db, admin, "acq.rejected", cafe, reason)
    return await _finish(db, cafe, rec, admin)


async def publish(db: AsyncSession, cafe_id: UUID, admin: User, version: int, exclude: list[str]) -> dict:
    rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe_id).with_for_update())).scalars().first()
    cafe = await db.get(Cafe, cafe_id)
    if rec is None or cafe is None:
        raise BadRequestException("Café not found")
    if rec.is_practice:
        raise ValidationException(message="This is the practice café.", error_code="PRACTICE")
    if not cafe.is_lead_listing:
        raise ValidationException(message="This café already runs its own page.", error_code="NOT_LEAD")
    if rec.draft_version != version:
        raise svc.DraftConflict(rec.draft or {}, rec.draft_version)
    from app.services import acquisition_readiness as rd
    tiers = await svc.live_tiers(db, cafe.id)
    ready = rd.evaluate(svc.effective_listing(cafe, tiers, rec.draft or {}), {l.kind for l in await svc.recent_logs(db, cafe.id)}, {"research": rec.research, "interest": rec.interest})
    if not ready["basicReady"]:
        raise NotReady([m for m in ready["missing"] if m["level"] == "basic"])
    diff = listing_publisher.build_diff(cafe, tiers, rec.draft or {})
    try:
        result = await listing_publisher.publish(db, cafe, rec, admin, exclude)
        await _close_review_tasks(db, cafe)
        _log(db, cafe, admin, "review", "Published", {"diff": diff[:60]})
        audit(db, admin, "acq.published", cafe, "; ".join(d["text"] for d in diff)[:480])
        await db.flush()
        out = await _finish(db, cafe, rec, admin)
    except Exception:
        await db.rollback()
        raise
    return {**out, "slug": cafe.slug, "published": result, "diff": diff}


async def stage_photo_presign(cafe: Cafe, payload: PresignIn) -> dict:
    from app.config import settings
    from app.services.storage_service import create_presigned_upload_at
    return create_presigned_upload_at(f"cafes/{cafe.id}/pending", payload.content_type)
