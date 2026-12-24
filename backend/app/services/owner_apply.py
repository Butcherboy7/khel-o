"""A café owner applies themselves ("Own a gaming café?"): same record, same details form, no intern needed.

They sign in, say the café's name and city, and land on the details form with their own link. The café is created
the way an intern's "Add café" does (a lead listing under a placeholder owner), with the signed-in person as the
claimant. On approval the café moves to their account (see acquisition_review.hand_over).
"""
from __future__ import annotations

import re
import secrets
from datetime import timedelta
from typing import Optional
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, ValidationException
from app.models.acquisition import AcquisitionRecord
from app.models.cafe import Cafe
from app.models.user import User
from app.schemas.acquisition import NewCafeIn, clean_url
from app.services import acquisition_actions as act
from app.services import acquisition_service as svc
from app.services import owner_form as of

REAPPLY_DAYS = 30
PER_DAY = 3


async def _intern_from(db: AsyncSession, by: Optional[str]) -> Optional[UUID]:
    """The intern whose shared link brought this owner (?by=<id>), so the café is theirs to follow up."""
    from app.models.user import UserRole
    from app.models.user_role import UserRoleMapping
    try:
        uid = UUID(by or "")
    except ValueError:
        return None
    has_role = select(UserRoleMapping.id).where(UserRoleMapping.user_id == uid, UserRoleMapping.role == UserRole.INTERN).exists()
    return (await db.execute(select(User.id).where(User.id == uid, User.is_active.is_(True), or_(User.role == UserRole.INTERN, has_role)))).scalar()


def _result(cafe: Cafe, rec: AcquisitionRecord, created: bool) -> dict:
    st = of._state(rec)
    if not st.get("nonce"):
        st["nonce"] = secrets.token_hex(4)
        of._put_state(rec, st)
    token = of.make_token(cafe.id, st["nonce"])
    return {"token": token, "url": f"/details/{token}", "created": created, "cafeName": cafe.name}


async def my_application(db: AsyncSession, user: User) -> Optional[dict]:
    """The person's own application (newest first, rejected ones last), as a small status card."""
    rows = (await db.execute(
        select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id)
        .where(AcquisitionRecord.claimant_user_id == user.id, AcquisitionRecord.is_practice.is_(False)).order_by(AcquisitionRecord.created_at.desc()))).all()
    if not rows:
        return None
    # Something to fix comes first, a rejected one last.
    rows.sort(key=lambda rc: (rc[0].review_state == "rejected", not of.fix_list(rc[0])))
    rec, cafe = rows[0]
    st, phase = of._state(rec), phase_of(cafe, rec)
    label = PHASE_LABEL[phase]
    link = of.owner_link(cafe, rec)
    fixes = of.fix_list(rec)
    if fixes and not of.link_opens(rec)["askSeenAt"]:          # the full-screen request is on their phone now, with or without the link
        await svc.lock_record(db, rec)
        st = of._state(rec)
        if of._saw_request(st, rec):
            of._put_state(rec, st)
        await db.commit()
    return {"cafeName": svc.display(cafe, rec)[0], "state": rec.review_state, "label": label, "url": link,
            "approved": rec.review_state == "published", "handedOver": bool(rec.handed_over_at),
            "fixCount": len(fixes), "fixes": [f["message"] for f in fixes], "phase": phase,
            # Changes with every new request, so "Later" only hides the one they have already seen.
            "askedAt": max((f.get("at") or "" for f in fixes), default=None),
            # Edited after sending: it is saved but KHEL-O can't see it as sent.
            "unsent": phase in ("checking", "checking_fixes") and (st.get("savedAt") or "") > (st.get("submittedAt") or ""),
            "reason": rec.rejection_reason if phase == "rejected" else None, "pageUrl": of.public_page(cafe) if phase == "live" else None}


PHASE_LABEL = {"filling": "Filling in", "checking": "With KHEL-O", "fix": "A few things to fix", "checking_fixes": "Checking your changes",
               "approved": "Approved", "live": "Live on KHEL-O", "rejected": "Not listed"}


def phase_of(cafe: Cafe, rec: AcquisitionRecord) -> str:
    """Where the owner stands, in the one order they see everywhere: filling, checking, fix, checking_fixes, approved, live (or rejected)."""
    if rec.review_state == "rejected":
        return "rejected"
    if of._is_live(cafe) and (rec.review_state == "published" or rec.handed_over_at):
        return "live"
    if rec.review_state == "published" or rec.handed_over_at:
        return "approved"
    if rec.review_state == "changes_requested":
        return "fix" if of.fix_list(rec) else "checking_fixes"
    if rec.review_state in ("submitted", "approved") or of._state(rec).get("submittedAt"):
        return "checking"
    return "filling"


async def self_apply(db: AsyncSession, user: User, name: str, city: str, area: Optional[str], maps: Optional[str],
                     pincode: Optional[str] = None, address: Optional[str] = None, lat: Optional[float] = None, lng: Optional[float] = None, by: Optional[str] = None) -> dict:
    now = svc.utcnow()
    mine = (await db.execute(select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id)
                             .where(AcquisitionRecord.claimant_user_id == user.id))).all()
    open_ones = [(r, c) for r, c in mine if r.review_state != "rejected"]
    if open_ones:                                   # one application per person: carry on with it
        r, c = open_ones[0]
        return _result(c, r, False)
    recent_reject = [r for r, _c in mine if r.review_state == "rejected" and r.reviewed_at and svc.aware(r.reviewed_at) > now - timedelta(days=REAPPLY_DAYS)]
    if recent_reject:
        raise ConflictException(message="We couldn't list your café last time. Please talk to us on WhatsApp before applying again.", error_code="REAPPLY_WAIT")
    today = (await db.execute(select(func.count()).select_from(AcquisitionRecord).where(
        AcquisitionRecord.claimant_user_id == user.id, AcquisitionRecord.claimed_at > now - timedelta(days=1)))).scalar() or 0
    if today >= PER_DAY:
        raise ConflictException(message="You've applied a few times today. Please try again tomorrow.", error_code="APPLY_LIMIT")
    name, city = name.strip(), city.strip()
    area = (area or "").strip() or city
    try:
        maps = clean_url(maps) if maps else None
    except ValueError as e:
        raise ValidationException(message=str(e), error_code="LINK_INVALID")
    staff = await of._is_staff(db, user)
    dups = await act.find_duplicates(db, name, city, None, None, maps)
    if dups:
        cafe = dups[0]
        if not cafe.is_lead_listing:
            raise ConflictException(message=f"{cafe.name} is already on KHEL-O. If you run it, message us on WhatsApp and we'll sort it.", error_code="ALREADY_LIVE")
        rec = await svc.ensure_record(db, cafe, None)
        await svc.lock_record(db, rec)
        from app.services.admin_alerts import alert_admins
        st, page, published = of._state(rec), f"/admin/acquisition/cafes/{cafe.id}", rec.review_state == "published"
        taken = bool(rec.claimant_user_id and rec.claimant_user_id != user.id)
        # Someone filled this café's form without signing in. Knowing the café's name must not open their phone number and prices.
        filled = not rec.claimant_user_id and bool(st.get("answers"))
        if not staff and (taken or filled):
            of.note_person(st, user)
            if published:
                st["claimAskedAt"] = st.get("claimAskedAt") or now.isoformat()
            of._put_state(rec, st)
            await db.commit()
            await alert_admins(db, f"{'Second person' if taken else 'Someone'} applied: {cafe.name}",
                               f"{user.full_name or 'Someone'} ({user.email}) says this is their café" + (", but someone else signed in for it first." if taken else ". Its form was already filled by someone who didn't sign in.") + " Check who runs it.",
                               page, dedupe=f"apply-2nd-{rec.id}-{user.id}")
            raise ConflictException(message="Someone has already applied for this café. We'll call you to sort it out." if taken else
                                    "This café's form is already started. Open the link KHEL-O sent you on WhatsApp to finish it. No link? Message us and we'll sort it out.",
                                    error_code="ALREADY_CLAIMED" if taken else "FORM_STARTED")
        if published and not staff:                 # their details are already up: what they want is the dashboard
            of._put_state(rec, {**st, "claimAskedAt": st.get("claimAskedAt") or now.isoformat()})
        rec.assigned_to = rec.assigned_to or await _intern_from(db, by)
        if not staff:
            rec.claimant_user_id, rec.claimed_at = user.id, now
        out = _result(cafe, rec, False)
        await db.commit()
        if published and not staff:
            await alert_admins(db, f"{cafe.name}: owner wants their dashboard", f"{user.full_name or 'Someone'} ({user.email}) says this is their café. Check it's really them, then give them the dashboard.",
                               page, dedupe=f"claim-{rec.id}-{user.id}")
        return out
    made = await act.add_new_cafe(db, user, NewCafeIn(name=name, area=area, city=city, maps_url=maps, force=True), assign_to=None)
    cafe = await db.get(Cafe, UUID(made["id"]))
    rec = await svc.ensure_record(db, cafe, None)
    rec.assigned_to, rec.source, rec.interest = await _intern_from(db, by), "self", "interested"
    rec.stage = "info_pending"
    cafe.lead_sources = ["self"]
    if pincode and re.fullmatch(r"[1-9]\d{5}", pincode):
        cafe.pincode = pincode
    if address and address.strip().lower() != area.lower():
        cafe.address_line1 = address.strip()[:255]
    if lat is not None and lng is not None and -90 <= lat <= 90 and -180 <= lng <= 180:
        cafe.latitude, cafe.longitude = lat, lng
    cafe.lead_status = "interested"
    cafe.lead_owner_name = cafe.lead_owner_name or (user.full_name or None)
    if not staff:
        rec.claimant_user_id, rec.claimed_at = user.id, now
    out = _result(cafe, rec, True)
    await db.commit()
    from app.services.admin_alerts import alert_admins
    await alert_admins(db, f"New café application: {name}", f"{user.full_name or user.email} applied from the app." + ("" if rec.assigned_to else " No intern yet."),
                       "/admin/joining", dedupe=f"apply-new-{rec.id}")
    return out
