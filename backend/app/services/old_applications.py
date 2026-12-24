"""Owners who applied through the OLD "Become a partner" pages, before the details form existed.

Their café belongs to their own login already and has no acquisition record, so the form, the status page, reminders and
Publish all pass them by. `move` turns the café into the same thing a new application is: held by KHEL-O until it is
approved, with the owner as the claimant and everything they already told us filled in on the form.
"""
from __future__ import annotations

from typing import Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, NotFoundException, ValidationException
from app.models.acquisition import AcquisitionRecord
from app.models.cafe import Cafe, VerificationStatus
from app.models.user import User, UserRole
from app.models.user_role import UserRoleMapping
from app.services import acquisition_actions as act
from app.services import acquisition_service as svc
from app.services import owner_form as of

OPEN = (VerificationStatus.PENDING, VerificationStatus.DRAFT, VerificationStatus.CHANGES_REQUESTED)
JUNK = ("test", "re", "ok", "uzzu", "main nahi bataunga")
# How owners typed the two games the form asks about by name.
_GAMES = {"gta6": of.GTA6, "gtavi": of.GTA6, "grandtheftautovi": of.GTA6, "grandtheftauto6": of.GTA6,
          "gta5": "GTA V", "gtav": "GTA V", "grandtheftautov": "GTA V", "grandtheftauto5": "GTA V"}


async def waiting(db: AsyncSession) -> list[Cafe]:
    """Old applications that never finished. Unfinished drafts by our own team or named like a test are left out."""
    rows = (await db.execute(select(Cafe, User).join(User, User.id == Cafe.owner_id).where(Cafe.is_lead_listing.is_(False), Cafe.verification_status.in_(OPEN)))).all()
    staff = set((await db.execute(select(UserRoleMapping.user_id).where(UserRoleMapping.role.in_((UserRole.ADMIN, UserRole.INTERN))))).scalars().all())
    out = []
    for c, u in rows:
        name = (c.name or "").strip().lower()
        if c.verification_status == VerificationStatus.DRAFT and (u.id in staff or u.role in (UserRole.ADMIN, UserRole.INTERN) or name in JUNK or name.startswith("test")):
            continue
        out.append(c)
    return out


def where_it_stands(cafe: Cafe) -> tuple[str, str]:
    """(group on the Cafés joining page, one plain sentence)"""
    if cafe.verification_status == VerificationStatus.CHANGES_REQUESTED:
        return "fixing", f"Applied on the old sign-up page. You asked: {(cafe.rejection_reason or 'a change').strip()}. Send the new form so they can finish in one place."
    if cafe.verification_status == VerificationStatus.DRAFT:
        return "waiting", "Started the old sign-up page and never finished. Send the new form."
    return "check", "Applied on the old sign-up page. Send the new form to get what is missing, or approve it as it is."


def _known(cafe: Cafe, rec: AcquisitionRecord, eff: dict, owner: User) -> dict:
    """The form's answers, filled with everything the old application had."""
    a = of._prefill(cafe, rec, eff)
    games: list[str] = []
    for names in (cafe.supported_games or {}).values() if isinstance(cafe.supported_games, dict) else []:
        for g in names if isinstance(names, list) else []:
            g = str(g).strip()
            games.append(_GAMES.get("".join(ch for ch in g.lower() if ch.isalnum()), g)[:40])
    a["games"] = list(dict.fromkeys([*a["games"], *(g for g in games if g)]))[:40]
    a["ownerName"] = a.get("ownerName") or owner.full_name
    a["whatsapp"] = a.get("whatsapp") or of._good_phone(owner.phone_number)
    return a


async def _twin(db: AsyncSession, cafe: Cafe) -> Optional[str]:
    """The Booking soon page KHEL-O made for the same café, if there is one: two pages for one café confuse players."""
    from app.services.cafe_joining import _key
    rows = (await db.execute(select(Cafe).where(Cafe.is_lead_listing.is_(True), Cafe.is_active.is_(True), Cafe.id != cafe.id, Cafe.city.ilike((cafe.city or "").strip())))).scalars().all()
    return next((c.name for c in rows if _key(c.name) and _key(c.name) == _key(cafe.name)), None)


async def move(db: AsyncSession, cafe_id: UUID, admin: User) -> tuple[Cafe, AcquisitionRecord, Optional[str]]:
    """Idempotent: a second tap just sends the same form again."""
    cafe = (await db.execute(select(Cafe).where(Cafe.id == cafe_id).with_for_update())).scalars().first()
    if cafe is None:
        raise NotFoundException(message="We couldn't find that café.", error_code="CAFE_NOT_FOUND")
    rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe_id))).scalars().first()
    if rec is not None and (rec.research or {}).get("legacyApplication", {}).get("ownerId") and cafe.is_lead_listing:
        if rec.handed_over_at or rec.review_state in ("published", "rejected"):
            raise ConflictException(message="This café is already past the form.", error_code="NOT_OLD_APPLICATION")
        return cafe, rec, await _twin(db, cafe)
    if cafe.is_lead_listing or cafe.verification_status not in OPEN:
        raise ConflictException(message="This isn't an old application any more. Refresh the page.", error_code="NOT_OLD_APPLICATION")
    owner = await db.get(User, cafe.owner_id)
    if owner is None or (owner.email or "").endswith("@khel-o.com"):
        raise ValidationException(message="This café has no real owner login.", error_code="NO_OWNER")
    other = (await db.execute(select(AcquisitionRecord.id).where(AcquisitionRecord.claimant_user_id == owner.id, AcquisitionRecord.cafe_id != cafe.id,
                                                                 AcquisitionRecord.review_state != "rejected").limit(1))).first()
    if other:
        raise ConflictException(message="This owner already started the new form for another café. Open that one instead.", error_code="ALREADY_APPLIED")
    was = {"cafeStatus": cafe.verification_status.value, "isActive": bool(cafe.is_active), "asked": cafe.rejection_reason, "ownerId": str(owner.id),
           "role": getattr(owner.role, "value", str(owner.role)), "movedAt": svc.utcnow().isoformat(), "movedBy": admin.email}
    holder = await act.placeholder_owner(db, cafe.name, cafe.city, None)
    cafe.owner_id = holder.id
    cafe.is_lead_listing, cafe.is_active = True, False          # nobody sees it until it is published, like any new application
    cafe.verification_status, cafe.rejection_reason = VerificationStatus.VERIFIED, None
    cafe.amenities = list(dict.fromkeys(of.OLD_AMENITY.get(x, x) for x in cafe.amenities or []))
    cafe.lead_status, cafe.lead_owner_name = "interested", cafe.lead_owner_name or owner.full_name
    await db.flush()
    if not (await db.execute(select(Cafe.id).where(Cafe.owner_id == owner.id).limit(1))).first():
        # No café of their own any more: back to a player until you give them the dashboard. Payout details stay on their login.
        for m in (await db.execute(select(UserRoleMapping).where(UserRoleMapping.user_id == owner.id, UserRoleMapping.role == UserRole.CAFE_OWNER))).scalars().all():
            await db.delete(m)
        if owner.role == UserRole.CAFE_OWNER:
            owner.role = UserRole.GAMER
        if not (await db.execute(select(UserRoleMapping.id).where(UserRoleMapping.user_id == owner.id, UserRoleMapping.role == UserRole.GAMER).limit(1))).first():
            db.add(UserRoleMapping(user_id=owner.id, role=UserRole.GAMER, cafe_id=None))
    rec = rec or await svc.ensure_record(db, cafe, None)
    rec.source, rec.interest, rec.claimant_user_id, rec.claimed_at = "self", "interested", owner.id, svc.utcnow()
    eff = svc.effective_listing(cafe, await svc.live_tiers(db, cafe.id), rec.draft or {})
    rec.research = {**(rec.research or {}), "legacyApplication": was}
    of._put_state(rec, {**of._state(rec), "answers": _known(cafe, rec, eff, owner)})
    from app.services.acquisition_review import audit
    audit(db, admin, "acq.old_application_moved", cafe, was["cafeStatus"])
    await svc.recompute(db, cafe, rec)
    await db.commit()
    return cafe, rec, await _twin(db, cafe)
