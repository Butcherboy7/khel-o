"""Submit for review, withdraw, request changes, reject, publish: the review workflow and its audit trail."""
import uuid
from datetime import timedelta
from typing import Optional
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.constants import PHOTO_CATEGORIES  # noqa: F401
from app.core.exceptions import BaseAppException, BadRequestException, ConflictException, ForbiddenException, ValidationException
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
    if not is_admin:                    # they are looking at it already
        await alert_admins(db, "New café to review", f"{cafe.name} was submitted by {user.full_name}.", "/admin/joining", dedupe=f"acq-submit-{rec.id}-{rec.draft_version}")
    return out


async def tell_intern(db: AsyncSession, rec: AcquisitionRecord, cafe: Cafe, title: str, body: str) -> None:
    """The intern hears back on their phone and in Today: a review decision should never be silent."""
    if not rec.assigned_to or rec.is_practice:
        return
    try:
        from app.models.notification import Notification, NotificationType
        from app.services.push_service import PushService
        url = f"/intern/owners#{cafe.id}" if rec.review_state == "changes_requested" else f"/intern/cafes/{cafe.id}"
        db.add(Notification(user_id=rec.assigned_to, title=title[:255], message=body, notification_type=NotificationType.SYSTEM,
                            link=url, dedupe_key=f"acq-{rec.review_state}-{rec.id}-{rec.draft_version}-{len(rec.review_notes or [])}"[:128]))
        await db.commit()
        await PushService().send_to_users(db, [rec.assigned_to], {"title": title, "body": body, "url": url, "type": "system",
                                                                  "dedupeKey": f"acq:{rec.id}:{rec.review_state}"[:200]})
    except Exception as e:  # noqa: BLE001
        from app.core.logging import logger
        logger.warning(f"tell_intern failed: {e}")


async def _tell_owner(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, title: str, body: str, tag: str, link: Optional[str] = None) -> None:
    """Push + bell (or an email when their alerts are off) to the signed-in person who applied for this café."""
    if not rec.claimant_user_id or rec.is_practice:
        return
    from app.services import owner_form as of
    from app.services.onboarding_notify import tell_owner
    url = link or of.owner_link(cafe, rec)
    if url:
        await tell_owner(db, rec.claimant_user_id, title, body, url, f"own-{tag}-{rec.id}-{rec.draft_version}-{len(rec.review_notes or [])}")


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


def plain_ask(message: str) -> str:
    """'Please add: Opening hours' -> 'Opening hours', for lists that already say what they are."""
    return message.strip().removeprefix("Please add: ").rstrip(".")


def _not_running(cafe: Cafe, rec: AcquisitionRecord) -> None:
    if rec.handed_over_at or (not cafe.is_lead_listing and rec.review_state == "published"):
        raise ConflictException(message="The owner runs this café now, so its form is closed. Message them, or change it from Cafés.", error_code="CAFE_RUNS_ITSELF")


async def request_changes(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, admin: User, notes: list[ChangeNote]) -> dict:
    await svc.lock_record(db, rec)                      # the owner may be saving their form this very second
    _not_running(cafe, rec)
    if rec.review_state == "rejected":                  # asking again reopens it
        rec.rejection_reason = None
        rec.interest = "interested" if rec.interest == "not_interested" else rec.interest
    now = svc.utcnow().isoformat()
    asked = "; ".join(plain_ask(n.message) for n in notes)
    from app.services import owner_form as of
    st = of._state(rec)
    if rec.review_state != "changes_requested" or svc.owner_turn_done(rec) == "fixed":
        # A new round: remember their answers as they were (to show you what changed) and don't ask again for what they already did.
        rec.review_notes = [{**n, "resolved": True} for n in (rec.review_notes or [])]
        st = {**st, "before": None}
    if not st.get("before"):
        # What you looked at when you asked: the form they last sent (not what they typed since), or what we already had.
        seen = st.get("sent") or (st.get("answers") if st.get("submittedAt") else None)
        if seen is None:
            seen = of._prefill(cafe, rec, svc.effective_listing(cafe, await svc.live_tiers(db, cafe.id), rec.draft or {}))
        of._put_state(rec, {**st, "before": seen})
    existing = [n for n in (rec.review_notes or []) if not n.get("resolved")]
    rec.review_notes = existing + [{"id": uuid.uuid4().hex[:8], "field": n.field, "message": n.message.strip(), "by": admin.full_name, "at": now, "resolved": False} for n in notes]
    rec.review_state = "changes_requested"
    of._put_state(rec, {**of._state(rec), "askSeen": {"for": now, "at": None}})       # not seen yet: filled in when the owner opens it
    rec.reviewed_at, rec.reviewed_by = svc.utcnow(), admin.id
    await _close_review_tasks(db, cafe)
    by_intern = admin.id == rec.assigned_to              # the intern asked by herself: she needs no task or message about it
    if not by_intern:
        svc.add_task(db, cafe.id, rec.assigned_to, "fix_changes", svc.utcnow(), f"Call the owner and ask them to change: {asked}"[:500], admin.id)
    for t in (await db.execute(select(AcquisitionTask).where(AcquisitionTask.cafe_id == cafe.id, AcquisitionTask.status == "open",
                                                              AcquisitionTask.kind == "nudge_owner"))).scalars().all():
        t.status, t.completed_at = "done", svc.utcnow()
    # If the owner hasn't fixed it in a day, the intern is told to nudge them (scripts/run_owner_nudges.py).
    svc.add_task(db, cafe.id, rec.assigned_to, "nudge_owner", svc.utcnow() + timedelta(hours=24), "Owner has not fixed the founder's notes yet", admin.id)
    _log(db, cafe, admin, "review", "Changes requested: " + "; ".join(n.message for n in notes)[:900])
    audit(db, admin, "acq.changes_requested", cafe, "; ".join(n.message for n in notes))
    out = await _finish(db, cafe, rec, admin)
    if not by_intern:
        await tell_intern(db, rec, cafe, f"Fix needed: call {svc.display(cafe, rec)[0]}", f"Ask the owner to change: {asked}"[:300] + ". Tap to message them in one tap.")
    await _tell_owner(db, cafe, rec, f"KHEL-O needs {len(notes)} small fix{'es' if len(notes) != 1 else ''} for {svc.display(cafe, rec)[0]}",
                      f"Still needed: {asked}"[:300] + ". Tap to do it.", "chg")
    return out


async def reject(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, admin: User, reason: str, not_interested: bool) -> dict:
    await svc.lock_record(db, rec)
    _not_running(cafe, rec)                             # another admin may have handed it over while this page was open
    rec.review_state = "rejected"
    rec.rejection_reason = reason.strip()
    rec.reviewed_at, rec.reviewed_by = svc.utcnow(), admin.id
    if not_interested:
        rec.interest = "not_interested"
    await _close_review_tasks(db, cafe)
    _log(db, cafe, admin, "review", f"Rejected: {reason.strip()}")
    audit(db, admin, "acq.rejected", cafe, reason)
    out = await _finish(db, cafe, rec, admin)
    await tell_intern(db, rec, cafe, f"Not published: {cafe.name}", f"Reason: {reason.strip()[:200]}")
    await _tell_owner(db, cafe, rec, f"We can't list {svc.display(cafe, rec)[0]} right now", f"Reason: {reason.strip()[:200]}", "rej")
    return out


async def publish(db: AsyncSession, cafe_id: UUID, admin: User, version: int, exclude: list[str], hand_over: bool = True, owner_email: Optional[str] = None) -> dict:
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
    already = rec.handed_over_at is not None
    claimant = await _confirmed_owner(db, cafe, rec, owner_email) if (hand_over and not already and (rec.claimant_user_id or owner_email)) else None
    try:
        result = await listing_publisher.publish(db, cafe, rec, admin, exclude)
        handed = await hand_over_cafe(db, cafe, rec, admin, claimant) if claimant is not None else None
        await _close_review_tasks(db, cafe)
        _log(db, cafe, admin, "review", "Published", {"diff": diff[:60]})
        audit(db, admin, "acq.published", cafe, "; ".join(d["text"] for d in diff)[:480])
        await db.flush()
        out = await _finish(db, cafe, rec, admin)
    except Exception:
        await db.rollback()
        raise
    await tell_intern(db, rec, cafe, f"Published: {cafe.name}", "Well done! Players can now find this café on KHEL-O.")
    if handed:
        await _tell_owner(db, cafe, rec, f"You're approved! {cafe.name} is on KHEL-O", OWNER_APPROVED if cafe.is_lead_listing else OWNER_LIVE, "ok", "/owner/dashboard")
    return {**out, "slug": cafe.slug, "published": result, "diff": diff, "handedOver": bool(handed), "ownerEmail": claimant.email if handed else None}


PLACEHOLDER_DOMAIN = "@khel-o.com"
OWNER_APPROVED = "Your café dashboard is ready. Players see you as Booking soon; we tell you the moment bookings open."
OWNER_LIVE = "Your café dashboard is ready and players can book you. Tap to open it."


async def _confirmed_owner(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, email: Optional[str]) -> User:
    """The person the founder said is the real owner. A link can be forwarded, so whoever signed in first is only a suggestion:
    the founder confirms by naming the login, and may pick someone else who also sent this form."""
    claimant = await db.get(User, rec.claimant_user_id) if rec.claimant_user_id else None
    others = ((rec.research or {}).get("ownerForm") or {}).get("otherSubmitters") or []
    known = [e for e in [claimant.email if claimant else None, *others] if e]
    if not known:
        raise ValidationException(message="Nobody has signed in for this café yet. Send the owner their form link first.", error_code="OWNER_NOT_SIGNED_IN")
    if not email:
        raise ConflictException(message=f"Is {known[0]} the real owner? Refresh this page and confirm who gets the café dashboard.", error_code="CONFIRM_OWNER")
    if email.strip().lower() not in [e.lower() for e in known]:
        raise ConflictException(message="Someone else signed in for this café since you opened the page. Refresh and check who the owner is.", error_code="OWNER_CHANGED")
    person = claimant
    if claimant is None or claimant.email.lower() != email.strip().lower():
        person = (await db.execute(select(User).where(func.lower(User.email) == email.strip().lower()))).scalars().first()
    if person is None or not person.is_active:
        raise ConflictException(message="That account isn't active any more. Pick someone else, or ask the owner to sign in again.", error_code="OWNER_CHANGED")
    other = (await db.execute(select(Cafe.name).where(Cafe.owner_id == person.id, Cafe.id != cafe.id).limit(1))).scalar()
    if other:
        raise ConflictException(message=f"{person.email} already runs {other}. Publish without handing this café over, or sort the accounts first.",
                                error_code="CLAIMANT_OWNS_CAFE")
    if person is not claimant:
        st = dict((rec.research or {}).get("ownerForm") or {})
        st["otherSubmitters"] = [e for e in known if e.lower() != person.email.lower()][:5]
        rec.research = {**(rec.research or {}), "ownerForm": st}
        rec.claimant_user_id, rec.claimed_at = person.id, svc.utcnow()
    return person


async def give_dashboard(db: AsyncSession, cafe_id: UUID, admin: User, owner_email: str) -> dict:
    """Hand over a café that is already published (it went up before the owner signed in, or was taken back from the wrong person)."""
    from app.services import owner_form as of
    rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe_id).with_for_update())).scalars().first()
    cafe = await db.get(Cafe, cafe_id)
    if rec is None or cafe is None or rec.is_practice:
        raise BadRequestException("Café not found")
    if rec.review_state != "published":
        raise ValidationException(message="Publish the café first. The owner gets their dashboard with it.", error_code="NOT_PUBLISHED")
    if rec.handed_over_at or not await of._no_real_owner(db, cafe):
        raise ConflictException(message="This café already has an owner. Take their access back first.", error_code="HAS_OWNER")
    person = await _confirmed_owner(db, cafe, rec, owner_email)
    await hand_over_cafe(db, cafe, rec, admin, person)
    await _finish(db, cafe, rec, admin)
    await _tell_owner(db, cafe, rec, f"Your {cafe.name} dashboard is ready", OWNER_APPROVED if cafe.is_lead_listing else OWNER_LIVE,
                      f"dash-{int(rec.handed_over_at.timestamp())}", "/owner/dashboard")
    return {"handedOver": True, "ownerEmail": person.email}


async def hand_over_cafe(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, admin: User, claimant: User) -> bool:
    """The café now belongs to the person who applied: their own login runs it. Reversible with take_back."""
    from app.models.user import UserRole
    from app.models.user_role import UserRoleMapping
    if cafe.owner_id == claimant.id:
        return False
    placeholder_id = cafe.owner_id
    cafe.owner_id = claimant.id
    have = (await db.execute(select(UserRoleMapping.id).where(UserRoleMapping.user_id == claimant.id, UserRoleMapping.role == UserRole.CAFE_OWNER).limit(1))).first()
    if not have:
        db.add(UserRoleMapping(id=uuid.uuid4(), user_id=claimant.id, role=UserRole.CAFE_OWNER, cafe_id=None))
    placeholder = await db.get(User, placeholder_id)
    if placeholder is not None and (placeholder.email or "").endswith(PLACEHOLDER_DOMAIN):
        placeholder.is_active = False
    if (cafe.email or "").endswith(PLACEHOLDER_DOMAIN):
        taken = (await db.execute(select(Cafe.id).where(Cafe.email == claimant.email, Cafe.id != cafe.id).limit(1))).first()
        if not taken:
            cafe.email = claimant.email
    rec.handed_over_at = svc.utcnow()
    rec.research = {**(rec.research or {}), "handover": {"from": str(placeholder_id), "to": str(claimant.id), "by": admin.email, "at": rec.handed_over_at.isoformat()}}
    _log(db, cafe, admin, "review", f"Café handed to {claimant.email}")
    audit(db, admin, "acq.handed_over", cafe, claimant.email)
    await db.flush()
    return True


async def take_back(db: AsyncSession, cafe_id: UUID, admin: User) -> dict:
    """Undo a handover: the café goes back to its KHEL-O placeholder login."""
    from app.models.user import UserRole
    from app.models.user_role import UserRoleMapping
    rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe_id).with_for_update())).scalars().first()
    cafe = await db.get(Cafe, cafe_id)
    h = ((rec.research or {}).get("handover") if rec else None) or {}
    if rec is None or cafe is None or not h.get("from") or not rec.handed_over_at:
        raise BadRequestException("This café hasn't been handed over.")
    claimant_id = cafe.owner_id
    cafe.owner_id = UUID(h["from"])
    placeholder = await db.get(User, cafe.owner_id)
    if placeholder is not None:
        placeholder.is_active = True
    await db.flush()
    still = (await db.execute(select(Cafe.id).where(Cafe.owner_id == claimant_id).limit(1))).first()
    if not still:
        for m in (await db.execute(select(UserRoleMapping).where(UserRoleMapping.user_id == claimant_id, UserRoleMapping.role == UserRole.CAFE_OWNER))).scalars().all():
            await db.delete(m)
    rec.handed_over_at = None
    # They stop being "the owner" for us too, but stay on the list so the founder can still pick them again.
    st = dict((rec.research or {}).get("ownerForm") or {})
    was = await db.get(User, claimant_id)
    if was is not None:
        st["otherSubmitters"] = list(dict.fromkeys([was.email, *(st.get("otherSubmitters") or [])]))[:5]
    rec.claimant_user_id = rec.claimed_at = None
    rec.research = {**{k: v for k, v in (rec.research or {}).items() if k != "handover"}, "ownerForm": st}
    _log(db, cafe, admin, "review", "Café taken back from the owner's account")
    audit(db, admin, "acq.handover_undone", cafe, None)
    await db.commit()
    return {"handedOver": False}


async def stage_photo_presign(cafe: Cafe, payload: PresignIn) -> dict:
    from app.config import settings
    from app.services.storage_service import create_presigned_upload_at
    return create_presigned_upload_at(f"cafes/{cafe.id}/pending", payload.content_type)
