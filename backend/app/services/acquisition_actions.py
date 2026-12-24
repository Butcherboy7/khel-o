"""Acquisition workspace actions: log a call, follow-up tasks, internal fields, add a café, next café, the lists."""
import re
import secrets
import string
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import quote_plus
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, ForbiddenException, NotFoundException, ValidationException
from app.core.security import get_password_hash
from app.core.time import IST
from app.models.acquisition import AcquisitionRecord, AcquisitionTask
from app.models.cafe import Cafe, VerificationStatus
from app.models.lead_request import LeadCallLog
from app.models.user import User, UserRole
from app.models.user_role import UserRoleMapping
from app.schemas.acquisition import CONNECTED_KINDS, CallIn, InternalPatchIn, NewCafeIn, clean_url, ig_handle, india_phone
from app.services import acquisition_service as svc
from app.services.acquisition_stage import STAGE_LABELS

PLACEHOLDER_PHONE = "0000000000"
RESEARCH_KEYS = ("mapsChecked", "instagramChecked", "phoneVerified", "hoursFound", "photosSeen", "notes")
ONBOARDING_KEYS = ("wantsBookings", "ownerEmail", "opsName", "opsPhone", "founderSpoke")
_LONG_DIGITS = re.compile(r"\+?(?:\d[ -]?){12,}")
_PHONE = re.compile(r"(?:91|0)?[6-9]\d{9}")


def no_secrets(*texts: Optional[str]) -> None:
    """Interns must not type card or bank numbers into notes. Long digit runs are refused, except an Indian phone
    number written with +91 / 0 in front (12 digits), which interns note all the time."""
    for t in texts:
        for m in _LONG_DIGITS.finditer(t or ""):
            if not _PHONE.fullmatch(re.sub(r"\D", "", m.group(0))):
                raise ValidationException(message="Please don't write card, bank or payment numbers here.", error_code="NO_PAYMENT_DETAILS")


def _future(raw: str) -> datetime:
    """A call-back time: not in the past (a few minutes of slack), not more than 6 months away."""
    due = svc.parse_due(raw)
    now = svc.utcnow()
    if due < now - timedelta(minutes=10):
        raise ValidationException(message="That time has already passed. Pick a time later today or another day.", error_code="DATE_PAST")
    if due > now + timedelta(days=183):
        raise ValidationException(message="Pick a time within the next 6 months.", error_code="DATE_FAR")
    return due


def _phone(raw: Optional[str]) -> Optional[str]:
    if not raw or not raw.strip():
        return None
    try:
        return india_phone(raw)
    except ValueError as e:
        raise ValidationException(message=str(e), error_code="PHONE_INVALID")


# ------------------------------------------------------------------ calls
async def add_call(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User, p: CallIn) -> dict:
    no_secrets(p.note, p.reason)
    now = svc.utcnow()
    meta: dict = {}
    if p.preferred_time:
        meta["preferredTime"] = p.preferred_time
    if p.reason:
        meta["reason"] = p.reason
    no_secrets(p.setups, p.photos_by, p.competitor)
    for k, v in (("setups", p.setups), ("gta6", p.gta6), ("photosBy", p.photos_by), ("competitor", p.competitor)):
        if v and str(v).strip():
            meta[k] = str(v).strip()
    if p.founder_call:
        meta["founderCall"] = True
    if p.called_at:
        try:
            ca = datetime.fromisoformat(p.called_at.replace("Z", "+00:00"))
            if ca.tzinfo is None:
                ca = ca.replace(tzinfo=IST)
            if svc.utcnow() - timedelta(days=3) <= ca <= svc.utcnow() + timedelta(minutes=5):
                meta["calledAt"] = ca.astimezone(timezone.utc).isoformat()
        except ValueError:
            pass
    await svc.lock_record(db, rec)
    owner_for = rec.assigned_to or user.id
    kind = p.kind
    # Everything this entry changes, so Undo can put it back exactly (not just delete the log line).
    snap = {"interest": rec.interest, "research": dict(rec.research or {}),
            "lastContactedAt": svc.aware(cafe.lead_last_contacted_at).isoformat() if cafe.lead_last_contacted_at else None,
            "ownerName": cafe.lead_owner_name, "ownerPhone": cafe.lead_owner_phone, "createdTasks": [], "closedTasks": []}
    created: list[AcquisitionTask] = []

    def task(k: str, due: datetime, note: str) -> None:
        created.append(svc.add_task(db, cafe.id, owner_for, k, due, note, user.id))

    if kind == "call_back":
        if not p.callback_at:
            raise ValidationException(message="Pick when to call back.", error_code="CALLBACK_TIME_REQUIRED")
        due = _future(p.callback_at)
        meta["callbackAt"] = due.isoformat()
        task("callback", due, p.note or "Call back")
    entry = LeadCallLog(cafe_id=cafe.id, admin_id=user.id, kind=kind, note=(p.note or "").strip() or None, meta=meta or None)
    db.add(entry)
    if kind not in svc.NO_CONTACT_UPDATE:
        cafe.lead_last_contacted_at = now
    research = dict(rec.research or {})

    if kind == "wrong_number":
        research["phoneVerified"] = False
        task("other", now, "Find the right phone number")
    elif kind in ("spoke_staff", "spoke_owner", "interested"):
        if p.owner_name and p.owner_name.strip():
            cafe.lead_owner_name = p.owner_name.strip()[:120]
        if p.owner_phone:
            cafe.lead_owner_phone = _phone(p.owner_phone)
        research["phoneVerified"] = True
        if p.callback_at:
            task("callback", _future(p.callback_at), p.note or "Call back the owner")
    if kind == "interested":
        rec.interest = "interested"
    elif kind == "not_interested":
        rec.interest = "not_interested"
        if p.retry_in_days:
            task("other", now + timedelta(days=p.retry_in_days), "Try again (said not interested)")
    elif kind in ("spoke_owner", "spoke_staff") and p.interest:
        rec.interest = p.interest
    elif kind == "wa_requested":
        tomorrow = (datetime.now(IST) + timedelta(days=1)).replace(hour=11, minute=0, second=0, microsecond=0)
        task("promised_info", tomorrow.astimezone(timezone.utc), "Owner asked for details on WhatsApp")
    elif kind == "no_answer":
        await db.flush()
        rows = (await db.execute(select(LeadCallLog.kind).where(LeadCallLog.cafe_id == cafe.id).order_by(LeadCallLog.created_at.desc()).limit(40))).scalars().all()
        streak = 0
        for k in rows:
            if k in ("no_answer", "busy"):
                streak += 1
            elif k in CONNECTED_KINDS:
                break
        if streak >= 3 and not any(t.note == "Try once more next week" for t in await svc.open_tasks(db, cafe.id)):
            task("other", now + timedelta(days=7), "Try once more next week")

    if kind in CONNECTED_KINDS and kind != "call_back":
        fresh = {id(t) for t in created}
        for t in await svc.open_tasks(db, cafe.id):
            if id(t) not in fresh and t.kind in ("callback", "promised_info"):
                t.status, t.completed_at = "done", now
                snap["closedTasks"].append(str(t.id))
    rec.research = research
    rec.updated_by = user.id
    await db.flush()
    ready = await svc.recompute(db, cafe, rec)
    if rec.interest == "interested" and not ready["hasUsablePhotos"] and not any(t.kind == "awaiting_photos" for t in await svc.open_tasks(db, cafe.id)):
        task("awaiting_photos", now + timedelta(days=2), "Ask the owner for photos")
        await db.flush()
        await svc.sync_next_follow_up(db, cafe)
    await db.flush()
    snap["createdTasks"] = [str(t.id) for t in created]
    entry.meta = {**meta, "_undo": snap}
    await db.commit()
    await _tell_founder(db, cafe, user, kind, p, meta)
    return {"stage": rec.stage, "stageLabel": STAGE_LABELS.get(rec.stage, rec.stage), "readiness": ready, "logId": str(entry.id),
            "tasks": [svc.task_out(t) for t in await svc.open_tasks(db, cafe.id)], "interest": rec.interest}


async def _tell_founder(db: AsyncSession, cafe: Cafe, user: User, kind: str, p: CallIn, meta: dict) -> None:
    """Push the moments the founder must know about the minute they happen. Never fails the call log."""
    from app.services.admin_alerts import alert_admins
    who = (user.full_name or "Intern").split(" ")[0]
    facts = " · ".join(x for x in (meta.get("setups"), {"yes": "has GTA 6", "no": "no GTA 6"}.get(meta.get("gta6") or ""),
                                    meta.get("photosBy") and f"photos {meta['photosBy']}", (p.note or "").strip()[:120]) if x)
    url = "/admin/acquisition/activity"
    try:
        if meta.get("founderCall"):
            await alert_admins(db, f"Call this owner: {cafe.name}", f"{who} says the owner needs you. {facts}".strip(), url)
        elif kind == "interested":
            await alert_admins(db, f"Interested: {cafe.name}", f"{who}: {facts or 'no details written'}", url)
        elif kind == "not_interested" and (meta.get("competitor") or "platform" in (meta.get("reason") or "").lower()):
            await alert_admins(db, f"Lost to a competitor: {cafe.name}", f"{meta.get('competitor') or 'Another platform'} · {who}", url)
    except Exception:  # noqa: BLE001
        pass


async def delete_call(db: AsyncSession, log_id: UUID, user: User) -> dict:
    """Undo, within a minute: remove the entry and put back everything it changed (interest, research, owner details,
    last contact, the follow-ups it created or closed)."""
    log = await db.get(LeadCallLog, log_id)
    if log is None or log.admin_id != user.id or log.kind in ("submitted", "review", "stage_change"):
        raise NotFoundException(message="We couldn't find that entry.", error_code="LOG_NOT_FOUND")
    if (svc.utcnow() - svc.aware(log.created_at)).total_seconds() > 75:
        raise ForbiddenException(message="You can only undo within a minute.", error_code="UNDO_EXPIRED")
    cafe = await db.get(Cafe, log.cafe_id)
    rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == log.cafe_id))).scalars().first()
    snap = (log.meta or {}).get("_undo") if isinstance(log.meta, dict) else None
    if snap and rec and cafe:
        await svc.lock_record(db, rec)
        rec.interest = snap.get("interest")
        # Undo the call, never what the owner or founder did in that minute.
        now_r = rec.research or {}
        rec.research = {**{k: v for k, v in (snap.get("research") or {}).items() if k not in ("ownerForm", "handover")},
                        **{k: now_r[k] for k in ("ownerForm", "handover") if k in now_r}}
        last = snap.get("lastContactedAt")
        cafe.lead_last_contacted_at = datetime.fromisoformat(last) if last else None
        cafe.lead_owner_name = snap.get("ownerName")
        cafe.lead_owner_phone = snap.get("ownerPhone")
        for tid in snap.get("createdTasks") or []:
            t = await db.get(AcquisitionTask, UUID(tid))
            if t is not None:
                await db.delete(t)
        for tid in snap.get("closedTasks") or []:
            t = await db.get(AcquisitionTask, UUID(tid))
            if t is not None and t.status == "done":
                t.status, t.completed_at = "open", None
    await db.delete(log)
    await db.flush()
    if rec and cafe:
        await svc.recompute(db, cafe, rec)
    await db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ internal fields
async def patch_internal(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User, is_admin: bool, p: InternalPatchIn) -> dict:
    sent = p.model_fields_set
    no_secrets(p.lead_notes, (p.research or {}).get("notes") if p.research else None, p.owner_feedback_add.text if p.owner_feedback_add else None)
    if "lead_owner_name" in sent:
        cafe.lead_owner_name = (p.lead_owner_name or "").strip() or None
    if "lead_owner_phone" in sent:
        cafe.lead_owner_phone = _phone(p.lead_owner_phone)
    try:
        if "lead_instagram" in sent:
            cafe.lead_instagram = ig_handle(p.lead_instagram)
        if "lead_website" in sent:
            cafe.lead_website = clean_url(p.lead_website)
    except ValueError as e:
        raise ValidationException(message=str(e), error_code="LINK_INVALID")
    if "lead_ig_followers" in sent:
        cafe.lead_ig_followers = p.lead_ig_followers
    if "lead_notes" in sent:
        cafe.lead_notes = (p.lead_notes or "").strip() or None
    if p.priority is not None and is_admin:
        rec.priority = p.priority
    if p.research is not None:
        await svc.lock_record(db, rec)
        r = dict(rec.research or {})
        for k in RESEARCH_KEYS:
            if k in p.research:
                v = p.research[k]
                r[k] = (str(v)[:2000] if k == "notes" else (None if v is None else bool(v)))
        if isinstance(p.research.get("onboarding"), dict):
            ob = dict(r.get("onboarding") or {})
            for k in ONBOARDING_KEYS:
                if k in p.research["onboarding"]:
                    if k == "founderSpoke" and not is_admin:
                        continue
                    v = p.research["onboarding"][k]
                    if k == "ownerEmail" and v and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", str(v).strip()):
                        raise ValidationException(message="That email doesn't look right. It should look like name@gmail.com.", error_code="EMAIL_INVALID")
                    if k == "opsPhone" and v:
                        v = _phone(str(v))
                    ob[k] = bool(v) if k in ("wantsBookings", "founderSpoke") else str(v or "").strip()[:255]
            r["onboarding"] = ob
        rec.research = r
    if p.owner_feedback_add:
        fb = list(rec.owner_feedback or [])
        fb.append({"tag": p.owner_feedback_add.tag, "text": p.owner_feedback_add.text.strip(), "at": svc.utcnow().isoformat(), "by": user.full_name})
        rec.owner_feedback = fb
    rec.updated_by = user.id
    ready = await svc.recompute(db, cafe, rec)
    await db.commit()
    return {"stage": rec.stage, "stageLabel": STAGE_LABELS.get(rec.stage, rec.stage), "readiness": ready, "research": rec.research,
            "ownerFeedback": rec.owner_feedback}


# ------------------------------------------------------------------ tasks
async def create_task(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User, kind: str, due: str, note: Optional[str]) -> dict:
    no_secrets(note)
    t = svc.add_task(db, cafe.id, rec.assigned_to or user.id, kind, _future(due), note, user.id)
    await db.flush()
    await svc.sync_next_follow_up(db, cafe)
    await db.commit()
    return svc.task_out(t)


async def patch_task(db: AsyncSession, task_id: UUID, user: User, is_admin: bool, status: Optional[str], due: Optional[str],
                     escalate: Optional[bool], note: Optional[str]) -> dict:
    t = await db.get(AcquisitionTask, task_id)
    if t is None or (not is_admin and t.assigned_to != user.id):
        raise NotFoundException(message="We couldn't find that follow-up.", error_code="TASK_NOT_FOUND")
    cafe = await db.get(Cafe, t.cafe_id)
    if status:
        t.status = status
        t.completed_at = svc.utcnow() if status == "done" else None
    if due:
        t.due_at = _future(due)
    if note is not None:
        no_secrets(note)
        t.note = note.strip() or None
    if escalate is True and not t.escalated:
        t.escalated = True
        from app.services.admin_alerts import alert_admins
        await alert_admins(db, "Intern needs you", f"{cafe.name}: {t.note or t.kind}", "/admin/acquisition")
    await db.flush()
    if cafe:
        await svc.sync_next_follow_up(db, cafe)
    await db.commit()
    return svc.task_out(t, {t.cafe_id: cafe.name if cafe else None})


async def list_tasks(db: AsyncSession, user: User, is_admin: bool, scope: str = "mine") -> dict:
    stmt = select(AcquisitionTask).where(AcquisitionTask.status == "open")
    if not (is_admin and scope == "all"):
        stmt = stmt.where(AcquisitionTask.assigned_to == user.id)
    rows = list((await db.execute(stmt.order_by(AcquisitionTask.due_at))).scalars().all())
    names: dict = {}
    phones: dict = {}
    if rows:
        for r, c in (await db.execute(select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id)
                                      .where(Cafe.id.in_({t.cafe_id for t in rows})))).all():
            names[c.id] = svc.display(c, r)[0]
            prof = ((r.draft or {}).get("profile") or {})
            # The number the intern last typed, else the live one; placeholder zeros mean "no phone".
            ph = prof.get("phone") or c.phone_number
            phones[c.id] = ph if ph and ph.strip("0+ ") else None
    start, end = svc.ist_day_bounds()
    now = svc.utcnow()
    groups = {"overdue": [], "today": [], "tomorrow": [], "week": [], "later": [], "waitingOwner": [], "waitingFounder": []}
    for t in rows:
        o = svc.task_out(t, names)
        o["phone"] = phones.get(t.cafe_id)
        due = svc.aware(t.due_at)
        if t.kind in ("awaiting_review",) or t.escalated:
            groups["waitingFounder"].append(o)
        elif t.kind in ("promised_info", "awaiting_photos", "instagram_reply") and due >= end:
            groups["waitingOwner"].append(o)
        elif due < start or (due < now and due < end and due.astimezone(IST).date() < now.astimezone(IST).date()):
            groups["overdue"].append(o)
        elif due < end:
            groups["today"].append(o)
        elif due < end + timedelta(days=1):
            groups["tomorrow"].append(o)
        elif due < end + timedelta(days=6):
            groups["week"].append(o)
        else:
            groups["later"].append(o)
    due_count = len(groups["overdue"]) + len(groups["today"])
    return {"groups": groups, "dueCount": due_count, "overdueCount": len(groups["overdue"])}


# ------------------------------------------------------------------ add a café, duplicates
def _maps_for(name: str, area: str, city: str) -> str:
    return "https://www.google.com/maps/search/?api=1&query=" + quote_plus(f"{name} {area} {city}")


async def find_duplicates(db: AsyncSession, name: str, city: str, phone: Optional[str], ig: Optional[str], maps: Optional[str]) -> list[Cafe]:
    conds = [(func.lower(Cafe.name) == name.strip().lower()) & (func.lower(Cafe.city) == city.strip().lower())]
    if phone:
        conds.append(Cafe.phone_number == phone)
    if ig:
        conds.append(func.lower(Cafe.lead_instagram) == ig.lower())
    if maps:
        conds.append(Cafe.google_maps_url == maps)
    return list((await db.execute(select(Cafe).where(or_(*conds)).limit(5))).scalars().all())


def _slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", ".", s.lower()).strip(".")[:60]


async def placeholder_owner(db: AsyncSession, name: str, city: str, phone: Optional[str]) -> User:
    """KHEL-O's own login that holds a café until its real owner is given the dashboard."""
    email = f"{_slugify(name)}.{_slugify(city)}@khel-o.com"
    if (await db.execute(select(User.id).where(User.email == email))).first():
        email = f"{_slugify(name)}.{_slugify(city)}.{secrets.token_hex(2)}@khel-o.com"
    owner = User(id=uuid.uuid4(), email=email, phone_number=phone or PLACEHOLDER_PHONE, full_name=name, role=UserRole.CAFE_OWNER, is_active=True,
                 password_hash=get_password_hash("Khelo@" + "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(14))))
    db.add(owner)
    db.add(UserRoleMapping(id=uuid.uuid4(), user_id=owner.id, role=UserRole.CAFE_OWNER, cafe_id=None))
    await db.flush()
    return owner


async def add_new_cafe(db: AsyncSession, user: User, p: NewCafeIn, assign_to: Optional[UUID] = None) -> dict:
    phone = _phone(p.phone)
    try:
        ig = ig_handle(p.instagram)
        maps = clean_url(p.maps_url)
    except ValueError as e:
        raise ValidationException(message=str(e), error_code="LINK_INVALID")
    dups = await find_duplicates(db, p.name, p.city, phone, ig, maps)
    if dups and not p.force:
        recs = {r.cafe_id: r for r in (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id.in_([d.id for d in dups])))).scalars().all()}
        names = await svc.user_names(db, [r.assigned_to for r in recs.values()])
        err = ConflictException(message=f"This looks like {dups[0].name} ({dups[0].city}). Open that one instead?", error_code="DUPLICATE")
        err.details = [{"id": str(d.id), "name": d.name, "city": d.city, "area": d.address_line2,
                        "mine": bool(recs.get(d.id) and recs[d.id].assigned_to == user.id),
                        "assignedToName": names.get(recs[d.id].assigned_to, "") if recs.get(d.id) else "",
                        "live": not d.is_lead_listing} for d in dups]
        raise err
    name, city, area = p.name.strip(), p.city.strip(), p.area.strip()
    owner = await placeholder_owner(db, name, city, phone)
    email = owner.email
    cafe = Cafe(id=uuid.uuid4(), owner_id=owner.id, name=name, address_line1=area[:255], address_line2=area, city=city,
                state=(p.state or "").strip(), pincode="000000", google_maps_url=(maps or _maps_for(name, area, city))[:500],
                phone_number=phone or PLACEHOLDER_PHONE, email=email, verification_status=VerificationStatus.VERIFIED,
                is_active=False, is_lead_listing=True, waitlist_goal=20, amenities=[], photos=[], supported_games={}, menu_photos=[],
                house_rules=[], social_links={"instagram": ig} if ig else {}, lead_status="new", lead_instagram=ig, lead_sources=["intern"],
                lead_games={})
    db.add(cafe)
    await db.flush()
    rec = await svc.ensure_record(db, cafe, assign_to or user.id)
    rec.updated_by = user.id
    await db.commit()
    return {"id": str(cafe.id), "name": cafe.name}


# ------------------------------------------------------------------ lists
SORTS = ("priority", "area", "last_contacted", "oldest_contact", "follow_up", "info", "recent", "name")


async def list_cafes(db: AsyncSession, user: User, is_admin: bool, *, stage: Optional[str], q: Optional[str], sort: str,
                     page: int, page_size: int, assigned: Optional[str] = None, include_practice: bool = True) -> dict:
    base = select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id)
    if not is_admin:
        base = base.where(AcquisitionRecord.assigned_to == user.id)
    elif assigned == "none":
        base = base.where(AcquisitionRecord.assigned_to.is_(None))
    elif assigned:
        try:
            base = base.where(AcquisitionRecord.assigned_to == UUID(assigned))
        except ValueError:
            raise ValidationException(message="Unknown intern.", error_code="INTERN_INVALID")
    if not include_practice or is_admin:
        base = base.where(AcquisitionRecord.is_practice == False)  # noqa: E712
    rows = (await db.execute(base)).all()
    counts: dict[str, int] = {}
    for rec, _cafe in rows:
        counts[rec.stage] = counts.get(rec.stage, 0) + 1
    needle = (q or "").strip().lower()
    words = [w.lstrip("@") for w in needle.split() if w.lstrip("@")]
    digits = re.sub(r"\D", "", needle)
    # "+91 98480 12345" or "098480 12345" should find "98480 12345": compare the last 10 digits.
    if len(digits) > 10:
        digits = digits[-10:]

    def match(rec, cafe) -> bool:
        if stage and rec.stage != stage:
            return False
        if not needle:
            return True
        prof = (rec.draft or {}).get("profile") or {}
        hay = " ".join([cafe.name or "", prof.get("name") or "", cafe.address_line2 or "", prof.get("area") or "", cafe.city or "",
                        cafe.lead_instagram or "", prof.get("instagram") or ""]).lower()
        # Every word must appear somewhere: "respawn kompally" finds Respawn in Kompally.
        if words and all(w in hay for w in words):
            return True
        if not digits or len(digits) < 4:
            return False
        phones = [cafe.phone_number, cafe.lead_owner_phone, prof.get("phone"), prof.get("whatsapp")]
        return any(digits in re.sub(r"\D", "", p) for p in phones if p)

    sel = [(r, c) for r, c in rows if match(r, c)]
    demand = await svc.demand_for(db, [c.id for _, c in sel])
    names = await svc.user_names(db, [r.assigned_to for r, _ in sel])
    ready_cache: dict = {}
    # info % needs readiness; compute basic % cheaply from the effective listing without extra queries for tiers (use live counts)
    from app.models.hardware_tier import HardwareTier
    tier_rows = (await db.execute(select(HardwareTier).where(HardwareTier.cafe_id.in_([c.id for _, c in sel]), HardwareTier.is_active == True))).scalars().all() if sel else []  # noqa: E712
    by_cafe: dict = {}
    for t in tier_rows:
        by_cafe.setdefault(t.cafe_id, []).append(t)
    kinds_rows = (await db.execute(select(LeadCallLog.cafe_id, LeadCallLog.kind).where(LeadCallLog.cafe_id.in_([c.id for _, c in sel])))).all() if sel else []
    kinds_by: dict = {}
    for cid, k in kinds_rows:
        kinds_by.setdefault(cid, set()).add(k)
    from app.services import acquisition_readiness as rd
    items = []
    for rec, cafe in sel:
        eff = svc.effective_listing(cafe, by_cafe.get(cafe.id, []), rec.draft or {})
        r = rd.evaluate(eff, kinds_by.get(cafe.id, set()), {"research": rec.research, "interest": rec.interest})
        d = demand.get(cafe.id, {})
        items.append({
            "id": str(cafe.id), "name": svc.display(cafe, rec)[0], "area": svc.display(cafe, rec)[1], "city": cafe.city,
            # The number the intern last typed (draft) wins over the live one, so a corrected number is what the list dials.
            "phone": (eff["profile"].get("phone") or None) if (eff["profile"].get("phone") or "")[-10:] != PLACEHOLDER_PHONE else None,
            "whatsapp": eff["profile"].get("whatsapp") or None,
            "stage": rec.stage, "stageLabel": STAGE_LABELS.get(rec.stage, rec.stage), "priority": rec.priority,
            "basicPct": r["levels"]["basic"]["pct"], "verifiedPct": r["levels"]["verified"]["pct"], "fullPct": r["levels"]["full"]["pct"],
            "lastContactedAt": svc.aware(cafe.lead_last_contacted_at).isoformat() if cafe.lead_last_contacted_at else None,
            "nextFollowUp": cafe.lead_next_follow_up.isoformat() if cafe.lead_next_follow_up else None,
            "assignedTo": str(rec.assigned_to) if rec.assigned_to else None, "assignedToName": names.get(rec.assigned_to, ""),
            "reviewState": rec.review_state, "demand": d.get("score", 0), "votes": d.get("votes", 0), "requests30": d.get("requests30", 0),
            "followers": cafe.lead_ig_followers or 0, "instagram": cafe.lead_instagram, "isPractice": rec.is_practice,
            "interest": rec.interest, "updatedAt": svc.aware(rec.updated_at).isoformat() if rec.updated_at else "",
        })
    far = datetime(9999, 1, 1, tzinfo=timezone.utc).isoformat()
    keyf = {
        "priority": lambda i: (i["priority"], -i["demand"], -i["followers"], i["name"]),
        "area": lambda i: ((i["area"] or "zzz").lower(), i["name"]),
        "last_contacted": lambda i: (i["lastContactedAt"] or "", i["name"]),
        # never-contacted first, then the longest since contact
        "oldest_contact": lambda i: (i["lastContactedAt"] is not None, i["lastContactedAt"] or "", i["name"].lower()),
        "name": lambda i: (i["name"].lower(),),
        "follow_up": lambda i: (i["nextFollowUp"] or far, i["name"]),
        "info": lambda i: (i["basicPct"], i["name"]),
    }[sort if sort in SORTS else "priority"]
    if sort == "recent":
        items.sort(key=lambda i: i["updatedAt"], reverse=True)
    else:
        items.sort(key=keyf)
    total = len(items)
    page_items = items[(page - 1) * page_size: page * page_size]
    return {"items": page_items, "total": total, "page": page, "pageSize": page_size, "stageCounts": counts, "allCount": len(rows)}


# ------------------------------------------------------------------ next café + today
async def next_cafe(db: AsyncSession, user: User, after: Optional[UUID] = None) -> Optional[dict]:
    rows = (await db.execute(select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id)
                             .where(AcquisitionRecord.assigned_to == user.id, AcquisitionRecord.is_practice == False))).all()  # noqa: E712
    if not rows:
        return None
    now = svc.utcnow()
    start, end = svc.ist_day_bounds()
    tasks = list((await db.execute(select(AcquisitionTask).where(AcquisitionTask.assigned_to == user.id, AcquisitionTask.status == "open"))).scalars().all())
    overdue = {t.cafe_id for t in tasks if svc.aware(t.due_at) < start}
    today = {t.cafe_id for t in tasks if start <= svc.aware(t.due_at) < end and svc.aware(t.due_at) <= now + timedelta(hours=1)}
    demand = await svc.demand_for(db, [c.id for _, c in rows])
    names_stage = {}

    def rank(rec, cafe):
        d = demand.get(cafe.id, {})
        if cafe.id in overdue:
            return (0, 0, 0, 0), "A follow-up is overdue"
        if cafe.id in today:
            return (1, 0, 0, 0), "A follow-up is due now"
        if rec.stage == "changes_requested":
            return (2, 0, 0, 0), "The founder asked for changes"
        if rec.stage == "not_contacted":
            why = f"{d.get('requests30', 0) + d.get('votes', 0)} gamers asked for it" if d.get("score") else "Not contacted yet"
            return (3, rec.priority, -d.get("score", 0), -(cafe.lead_ig_followers or 0)), why
        if rec.stage in ("no_answer", "research_done"):
            last = svc.aware(cafe.lead_last_contacted_at)
            if last is None or now - last > timedelta(hours=4):
                return (4, rec.priority, -d.get("score", 0), 0), "Try again, they didn't pick up"
        return None, None

    cands = []
    for rec, cafe in rows:
        if after and cafe.id == after:
            continue
        k, why = rank(rec, cafe)
        if k is not None:
            cands.append((k, cafe.name, cafe, rec, why))
    if not cands:
        return None
    cands.sort(key=lambda x: (x[0], x[1]))
    _, _, cafe, rec, why = cands[0]
    nm, ar = svc.display(cafe, rec)
    return {"id": str(cafe.id), "name": nm, "area": ar, "city": cafe.city, "stage": rec.stage,
            "stageLabel": STAGE_LABELS.get(rec.stage, rec.stage), "why": why}


async def today(db: AsyncSession, user: User) -> dict:
    start, end = svc.ist_day_bounds()
    logs = (await db.execute(select(LeadCallLog.kind).where(LeadCallLog.admin_id == user.id, LeadCallLog.created_at >= start, LeadCallLog.created_at < end))).scalars().all()
    contact = [k for k in logs if k not in svc.NO_CONTACT_UPDATE]
    stats = {"calls": len([k for k in contact if k not in ("whatsapp_sent", "ig_dm_sent", "wa_requested")]),
             "spoke": len([k for k in contact if k in CONNECTED_KINDS and k != "call_back"]),
             "interested": len([k for k in contact if k == "interested"]),
             "infoCollected": len([k for k in contact if k == "info_collected"])}
    recs = (await db.execute(select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id)
                             .where(AcquisitionRecord.assigned_to == user.id, AcquisitionRecord.is_practice == False))).all()  # noqa: E712
    counts: dict[str, int] = {}
    for r, _ in recs:
        counts[r.stage] = counts.get(r.stage, 0) + 1
    week = svc.utcnow() - timedelta(days=7)
    cont = [(r, c) for r, c in recs if r.stage in ("info_pending", "awaiting_photos", "changes_requested") and svc.aware(r.updated_at) >= week]
    cont.sort(key=lambda x: x[0].updated_at, reverse=True)
    recent = sorted(recs, key=lambda x: svc.aware(x[0].updated_at), reverse=True)[:5]
    tl = await list_tasks(db, user, False)
    practice = (await db.execute(select(AcquisitionRecord.cafe_id).where(AcquisitionRecord.assigned_to == user.id, AcquisitionRecord.is_practice == True))).scalars().first()  # noqa: E712

    def mini(r, c):
        nm, ar = svc.display(c, r)
        return {"id": str(c.id), "name": nm, "area": ar, "stage": r.stage, "stageLabel": STAGE_LABELS.get(r.stage, r.stage)}
    fixes = [(r, c) for r, c in recs if r.review_state == "changes_requested"]
    fixes.sort(key=lambda x: svc.aware(x[0].reviewed_at or x[0].updated_at), reverse=True)

    from app.models.push_subscription import PushSubscription
    from app.services.acquisition_review import plain_ask
    claimants = [r.claimant_user_id for r, _ in fixes if r.claimant_user_id]
    alerts = set((await db.execute(select(PushSubscription.user_id).where(PushSubscription.user_id.in_(claimants)))).scalars().all()) if claimants else set()

    def fix(r, c):
        open_notes = [plain_ask(n.get("message", "")) for n in (r.review_notes or []) if not n.get("resolved")]
        return {**mini(r, c), "notes": open_notes[:10], "alertsOn": r.claimant_user_id in alerts, "noteCount": len(open_notes), "ownerFixed": svc.owner_turn_done(r) == "fixed",
                "phone": next((p for p in (((r.draft or {}).get("ownerContact") or {}).get("whatsapp"), c.lead_owner_phone, c.phone_number) if p and p != "0000000000"), None)}
    # The founder's recent decisions (published / not published), so the intern hears back without opening each café.
    def decided_at(r):
        ts = [svc.aware(t) for t in (r.published_at if r.review_state == "published" else None, r.reviewed_at) if t]
        return max(ts) if ts else None
    decided = [(r, c, decided_at(r)) for r, c in recs if r.review_state in ("published", "rejected")]
    decided = sorted([x for x in decided if x[2] and x[2] >= week], key=lambda x: x[2], reverse=True)
    decisions = [{**mini(r, c), "result": r.review_state, "reason": r.rejection_reason if r.review_state == "rejected" else None,
                  "at": at.isoformat()} for r, c, at in decided[:10]]
    return {"stats": stats, "assigned": len(recs), "decisions": decisions, "changesRequested": [fix(r, c) for r, c in fixes[:10]], "notContacted": counts.get("not_contacted", 0), "readyForReview": counts.get("ready_for_review", 0),
            "dueCount": tl["dueCount"], "overdueCount": tl["overdueCount"], "next": await next_cafe(db, user),
            "continue": [mini(r, c) for r, c in cont[:5]], "recent": [mini(r, c) for r, c in recent],
            "practiceCafeId": str(practice) if practice else None, "stageCounts": counts}


async def known_areas(db: AsyncSession, city: str) -> list[dict]:
    """Distinct clean areas for a city with how many cafés use each, most used first."""
    from collections import Counter
    from app.services.seo_service import cafe_area
    rows = (await db.execute(select(Cafe.address_line2).where(func.lower(Cafe.city) == (city or "").strip().lower()))).scalars().all()
    names: dict[str, str] = {}
    count: Counter = Counter()
    for raw in rows:
        a = cafe_area(raw)
        if a:
            k = a.lower()
            names.setdefault(k, a)
            count[k] += 1
    return [{"name": names[k], "count": n} for k, n in sorted(count.items(), key=lambda kv: (-kv[1], kv[0]))]
