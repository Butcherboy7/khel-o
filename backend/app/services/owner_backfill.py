"""Bring cafés that applied through the OLD "Become a partner" wizard into the acquisition desk.

Those owners (real accounts, not test or KHEL-O ones) have no acquisition record, so interns and the admin acquisition
pages never saw them. For each one we create a record: source "self", the owner as claimant, interested, nobody assigned.
Their café is not touched. Dry run by default: nothing is written unless apply=True.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.acquisition import AcquisitionRecord
from app.models.cafe import Cafe, VerificationStatus
from app.models.user import User
from app.services import acquisition_service as svc

JUNK = ("test", "re", "ok", "uzzu", "main nahi bataunga")


async def plan(db: AsyncSession) -> list[dict]:
    have = select(AcquisitionRecord.cafe_id)
    rows = (await db.execute(
        select(Cafe, User).join(User, User.id == Cafe.owner_id)
        .where(Cafe.id.not_in(have), Cafe.is_lead_listing == False, Cafe.verification_status.in_((VerificationStatus.PENDING, VerificationStatus.DRAFT)),  # noqa: E712
               ~User.email.ilike("%@example.com"), ~User.email.ilike("%@khel-o.com")))).all()
    out = []
    for c, u in rows:
        junk = c.name.strip().lower() in JUNK or c.name.strip().lower().startswith("test")
        out.append({"cafeId": c.id, "name": c.name, "owner": u.email, "ownerId": u.id, "status": c.verification_status.value, "junk": junk})
    return out


async def run(db: AsyncSession, apply: bool = False) -> list[str]:
    lines = []
    for p in await plan(db):
        what = "pending approval" if p["status"] == "pending" else "started, never finished"
        lines.append(f"{'SKIP (looks like a test)' if p['junk'] else 'ADD'}: {p['name']} | {p['owner']} | {what}")
        if p["junk"] or not apply:
            continue
        cafe = await db.get(Cafe, p["cafeId"])
        rec = await svc.ensure_record(db, cafe, None)
        rec.source, rec.interest, rec.claimant_user_id, rec.claimed_at = "self", "interested", p["ownerId"], cafe.created_at
        rec.research = {**(rec.research or {}), "legacyApplication": {"cafeStatus": p["status"]}}
        await svc.recompute(db, cafe, rec)
    if apply:
        await db.commit()
    return lines
