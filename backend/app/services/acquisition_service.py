"""Intern acquisition workspace: loading a café with its draft, saving, call logging, follow-ups, "next café".

Reads the café's real data (Cafe + HardwareTier + LeadCallLog + demand) and overlays the intern's staged draft.
Nothing here changes what players see; publishing is services/listing_publisher.py.
"""
import copy
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Iterable, Optional
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BaseAppException, ForbiddenException, NotFoundException, ValidationException
from app.core.time import IST
from app.models.acquisition import AcquisitionRecord, AcquisitionTask
from app.models.cafe import Cafe
from app.models.cafe_waitlist import CafeWaitlistEntry
from app.models.hardware_tier import HardwareTier
from app.models.lead_request import LeadCallLog, LeadSlotRequest
from app.models.user import User
from app.models.user_role import UserRoleMapping
from app.schemas.acquisition import (CONNECTED_KINDS, Draft, SPOKE_KINDS)
from app.services import acquisition_readiness as readiness_svc
from app.services.acquisition_stage import STAGE_LABELS, compute_stage, mirror_lead_status

PLACEHOLDER_PHONE = "0000000000"
NO_CONTACT_UPDATE = ("note", "stage_change", "submitted", "review")
DRAFT_SECTIONS = ("profile", "setups", "activities", "pricingExtras", "photos", "ownerConfirmed", "timePrices", "ownerContact")
CATEGORY_TO_WS = {"exterior": "exterior", "entrance": "exterior", "ambience": "interior", "seating": "interior", "play_area": "other_activity", "equipment": "pc"}


class DraftConflict(BaseAppException):
    def __init__(self, draft: dict, version: int):
        super().__init__(message="This café was changed somewhere else. Reload to see the latest.", error_code="DRAFT_CONFLICT",
                         status_code=409, details=[{"draft": draft, "draftVersion": version}])


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def ist_day_bounds(day: Optional[date] = None) -> tuple[datetime, datetime]:
    d = day or datetime.now(IST).date()
    start = datetime.combine(d, time(0, 0), tzinfo=IST)
    return start.astimezone(timezone.utc), (start + timedelta(days=1)).astimezone(timezone.utc)


def parse_due(raw: str) -> datetime:
    """ISO datetime or a bare date (becomes 10:00 IST). Returns an aware UTC datetime."""
    raw = (raw or "").strip()
    try:
        if len(raw) == 10:
            d = date.fromisoformat(raw)
            return datetime.combine(d, time(10, 0), tzinfo=IST).astimezone(timezone.utc)
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        raise ValidationException(message="That date doesn't look right.", error_code="DATE_INVALID")
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=IST)
    return dt.astimezone(timezone.utc)


def aware(d: Optional[datetime]) -> Optional[datetime]:
    if d is None:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


# ------------------------------------------------------------------ access
async def get_roles(db: AsyncSession, user_id) -> set[str]:
    rows = (await db.execute(select(UserRoleMapping.role).where(UserRoleMapping.user_id == user_id))).scalars().all()
    return {r.value if hasattr(r, "value") else str(r) for r in rows}


async def ensure_record(db: AsyncSession, cafe: Cafe, assigned_to: Optional[UUID] = None) -> AcquisitionRecord:
    rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe.id))).scalars().first()
    if rec is None:
        rec = AcquisitionRecord(cafe_id=cafe.id, assigned_to=assigned_to, research={}, draft={}, review_notes=[],
                                owner_feedback=[], media_log=[])
        db.add(rec)
        await db.flush()
    return rec


_STAGE_FROM_LEAD = {"new": "not_contacted", "contacted": "contacted", "interested": "info_pending", "declined": "not_interested"}


async def ensure_lead_records(db: AsyncSession) -> int:
    """Bring every lead-listing café that has no acquisition record yet into the programme (unassigned). Idempotent."""
    have = select(AcquisitionRecord.cafe_id)
    rows = (await db.execute(select(Cafe).where(Cafe.is_lead_listing == True, Cafe.id.not_in(have)))).scalars().all()  # noqa: E712
    for c in rows:
        db.add(AcquisitionRecord(cafe_id=c.id, assigned_to=None, research={}, draft={}, review_notes=[], owner_feedback=[], media_log=[],
                                 stage=_STAGE_FROM_LEAD.get(c.lead_status or "new", "not_contacted")))
    if rows:
        await db.commit()
    return len(rows)


async def load_for_user(db: AsyncSession, cafe_id: UUID, user: User, is_admin: bool) -> tuple[Cafe, AcquisitionRecord]:
    """404 (not 403) for a café the intern isn't assigned: the endpoint must not reveal which cafés exist."""
    cafe = await db.get(Cafe, cafe_id)
    if cafe is None:
        raise NotFoundException(message="We couldn't find that café.", error_code="CAFE_NOT_FOUND")
    rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe_id))).scalars().first()
    if is_admin:
        if rec is None:
            rec = await ensure_record(db, cafe)
        return cafe, rec
    if rec is None or rec.assigned_to != user.id:
        raise NotFoundException(message="We couldn't find that café.", error_code="CAFE_NOT_FOUND")
    return cafe, rec


# ------------------------------------------------------------------ live data -> draft shapes
def _hhmm(t) -> Optional[str]:
    return t.strftime("%H:%M") if t else None


def live_profile(cafe: Cafe) -> dict:
    phone = cafe.phone_number if cafe.phone_number and cafe.phone_number != PLACEHOLDER_PHONE else None
    return {
        "name": cafe.name, "addressLine1": cafe.address_line1 or None, "area": cafe.address_line2, "city": cafe.city,
        "state": cafe.state, "pincode": cafe.pincode, "googleMapsUrl": cafe.google_maps_url, "phone": phone,
        "instagram": cafe.lead_instagram, "website": cafe.lead_website, "openingTime": _hhmm(cafe.opening_time),
        "closingTime": _hhmm(cafe.closing_time), "description": cafe.description, "amenities": list(cafe.amenities or []),
        "open24h": bool(cafe.opening_time is not None and cafe.opening_time == cafe.closing_time),      # all day is saved as 12 AM to 12 AM
    }


def _kind_of(t: HardwareTier) -> str:
    s = t.specs or {}
    plat = t.platform.value if t.platform else "other"
    model = (t.model or s.get("console") or "").upper().replace(" ", "")
    if plat == "pc":
        return "pc"
    if plat == "playstation":
        if "PS4PRO" in model:
            return "ps4_pro"
        if "PS4" in model:
            return "ps4"
        return "ps5_pro" if "PS5PRO" in model else ("ps5_slim" if "PS5SLIM" in model else "ps5")
    if plat == "xbox":
        return "xbox_series_s" if "SERIESS" in model else ("xbox_one" if "ONE" in model else "xbox_series_x")
    if plat == "nintendo":
        return "nintendo"
    return "other_console"


def tier_to_setup(t: HardwareTier) -> dict:
    s = dict(t.specs or {})
    packages = [{"minutes": int(m), "amount": float(a)} for m, a in sorted((t.length_prices or {}).items(), key=lambda x: int(x[0]))]
    return {
        "key": f"live-{t.id}", "tierId": str(t.id), "kind": _kind_of(t), "name": t.name, "quantity": t.total_seats,
        "specs": {k: str(v) for k, v in s.items() if k not in ("console", "other") and v},
        "refreshRateHz": t.refresh_rate_hz, "controllers": None, "playersPerSetup": t.coop_max_players if t.coop_enabled else 1,
        "screen": None, "games": [],
        "price": {"amount": float(t.price_per_hour), "unit": "per_setup_hour", "sessionMinutes": None, "confirmed": False},
        "packages": packages, "gamePrices": dict(t.game_prices or {}), "premiumZone": False, "isRoom": bool(t.is_room), "fieldStatus": {}, "notes": None,
    }


def tier_to_activity(t: HardwareTier) -> dict:
    packages = [{"minutes": int(m), "amount": float(a)} for m, a in sorted((t.length_prices or {}).items(), key=lambda x: int(x[0]))]
    return {
        "key": f"live-{t.id}", "tierId": str(t.id), "taxonomyKey": t.taxonomy_key or "custom",
        "customName": t.activity_kind or t.name, "quantity": t.total_seats, "attributes": dict(t.attributes or {}),
        "price": {"amount": float(t.price_per_hour), "unit": "per_hour", "sessionMinutes": None, "confirmed": False},
        "packages": packages, "fieldStatus": {}, "notes": None,
    }


def photo_url(p: Any) -> Optional[str]:
    return p.get("url") if isinstance(p, dict) else p


def live_photos(cafe: Cafe) -> list[dict]:
    out = []
    for i, p in enumerate(cafe.photos if isinstance(cafe.photos, list) else []):
        u = photo_url(p)
        if not u:
            continue
        cat = (p.get("category") if isinstance(p, dict) else None) or "other"
        out.append({"url": u, "category": CATEGORY_TO_WS.get(cat, "other"), "source": "other_authorised", "cover": i == 0, "order": i, "setupKey": None, "live": True})
    return out


async def live_tiers(db: AsyncSession, cafe_id) -> list[HardwareTier]:
    return list((await db.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe_id, HardwareTier.is_active == True)  # noqa: E712
                                  .order_by(HardwareTier.created_at))).scalars().all())


def effective_listing(cafe: Cafe, tiers: list[HardwareTier], draft: dict) -> dict:
    prof = live_profile(cafe)
    for k, v in ((draft.get("profile") or {}).items()):
        if v is not None:
            prof[k] = v
    setups = draft["setups"] if draft.get("setups") is not None else [tier_to_setup(t) for t in tiers if t.tier_type == "gaming"]
    acts = draft["activities"] if draft.get("activities") is not None else [tier_to_activity(t) for t in tiers if t.tier_type == "activity"]
    photos = draft["photos"] if draft.get("photos") is not None else live_photos(cafe)
    return {"profile": prof, "setups": setups, "activities": acts, "photos": photos,
            "pricingExtras": draft.get("pricingExtras") or {}, "ownerConfirmed": draft.get("ownerConfirmed") or {}}


# ------------------------------------------------------------------ logs, tasks, stage
async def recent_logs(db: AsyncSession, cafe_id, limit: int = 200) -> list[LeadCallLog]:
    return list((await db.execute(select(LeadCallLog).where(LeadCallLog.cafe_id == cafe_id)
                                  .order_by(LeadCallLog.created_at.desc()).limit(limit))).scalars().all())


async def open_tasks(db: AsyncSession, cafe_id) -> list[AcquisitionTask]:
    return list((await db.execute(select(AcquisitionTask).where(AcquisitionTask.cafe_id == cafe_id, AcquisitionTask.status == "open")
                                  .order_by(AcquisitionTask.due_at))).scalars().all())


def add_task(db: AsyncSession, cafe_id, assigned_to, kind: str, due_at: datetime, note: Optional[str], by) -> AcquisitionTask:
    t = AcquisitionTask(cafe_id=cafe_id, assigned_to=assigned_to, kind=kind, due_at=due_at, note=(note or None), created_by=by)
    db.add(t)
    return t


async def sync_next_follow_up(db: AsyncSession, cafe: Cafe) -> None:
    """Cafe.lead_next_follow_up = date of the earliest open task, so the old Outreach desk still shows it."""
    first = (await db.execute(select(func.min(AcquisitionTask.due_at)).where(
        AcquisitionTask.cafe_id == cafe.id, AcquisitionTask.status == "open"))).scalar()
    cafe.lead_next_follow_up = aware(first).astimezone(IST).date() if first else None


async def recompute(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, tiers: Optional[list] = None) -> dict:
    """Recalculate readiness and the pipeline stage, and mirror the stage into Cafe.lead_status."""
    tiers = tiers if tiers is not None else await live_tiers(db, cafe.id)
    logs = await recent_logs(db, cafe.id)
    kinds = [l.kind for l in logs]
    ready = readiness_svc.evaluate(effective_listing(cafe, tiers, rec.draft or {}), set(kinds), {"research": rec.research, "interest": rec.interest})
    open_cb = any(t.kind == "callback" for t in await open_tasks(db, cafe.id))
    stage = compute_stage(review_state=rec.review_state, interest=rec.interest, research=rec.research, log_kinds_newest_first=kinds,
                          open_callback=open_cb, basic_ready=ready["basicReady"], has_usable_photos=ready["hasUsablePhotos"])
    rec.stage = stage
    cafe.lead_status = mirror_lead_status(stage, cafe.lead_status)
    await sync_next_follow_up(db, cafe)
    return ready


async def demand_for(db: AsyncSession, cafe_ids: list) -> dict:
    if not cafe_ids:
        return {}
    since = utcnow() - timedelta(days=30)
    votes = dict((await db.execute(select(CafeWaitlistEntry.cafe_id, func.count(CafeWaitlistEntry.id))
                                   .where(CafeWaitlistEntry.cafe_id.in_(cafe_ids)).group_by(CafeWaitlistEntry.cafe_id))).all())
    reqs = (await db.execute(select(LeadSlotRequest.cafe_id, LeadSlotRequest.user_id, LeadSlotRequest.attended, LeadSlotRequest.created_at)
                             .where(LeadSlotRequest.cafe_id.in_(cafe_ids)))).all()
    out = {cid: {"votes": int(votes.get(cid, 0)), "requests30": 0, "players30": 0, "attended30": 0, "_p": set()} for cid in cafe_ids}
    for cid, uid, att, created in reqs:
        if aware(created) and aware(created) >= since:
            d = out[cid]
            d["requests30"] += 1
            d["_p"].add(uid)
            d["attended30"] += 1 if att else 0
    for d in out.values():
        d["players30"] = len(d.pop("_p"))
        d["score"] = d["votes"] + d["requests30"]
    return out


# ------------------------------------------------------------------ the workspace payload
async def user_names(db: AsyncSession, ids: Iterable) -> dict:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    rows = (await db.execute(select(User.id, User.full_name).where(User.id.in_(ids)))).all()
    return {i: n for i, n in rows}


def log_out(l: LeadCallLog, names: dict) -> dict:
    meta = {k: v for k, v in (l.meta or {}).items() if k != "_undo"} if isinstance(l.meta, dict) else None
    return {"id": str(l.id), "kind": l.kind, "note": l.note, "meta": meta or None, "by": names.get(l.admin_id, ""),
            "byId": str(l.admin_id) if l.admin_id else None, "createdAt": aware(l.created_at).isoformat()}


def task_out(t: AcquisitionTask, cafe_names: Optional[dict] = None) -> dict:
    return {"id": str(t.id), "cafeId": str(t.cafe_id), "cafeName": (cafe_names or {}).get(t.cafe_id), "kind": t.kind,
            "dueAt": aware(t.due_at).isoformat(), "status": t.status, "note": t.note, "escalated": t.escalated}


async def lock_record(db: AsyncSession, rec: AcquisitionRecord) -> None:
    """Hold the record and read it fresh. Interns, the founder and the owner's autosave all write the same JSON columns,
    so anyone who changes them does it from the newest copy or somebody's work is lost."""
    await db.flush()
    await db.refresh(rec, with_for_update=True)


def can_edit(cafe: Cafe, rec: AcquisitionRecord, is_admin: bool) -> tuple[bool, Optional[str]]:
    if not cafe.is_lead_listing and not rec.is_practice:
        return False, "This café manages its own page."
    if rec.handed_over_at:
        return False, "The owner has the dashboard now, so they keep these details up to date. You can still log calls and add notes."
    if rec.review_state == "submitted" and not is_admin:
        return False, "Waiting for founder review. You can still log calls and add notes."
    return True, None


def owner_turn_done(rec: AcquisitionRecord) -> Optional[str]:
    """The owner has done their part and the founder can look now, with or without the intern: "sent", "fixed", or None."""
    st = (rec.research or {}).get("ownerForm") or {}
    if rec.is_practice or not st.get("submittedAt"):
        return None
    if rec.review_state == "none":
        return "sent"
    asked = max((n.get("at") or "" for n in (rec.review_notes or []) if not n.get("resolved")), default="")
    return "fixed" if rec.review_state == "changes_requested" and (st.get("fixedAt") or "") > asked else None


async def waiting_for_founder(db: AsyncSession) -> list[tuple[AcquisitionRecord, Cafe, str]]:
    """Every café the founder can act on now, newest first, with when it was sent: from the intern, or straight from the owner."""
    rows = (await db.execute(select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id)
                             .where(AcquisitionRecord.review_state.in_(("submitted", "none", "changes_requested"))))).all()

    def since(r) -> str:
        if r.review_state == "submitted":
            return aware(r.submitted_at).isoformat() if r.submitted_at else ""
        st = (r.research or {}).get("ownerForm") or {}
        return st.get("fixedAt") if r.review_state == "changes_requested" else st.get("submittedAt") or ""
    out = [(r, c, since(r)) for r, c in rows if r.review_state == "submitted" or owner_turn_done(r)]
    return sorted(out, key=lambda x: x[2], reverse=True)


async def opening_soon(db: AsyncSession, cafe_ids: list) -> set:
    """Of these cafés, the ones we approved whose owner is on board: bookings open as soon as the founder taps Go live."""
    if not cafe_ids:
        return set()
    rows = (await db.execute(select(AcquisitionRecord).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id).where(
        AcquisitionRecord.cafe_id.in_(cafe_ids), AcquisitionRecord.review_state == "published", Cafe.is_lead_listing.is_(True)))).scalars().all()
    return {r.cafe_id for r in rows if r.interest != "not_interested"
            and (r.handed_over_at or ((r.research or {}).get("ownerForm") or {}).get("submittedAt"))}


async def owner_block(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, is_admin: bool) -> dict:
    from app.services.owner_form import link_opens
    """Who applied and how to reach them. The claimant's login email is for the founder only."""
    claimant = await db.get(User, rec.claimant_user_id) if rec.claimant_user_id else None
    st = (rec.research or {}).get("ownerForm") or {}
    other = None
    if claimant is not None and is_admin:
        other = (await db.execute(select(Cafe.name).where(Cafe.owner_id == claimant.id, Cafe.id != cafe.id).limit(1))).scalar()
    return {"source": rec.source, "claimed": claimant is not None, "claimantEmail": claimant.email if (claimant and is_admin) else None,
            "claimantName": claimant.full_name if claimant else None, "claimedAt": aware(rec.claimed_at).isoformat() if rec.claimed_at else None,
            "handedOverAt": aware(rec.handed_over_at).isoformat() if rec.handed_over_at else None, "contact": (rec.draft or {}).get("ownerContact") or {},
            "claimantOwns": other, "otherSubmitters": st.get("otherSubmitters") or [] if is_admin else [],
            "installedAt": st.get("installedAt"), "alertsOnAt": st.get("alertsOnAt"), "fixedAt": st.get("fixedAt"),
            "installSaidAt": st.get("installSaidAt"), "opens": link_opens(rec), "mapsWebsiteAt": st.get("mapsWebsiteAt"), "submittedAt": st.get("submittedAt"), "skipped": st.get("skipped") or []}


async def workspace(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User, is_admin: bool) -> dict:
    tiers = await live_tiers(db, cafe.id)
    draft = rec.draft or {}
    eff = effective_listing(cafe, tiers, draft)
    logs = await recent_logs(db, cafe.id, 60)
    ready = readiness_svc.evaluate(eff, {l.kind for l in logs}, {"research": rec.research, "interest": rec.interest})
    names = await user_names(db, [l.admin_id for l in logs] + [rec.assigned_to])
    demand = (await demand_for(db, [cafe.id])).get(cafe.id, {})
    tasks = await open_tasks(db, cafe.id)
    ok, why = can_edit(cafe, rec, is_admin)
    live = {"profile": live_profile(cafe), "setups": [tier_to_setup(t) for t in tiers if t.tier_type == "gaming"],
            "activities": [tier_to_activity(t) for t in tiers if t.tier_type == "activity"], "photos": live_photos(cafe)}
    return {
        "cafe": {"id": str(cafe.id), "name": cafe.name, "slug": cafe.slug, "city": cafe.city, "area": cafe.address_line2,
                 "isLeadListing": cafe.is_lead_listing, "isActive": cafe.is_active, "leadStatus": cafe.lead_status},
        "live": live, "draft": draft, "effective": eff,
        "internal": {"ownerName": cafe.lead_owner_name, "ownerPhone": cafe.lead_owner_phone, "instagram": cafe.lead_instagram,
                     "followers": cafe.lead_ig_followers, "website": cafe.lead_website, "notes": cafe.lead_notes,
                     "lastContactedAt": aware(cafe.lead_last_contacted_at).isoformat() if cafe.lead_last_contacted_at else None,
                     "nextFollowUp": cafe.lead_next_follow_up.isoformat() if cafe.lead_next_follow_up else None},
        "record": {"id": str(rec.id), "stage": rec.stage, "stageLabel": STAGE_LABELS.get(rec.stage, rec.stage), "interest": rec.interest,
                   "research": rec.research or {}, "reviewState": rec.review_state, "reviewNotes": rec.review_notes or [],
                   "ownerFeedback": rec.owner_feedback or [], "draftVersion": rec.draft_version, "priority": rec.priority,
                   "assignedTo": str(rec.assigned_to) if rec.assigned_to else None, "assignedToName": names.get(rec.assigned_to, ""),
                   "submittedAt": rec.submitted_at.isoformat() if rec.submitted_at else None,
                   "publishedAt": rec.published_at.isoformat() if rec.published_at else None,
                   "rejectionReason": rec.rejection_reason, "isPractice": rec.is_practice,
                   "updatedAt": aware(rec.updated_at).isoformat() if rec.updated_at else None},
        "owner": await owner_block(db, cafe, rec, is_admin),
        "readiness": ready, "demand": {k: v for k, v in demand.items() if k != "score"},
        "history": [log_out(l, names) for l in logs[:8]], "tasks": [task_out(t) for t in tasks],
        "permissions": {"canEdit": ok, "readOnlyReason": why, "canSubmit": ok and ready["basicReady"] and rec.review_state in ("none", "changes_requested", "published", "rejected"),
                        "isAdmin": is_admin},
    }


# ------------------------------------------------------------------ saving the draft
def _tidy_packages(items: Any) -> Any:
    """A longer-session price still being typed (no amount yet), or a length the platform can't sell, is left out
    instead of failing the whole save. Same length twice: the last one wins."""
    if not isinstance(items, list):
        return items
    out = []
    for it in items:
        if isinstance(it, dict) and isinstance(it.get("packages"), list):
            by_len: dict = {}
            for pk in it["packages"]:
                try:
                    m, a = int(pk.get("minutes") or 0), float(pk.get("amount") or 0)
                except (TypeError, ValueError, AttributeError):
                    continue
                if 90 <= m <= 720 and m % 30 == 0 and a > 0:
                    by_len[m] = {"minutes": m, "amount": a}
            it = {**it, "packages": [by_len[k] for k in sorted(by_len)]}
        out.append(it)
    return out


_FIELD_WORDS = {
    "instagram": "Instagram", "website": "Website", "mapsUrl": "Google Maps link", "phone": "Phone", "whatsapp": "WhatsApp",
    "pincode": "Pincode", "openingTime": "Opening time", "closingTime": "Closing time", "name": "Name", "area": "Area",
    "city": "City", "addressLine1": "Street address", "description": "Description", "quantity": "How many",
    "amount": "Price", "minutes": "Session length", "refreshRateHz": "Refresh rate", "games": "Games", "url": "Photo",
}


def _plain_error(err: dict) -> str:
    """Turn a pydantic error into a sentence an intern can act on: 'Instagram: that handle doesn't look right'."""
    loc = [x for x in err.get("loc", ()) if isinstance(x, str)]
    field = next((_FIELD_WORDS[x] for x in reversed(loc) if x in _FIELD_WORDS), None)
    msg = str(err.get("msg") or "something looks wrong")
    for pre in ("Value error, ", "Assertion failed, "):
        msg = msg.removeprefix(pre)
    sec = {"setups": "Setups", "activities": "Activities", "photos": "Photos", "extras": "Extra pricing"}.get(loc[0] if loc else "", "")
    where = " · ".join(x for x in (sec, field) if x)
    return f"{where}: {msg}" if where else msg


def display(cafe: Cafe, rec: Optional[AcquisitionRecord]) -> tuple[str, Optional[str]]:
    """Name and area as the intern last typed them (the draft), falling back to what is live."""
    prof = ((rec.draft if rec else None) or {}).get("profile") or {}
    return (prof.get("name") or cafe.name), (prof.get("area") or cafe.address_line2)


def merge_draft(current: dict, patch: dict) -> dict:
    """Section-level merge: `profile` merges key by key; every other section is replaced whole."""
    out = copy.deepcopy(current or {})
    for sec in ("setups", "activities"):
        if sec in out:
            out[sec] = _tidy_packages(out[sec])
    for k, v in (patch or {}).items():
        if k not in DRAFT_SECTIONS:
            raise ValidationException(message=f"Unknown section: {k}", error_code="DRAFT_SECTION_UNKNOWN")
        if k == "profile" and isinstance(v, dict):
            base = dict(out.get("profile") or {})
            base.update(v)
            out["profile"] = base
        else:
            out[k] = _tidy_packages(v) if k in ("setups", "activities") else v
    try:
        parsed = Draft.model_validate(out)
    except Exception as e:  # pydantic ValidationError -> plain words
        msgs = getattr(e, "errors", lambda: [])()
        first = msgs[0] if msgs else {}
        raise ValidationException(message=_plain_error(first), error_code="DRAFT_INVALID")
    clean = parsed.model_dump(by_alias=True, exclude_none=False)
    # keep only sections that were set (None = untouched), and drop None keys inside profile
    result: dict = {}
    for k in DRAFT_SECTIONS:
        if clean.get(k) is None:
            continue
        v = clean[k]
        if k == "profile":
            v = {a: b for a, b in v.items() if b is not None}
        result[k] = v
    return result


def _check_photo_urls(cafe: Cafe, draft: dict) -> None:
    """Only our own bucket's uploads for this café, never outside links."""
    from app.services.storage_service import key_from_url
    known = {photo_url(x) for x in (cafe.photos if isinstance(cafe.photos, list) else [])}
    for p in draft.get("photos") or []:
        if p["url"] in known:
            continue
        key = key_from_url(p["url"])
        if not key or not key.startswith(f"cafes/{cafe.id}/"):
            raise ValidationException(message="Upload photos through KHEL-O (use the Add photos button).", error_code="PHOTO_URL_INVALID")


def _log_media(rec: AcquisitionRecord, cafe: Cafe, draft: dict, user: User) -> None:
    log = list(rec.media_log or [])
    seen = {m.get("url") for m in log}
    for p in draft.get("photos") or []:
        if p["url"] not in seen and not p.get("live"):
            log.append({"url": p["url"], "category": p.get("category"), "source": p.get("source"), "addedBy": str(user.id),
                        "addedAt": utcnow().isoformat(), "publishedAt": None})
            seen.add(p["url"])
    for m in log:
        for p in draft.get("photos") or []:
            if p["url"] == m.get("url"):
                m["source"], m["category"] = p.get("source"), p.get("category")
    rec.media_log = log


async def save_draft(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User, is_admin: bool, version: int, patch: dict) -> dict:
    await lock_record(db, rec)
    ok, why = can_edit(cafe, rec, is_admin)
    if not ok:
        raise ForbiddenException(message=why or "This café can't be edited.", error_code="READ_ONLY")
    if version != rec.draft_version:
        raise DraftConflict(rec.draft or {}, rec.draft_version)
    old_phone = ((rec.draft or {}).get("profile") or {}).get("phone") or cafe.phone_number
    new_draft = merge_draft(rec.draft or {}, patch)
    _check_photo_urls(cafe, new_draft)
    # A new number after "Wrong number": it isn't known to be wrong any more.
    new_phone = (new_draft.get("profile") or {}).get("phone")
    if new_phone and new_phone != old_phone and (rec.research or {}).get("phoneVerified") is False:
        rec.research = {**(rec.research or {}), "phoneVerified": None}
    before = len(rec.media_log or [])
    _log_media(rec, cafe, new_draft, user)
    added = len(rec.media_log or []) - before
    rec.draft = new_draft
    rec.draft_version += 1
    rec.updated_by = user.id
    if rec.review_state in ("published", "rejected", "approved"):
        rec.review_state = "none"
    ready = await recompute(db, cafe, rec)
    await db.commit()
    if added > 0 and not is_admin and not rec.is_practice:
        from app.services.admin_alerts import alert_admins
        # One buzz per café per day, however many photos come in.
        await alert_admins(db, f"Photos added: {cafe.name}", f"{(user.full_name or 'Intern').split(' ')[0]} uploaded photos for {cafe.name}.",
                           "/admin/acquisition/activity", dedupe=f"acq-photos-{rec.id}-{utcnow().astimezone(IST).date()}")
    return {"draftVersion": rec.draft_version, "draft": rec.draft, "readiness": ready, "stage": rec.stage,
            "stageLabel": STAGE_LABELS.get(rec.stage, rec.stage), "reviewState": rec.review_state}
