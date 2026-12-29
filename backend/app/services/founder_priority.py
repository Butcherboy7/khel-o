"""The founder's High priority list on the intern desk: for one café, exactly what to ask and the message to send.

It lives in the record's `research` (no table of its own): `priorityAsk` = {why, ask, message, got, note, setAt, doneAt},
and `onHold` = {why} for a café nobody should message for now, `callAndFill` = call them though they haven't said yes yet.
"""
from __future__ import annotations

from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundException, ValidationException
from app.models.acquisition import AcquisitionRecord
from app.models.cafe import Cafe
from app.models.lead_request import LeadCallLog
from app.models.user import User
from app.services import acquisition_service as svc

_OVER = ("submitted", "approved", "published", "rejected")      # it is with the founder, live, or closed


def of_record(rec: AcquisitionRecord) -> Optional[dict]:
    """The open ask on this café, or None once it is finished or has moved on."""
    p = (rec.research or {}).get("priorityAsk")
    return p if p and not p.get("doneAt") and rec.review_state not in _OVER else None


def on_hold(rec: AcquisitionRecord) -> Optional[str]:
    return ((rec.research or {}).get("onHold") or {}).get("why")


def set_ask(rec: AcquisitionRecord, why: str, ask: list[str], message: str) -> None:
    """`message` may hold {link}: the owner's own form link goes there."""
    rec.research = {**(rec.research or {}), "priorityAsk": {"why": why, "ask": ask, "message": message, "got": [], "note": "", "setAt": svc.utcnow().isoformat()}}


def set_hold(rec: AcquisitionRecord, why: Optional[str]) -> None:
    rec.research = {**{k: v for k, v in (rec.research or {}).items() if k != "onHold"}, **({"onHold": {"why": why}} if why else {})}


def set_call(rec: AcquisitionRecord) -> None:
    """Put a café on the "call and take the details" note although nobody has heard a yes from them yet."""
    rec.research = {**(rec.research or {}), "callAndFill": True}


async def save(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User, got: list[int], note: str, done: bool) -> dict:
    """What the intern has so far. `done` takes it off the list and tells the founder."""
    await svc.lock_record(db, rec)
    p = of_record(rec)
    if p is None:
        raise NotFoundException(message="This café isn't on the High priority list any more. Refresh the page.", error_code="NOT_PRIORITY")
    got, note = sorted({i for i in got if 0 <= i < len(p["ask"])}), note.strip()
    if done and len(got) < len(p["ask"]):
        raise ValidationException(message="Tick every answer first.", error_code="ANSWERS_LEFT")
    p = {**p, "got": got, "note": note, **({"doneAt": svc.utcnow().isoformat(), "doneBy": user.full_name} if done else {})}
    rec.research = {**(rec.research or {}), "priorityAsk": p}
    if done:
        db.add(LeadCallLog(cafe_id=cafe.id, admin_id=user.id, kind="note", note=("Got every High priority answer. " + note).strip()))
    await db.commit()
    if done:
        from app.services.admin_alerts import alert_admins
        await alert_admins(db, f"{svc.display(cafe, rec)[0]}: all answers are in", (note or "Your intern ticked everything you asked for.")[:300],
                           f"/admin/acquisition/cafes/{cafe.id}", f"priority-done-{cafe.id}-{p['setAt']}")
    return {"got": got, "note": note, "done": done}
