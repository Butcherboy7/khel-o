"""Founder's side of the acquisition programme: overview, review queue, interns, assignment, import, export."""
import csv
import io
import re
import secrets
import string
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, NotFoundException, ValidationException
from app.core.security import get_password_hash
from app.core.time import IST
from app.models.acquisition import AcquisitionRecord, AcquisitionTask
from app.models.cafe import Cafe, VerificationStatus
from app.models.lead_request import LeadCallLog
from app.models.user import User, UserRole
from app.models.user_role import UserRoleMapping
from app.schemas.acquisition import CONNECTED_KINDS, CONTACT_KINDS, NewCafeIn
from app.services import acquisition_actions as act
from app.services import acquisition_service as svc
from app.services import listing_publisher
from app.services.acquisition_stage import STAGE_LABELS

PRACTICE_NAME = "Practice Café (only you see this)"
_RANGES = {"today": 0, "week": 7, "month": 30, "all": None}


def range_start(rng: str) -> Optional[datetime]:
    if rng not in _RANGES or _RANGES[rng] is None:
        return None
    start, _ = svc.ist_day_bounds()
    return start - timedelta(days=_RANGES[rng]) if _RANGES[rng] else start


async def overview(db: AsyncSession, rng: str = "week") -> dict:
    await svc.ensure_lead_records(db)
    recs = (await db.execute(select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id)
                             .where(AcquisitionRecord.is_practice == False))).all()  # noqa: E712
    ids = [c.id for _, c in recs]
    kinds_by: dict = {}
    if ids:
        for cid, k in (await db.execute(select(LeadCallLog.cafe_id, LeadCallLog.kind).where(LeadCallLog.cafe_id.in_(ids)))).all():
            kinds_by.setdefault(cid, set()).add(k)
    contact_k, conn_k = set(CONTACT_KINDS), set(CONNECTED_KINDS)
    f = {"total": len(recs), "researched": 0, "attempted": 0, "reached": 0, "interested": 0, "infoCollected": 0, "submitted": 0,
         "published": 0, "onboarded": 0}
    info_stages = {"info_collected", "awaiting_photos", "ready_for_review", "changes_requested", "published"}
    for r, c in recs:
        ks = kinds_by.get(c.id, set())
        if len([1 for kk in ("mapsChecked", "instagramChecked", "phoneVerified", "hoursFound", "photosSeen") if (r.research or {}).get(kk) is True]) >= 3 or ks & contact_k:
            f["researched"] += 1
        if ks & contact_k:
            f["attempted"] += 1
        if ks & conn_k:
            f["reached"] += 1
        if r.interest == "interested":
            f["interested"] += 1
        if r.stage in info_stages:
            f["infoCollected"] += 1
        if r.submitted_at or r.review_state in ("submitted", "published", "changes_requested", "rejected"):
            f["submitted"] += 1
        if r.review_state == "published":
            f["published"] += 1
        if c.lead_status == "joined" or not c.is_lead_listing:
            f["onboarded"] += 1
    stage_counts: dict[str, int] = {}
    for r, _ in recs:
        stage_counts[r.stage] = stage_counts.get(r.stage, 0) + 1
    demand = await svc.demand_for(db, ids)
    names = await svc.user_names(db, [r.assigned_to for r, _ in recs])
    now = svc.utcnow()
    waiting = sorted([(r, c) for r, c in recs if r.review_state == "submitted" or svc.owner_turn_done(r)], key=lambda x: svc.aware(x[0].submitted_at) or now)
    hot = sorted([(r, c) for r, c in recs if r.interest == "interested" and r.review_state != "published" and demand.get(c.id, {}).get("score", 0) >= 5],
                 key=lambda x: -demand[x[1].id]["score"])
    tasks = list((await db.execute(select(AcquisitionTask).where(AcquisitionTask.status == "open"))).scalars().all())
    esc = [t for t in tasks if t.escalated]
    cname = {c.id: c.name for _, c in recs}
    start, _end = svc.ist_day_bounds()
    overdue_by: dict = {}
    for t in tasks:
        if svc.aware(t.due_at) < start and t.assigned_to:
            overdue_by[t.assigned_to] = overdue_by.get(t.assigned_to, 0) + 1
    inames = await svc.user_names(db, list(overdue_by))
    since = range_start(rng)
    q = select(LeadCallLog.kind, func.count()).where(LeadCallLog.admin_id.isnot(None))
    if since:
        q = q.where(LeadCallLog.created_at >= since)
    kind_counts = dict((await db.execute(q.group_by(LeadCallLog.kind))).all())
    acts = {"callsAttempted": sum(v for k, v in kind_counts.items() if k in contact_k - {"whatsapp_sent", "ig_dm_sent", "wa_requested"}),
            "connected": sum(v for k, v in kind_counts.items() if k in conn_k), "interested": kind_counts.get("interested", 0),
            "infoCollected": kind_counts.get("info_collected", 0)}
    def card(r, c):
        return {"id": str(c.id), "name": c.name, "area": c.address_line2, "city": c.city, "stage": r.stage, "stageLabel": STAGE_LABELS.get(r.stage, r.stage),
                "assignedToName": names.get(r.assigned_to, ""), "demand": demand.get(c.id, {}).get("score", 0),
                "submittedAt": r.submitted_at.isoformat() if r.submitted_at else None}
    # Owners who said yes: the founder sees each one, how far the details form got, and can send it in one tap.
    def form_state(r):
        st = (r.research or {}).get("ownerForm") or {}
        return "filled" if st.get("submittedAt") else "opened" if st.get("openedAt") else "sent" if st.get("sentAt") else "not_sent"
    order = {"filled": 0, "opened": 1, "sent": 2, "not_sent": 3}
    interested = sorted([(r, c) for r, c in recs if (r.interest == "interested" or r.stage == "info_pending")
                         and r.review_state not in ("submitted", "published") and not r.is_practice],
                        key=lambda x: (order[form_state(x[0])], x[1].name.lower()))

    from app.services.owner_form import _good_phone

    def interested_card(r, c):
        st = (r.research or {}).get("ownerForm") or {}
        prof = (r.draft or {}).get("profile") or {}
        return {**card(r, c), "form": form_state(r), "formAt": st.get("submittedAt") or st.get("openedAt") or st.get("sentAt"),
                "source": r.source, "claimed": bool(r.claimant_user_id), "unassigned": r.assigned_to is None, "installed": bool(st.get("installedAt")),
                "alertsOn": bool(st.get("alertsOnAt")), "fixCount": len([n for n in (r.review_notes or []) if not n.get("resolved")]) if r.review_state == "changes_requested" else 0,
                "reviewState": r.review_state,
                "skipped": st.get("skipped") or [], "phone": next((g for g in map(_good_phone, (prof.get("whatsapp"), prof.get("phone"), c.lead_owner_phone, c.phone_number)) if g), None)}
    return {"funnel": f, "stageCounts": stage_counts, "activity": acts, "range": rng,
            "attention": {"waiting": [card(r, c) for r, c in waiting], "escalated": [{"id": str(t.id), "cafeId": str(t.cafe_id), "cafeName": cname.get(t.cafe_id, ""), "note": t.note} for t in esc],
                          "hot": [card(r, c) for r, c in hot[:10]],
                          "interested": [interested_card(r, c) for r, c in interested],
                          "overdueByIntern": [{"internId": str(i), "name": inames.get(i, ""), "overdue": n} for i, n in overdue_by.items()],
                          "wrongPhone": len([1 for r, _ in recs if (r.research or {}).get("phoneVerified") is False]),
                          "unassigned": len([1 for r, _ in recs if r.assigned_to is None])},
            "waitingCount": len(waiting)}


async def review_queue(db: AsyncSession) -> list[dict]:
    recs = (await db.execute(select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id)
                             .where(AcquisitionRecord.review_state.in_(("submitted", "none", "changes_requested"))))).all()
    # The founder sees a café as soon as its owner sends the form; the intern's "Send to founder" is no longer needed for that.
    recs = [(r, c) for r, c in recs if r.review_state == "submitted" or svc.owner_turn_done(r)]

    def since(r) -> str:
        st = (r.research or {}).get("ownerForm") or {}
        return svc.aware(r.submitted_at).isoformat() if r.review_state == "submitted" and r.submitted_at else st.get("submittedAt") or ""
    recs.sort(key=lambda x: since(x[0]), reverse=True)
    names = await svc.user_names(db, [r.assigned_to for r, _ in recs])
    out = []
    from app.services import acquisition_readiness as rd
    for r, c in recs:
        tiers = await svc.live_tiers(db, c.id)
        eff = svc.effective_listing(c, tiers, r.draft or {})
        rr = rd.evaluate(eff, {l.kind for l in await svc.recent_logs(db, c.id)}, {"research": r.research, "interest": r.interest})
        photos = [p for p in eff["photos"] if p.get("category") != rd.TEAM_ONLY_PHOTO]
        out.append({"id": str(c.id), "name": c.name, "area": c.address_line2, "city": c.city, "intern": names.get(r.assigned_to, ""),
                    "submittedAt": since(r) or None, "from": "intern" if r.review_state == "submitted" else svc.owner_turn_done(r), "basicPct": rr["levels"]["basic"]["pct"],
                    "verifiedPct": rr["levels"]["verified"]["pct"], "photoCount": len(photos),
                    "pendingPhotos": len([p for p in photos if p.get("source") == "permission_pending"]),
                    "changes": len(listing_publisher.build_diff(c, tiers, r.draft or {})), "owner": await svc.owner_block(db, c, r, True)})
    return out


async def diff_for(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord) -> dict:
    tiers = await svc.live_tiers(db, cafe.id)
    return {"diff": listing_publisher.build_diff(cafe, tiers, rec.draft or {}), "draftVersion": rec.draft_version}


# ------------------------------------------------------------------ assignment
def _uuid(v: str, what: str) -> UUID:
    try:
        return UUID(str(v))
    except ValueError:
        raise ValidationException(message=f"That {what} id doesn't look right.", error_code="ID_INVALID")


async def _intern(db: AsyncSession, intern_id: Optional[str]) -> Optional[User]:
    if not intern_id:
        return None
    intern = await db.get(User, _uuid(intern_id, "intern"))
    if intern is None or "intern" not in await svc.get_roles(db, intern.id):
        raise ValidationException(message="That person isn't an intern.", error_code="NOT_INTERN")
    if not intern.is_active:
        raise ValidationException(message=f"{intern.full_name}'s account is switched off. Switch it on first.", error_code="INTERN_INACTIVE")
    return intern


async def assign(db: AsyncSession, admin: User, cafe_ids: list[str], intern_id: Optional[str], priority: Optional[int]) -> dict:
    intern = await _intern(db, intern_id)
    n = 0
    for cid in cafe_ids:
        cafe = await db.get(Cafe, _uuid(cid, "café"))
        if cafe is None:
            continue
        rec = await svc.ensure_record(db, cafe)
        rec.assigned_to = intern.id if intern else None
        if priority:
            rec.priority = priority
        for t in (await db.execute(select(AcquisitionTask).where(AcquisitionTask.cafe_id == cafe.id, AcquisitionTask.status == "open"))).scalars().all():
            if t.kind != "awaiting_review":
                t.assigned_to = rec.assigned_to
        from app.services.acquisition_review import audit
        audit(db, admin, "acq.assigned" if intern else "acq.unassigned", cafe, intern.full_name if intern else None)
        n += 1
    await db.commit()
    return {"updated": n}


# ------------------------------------------------------------------ interns
async def list_interns(db: AsyncSession, rng: str = "week") -> list[dict]:
    ids = (await db.execute(select(UserRoleMapping.user_id).where(UserRoleMapping.role == UserRole.INTERN))).scalars().all()
    users = list((await db.execute(select(User).where(User.id.in_(ids)))).scalars().all()) if ids else []
    since = range_start(rng)
    out = []
    for u in users:
        q = select(LeadCallLog.kind).where(LeadCallLog.admin_id == u.id)
        if since:
            q = q.where(LeadCallLog.created_at >= since)
        kinds = list((await db.execute(q)).scalars().all())
        attempted = len([k for k in kinds if k in CONTACT_KINDS and k not in ("whatsapp_sent", "ig_dm_sent", "wa_requested")])
        connected = len([k for k in kinds if k in CONNECTED_KINDS and k != "call_back"])
        interested = kinds.count("interested")
        recs = list((await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.assigned_to == u.id, AcquisitionRecord.is_practice == False))).scalars().all())  # noqa: E712
        def in_range(d):
            return d is not None and (since is None or svc.aware(d) >= since)
        submitted = len([r for r in recs if in_range(r.submitted_at)])
        published = len([r for r in recs if in_range(r.published_at)])
        changes = len([r for r in recs if r.review_notes])
        tasks = list((await db.execute(select(AcquisitionTask).where(AcquisitionTask.assigned_to == u.id))).scalars().all())
        due = [t for t in tasks if svc.aware(t.due_at) <= svc.utcnow() and (since is None or svc.aware(t.due_at) >= since)]
        on_time = [t for t in due if t.status == "done" and t.completed_at and svc.aware(t.completed_at) <= svc.aware(t.due_at) + timedelta(hours=24)]
        out.append({"id": str(u.id), "name": u.full_name, "email": u.email, "isActive": u.is_active, "assigned": len(recs),
                    "callsAttempted": attempted, "connected": connected, "connectRate": round(100 * connected / attempted) if attempted else 0,
                    "interested": interested, "interestRate": round(100 * interested / connected) if connected else 0,
                    "infoCollected": kinds.count("info_collected"), "submitted": submitted, "published": published,
                    "changesRequested": changes, "followUpsDue": len(due), "followUpsOnTime": len(on_time),
                    "onboarded": len([1 for r in recs if r.stage == "published"])})
    out.sort(key=lambda x: x["name"])
    return out


async def create_practice_cafe(db: AsyncSession, intern: User) -> Cafe:
    owner = User(id=uuid.uuid4(), email=f"practice.{uuid.uuid4().hex[:8]}@khel-o.com", phone_number="0000000000", full_name="Practice Café",
                 role=UserRole.CAFE_OWNER, is_active=True, password_hash=get_password_hash("Khelo@" + secrets.token_urlsafe(12)))
    db.add(owner)
    db.add(UserRoleMapping(id=uuid.uuid4(), user_id=owner.id, role=UserRole.CAFE_OWNER, cafe_id=None))
    await db.flush()
    cafe = Cafe(id=uuid.uuid4(), owner_id=owner.id, name=PRACTICE_NAME, address_line1="Practice Street", address_line2="Practice Area", city="Hyderabad",
                state="Telangana", pincode="500001", phone_number="0000000000", email=owner.email, verification_status=VerificationStatus.VERIFIED,
                is_active=False, is_lead_listing=True, waitlist_goal=20, amenities=[], photos=[], supported_games={}, menu_photos=[], house_rules=[],
                social_links={}, lead_status="new", lead_sources=["practice"], lead_games={})
    db.add(cafe)
    await db.flush()
    rec = await svc.ensure_record(db, cafe, intern.id)
    rec.is_practice = True
    rec.research = {"practice": True}
    return cafe


async def create_intern(db: AsyncSession, admin: User, full_name: str, email: str, password: Optional[str]) -> dict:
    email = email.strip().lower()
    if "@" not in email or " " in email or "." not in email.split("@")[-1]:
        raise ValidationException(message="That email doesn't look right.", error_code="INVALID_EMAIL")
    existing = (await db.execute(select(User).where(func.lower(User.email) == email))).scalars().first()
    if existing is not None:
        # They already have a KHEL-O account (often a gamer account): add the intern role, keep their password.
        roles = await svc.get_roles(db, existing.id)
        if "intern" in roles:
            raise ConflictException(message="That person is already an intern.", error_code="ALREADY_INTERN")
        if "admin" in roles or "cafe_owner" in roles:
            raise ConflictException(message="That email belongs to an admin or café owner account. Use a different email.", error_code="EMAIL_TAKEN")
        if not existing.is_active:
            raise ConflictException(message="That account is switched off. Use a different email.", error_code="ACCOUNT_INACTIVE")
        db.add(UserRoleMapping(id=uuid.uuid4(), user_id=existing.id, role=UserRole.INTERN, cafe_id=None))
        await db.flush()
        practice = await create_practice_cafe(db, existing)
        from app.services.acquisition_review import audit
        audit(db, admin, "acq.intern_created", practice, email)
        await db.commit()
        return {"id": str(existing.id), "email": email, "temporaryPassword": None, "existingAccount": True}
    pw = password or ("Khelo@" + "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(10)))
    u = User(id=uuid.uuid4(), email=email, full_name=full_name.strip(), role=UserRole.INTERN, is_active=True, password_hash=get_password_hash(pw))
    db.add(u)
    db.add(UserRoleMapping(id=uuid.uuid4(), user_id=u.id, role=UserRole.GAMER, cafe_id=None))
    db.add(UserRoleMapping(id=uuid.uuid4(), user_id=u.id, role=UserRole.INTERN, cafe_id=None))
    await db.flush()
    practice = await create_practice_cafe(db, u)
    from app.services.acquisition_review import audit
    audit(db, admin, "acq.intern_created", practice, email)
    await db.commit()
    return {"id": str(u.id), "email": email, "temporaryPassword": pw}


async def set_intern_active(db: AsyncSession, user_id: UUID, active: bool) -> dict:
    u = await db.get(User, user_id)
    if u is None or "intern" not in await svc.get_roles(db, u.id):
        raise NotFoundException(message="We couldn't find that intern.", error_code="INTERN_NOT_FOUND")
    u.is_active = active
    await db.commit()
    return {"id": str(u.id), "isActive": u.is_active}


# ------------------------------------------------------------------ CSV import / export
_ALIASES = {"name": ("name", "cafe name", "café name", "cafe", "café"), "area": ("area", "locality", "neighbourhood", "neighborhood"),
            "city": ("city",), "phone": ("phone", "phone number", "mobile", "contact"), "maps": ("maps", "google maps", "google maps url", "maps url", "map link"),
            "instagram": ("instagram", "ig", "instagram handle", "instagram url"), "priority": ("priority",), "state": ("state",)}


def _col(row: dict, key: str) -> str:
    low = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items()}
    for a in _ALIASES[key]:
        if low.get(a):
            return low[a]
    return ""


async def import_csv(db: AsyncSession, user: User, text: str, apply: bool, intern_id: Optional[str]) -> dict:
    rows = list(csv.DictReader(io.StringIO(text)))
    if not rows:
        raise ValidationException(message="The file has no rows.", error_code="CSV_EMPTY")
    if len(rows) > 1000:
        raise ValidationException(message="Please import at most 1000 cafés at a time.", error_code="CSV_TOO_LONG")
    intern = await _intern(db, intern_id)
    out, counts = [], {"new": 0, "matched": 0, "skipped": 0}
    for i, r in enumerate(rows, start=2):
        name, city, area = _col(r, "name"), _col(r, "city"), _col(r, "area")
        if len(name) < 2 or len(city) < 2:
            counts["skipped"] += 1
            out.append({"row": i, "name": name, "status": "skipped", "why": "name or city missing"})
            continue
        try:
            phone = act._phone(_col(r, "phone")) if _col(r, "phone") else None
        except ValidationException:
            phone = None
        ig = re.sub(r"^.*instagram\.com/", "", _col(r, "instagram")).strip("/@ ") or None
        dups = await act.find_duplicates(db, name, city, phone, ig, None)
        prio = int(_col(r, "priority")) if _col(r, "priority").isdigit() and 1 <= int(_col(r, "priority")) <= 3 else None
        if dups:
            counts["matched"] += 1
            out.append({"row": i, "name": name, "status": "matched", "cafeId": str(dups[0].id), "matchedName": dups[0].name})
            if apply:
                rec = await svc.ensure_record(db, dups[0], intern.id if intern else None)
                if intern:
                    rec.assigned_to = intern.id
                if prio:
                    rec.priority = prio
        else:
            counts["new"] += 1
            out.append({"row": i, "name": name, "status": "new"})
            if apply:
                res = await act.add_new_cafe(db, user, NewCafeIn(name=name, area=area or city, city=city, state=_col(r, "state") or None, phone=phone,
                                                                  maps_url=_col(r, "maps") or None, instagram=ig, force=True), intern.id if intern else None)
                if prio:
                    rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == UUID(res["id"])))).scalars().first()
                    rec.priority = prio
    if apply:
        await db.commit()
    return {"applied": apply, "counts": counts, "rows": out[:300], "total": len(rows)}


async def export_csv(db: AsyncSession, admin: User) -> str:
    res = await act.list_cafes(db, admin, True, stage=None, q=None, sort="priority", page=1, page_size=5000)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Café", "Area", "City", "Phone", "Stage", "Interest", "Assigned to", "Basic %", "Verified %", "Full %", "Demand", "Last contact", "Next follow-up", "Review"])
    for i in res["items"]:
        w.writerow([i["name"], i["area"] or "", i["city"], i["phone"] or "", i["stageLabel"], i["interest"] or "", i["assignedToName"], i["basicPct"],
                    i["verifiedPct"], i["fullPct"], i["demand"], i["lastContactedAt"] or "", i["nextFollowUp"] or "", i["reviewState"]])
    return buf.getvalue()



# ------------------------------------------------------------------ areas and indexing
def _area_key(a: str) -> str:
    return (a or "").strip().lower()


async def new_areas(db: AsyncSession) -> list[dict]:
    """Areas used only by cafés an intern added by hand (not yet approved), with the closest known area."""
    from difflib import get_close_matches
    from app.services.seo_service import cafe_area
    rows = (await db.execute(select(Cafe.id, Cafe.name, Cafe.city, Cafe.address_line2, Cafe.lead_sources))).all()
    known: dict[tuple[str, str], str] = {}
    pending: dict[tuple[str, str], dict] = {}
    for cid, name, city, a2, src in rows:
        area = cafe_area(a2)
        if not area:
            continue
        key = ((city or "").strip().lower(), _area_key(area))
        srcs = src or []
        if "intern" in srcs and "area_ok" not in srcs:
            slot = pending.setdefault(key, {"name": area, "city": city, "cafes": []})
            slot["cafes"].append(name)
        else:
            known[key] = area
    out = []
    for key, v in pending.items():
        if key in known:
            continue
        pool = [a for (c, _), a in known.items() if c == key[0]]
        near = get_close_matches(v["name"], pool, n=1, cutoff=0.75)
        out.append({"name": v["name"], "city": v["city"], "cafes": v["cafes"][:6], "count": len(v["cafes"]), "suggestion": near[0] if near else None})
    return sorted(out, key=lambda x: (-x["count"], x["name"]))


async def resolve_area(db: AsyncSession, admin: User, city: str, name: str, merge_into: Optional[str]) -> dict:
    """Approve a new area as it is, or merge it into an existing one (renames the area on those cafés)."""
    from app.services.seo_service import cafe_area
    target = (merge_into or "").strip()
    if merge_into is not None and len(target) < 2:
        raise ValidationException(message="Pick the area to merge into.", error_code="AREA_INVALID")
    rows = (await db.execute(select(Cafe).where(func.lower(Cafe.city) == (city or "").strip().lower()))).scalars().all()
    n = 0
    for c in rows:
        a = cafe_area(c.address_line2)
        if not a or _area_key(a) != _area_key(name) or "intern" not in (c.lead_sources or []):
            continue
        if target:
            if (c.address_line1 or "").strip() == (c.address_line2 or "").strip():
                c.address_line1 = target[:255]
            c.address_line2 = target
        else:
            c.lead_sources = [*(c.lead_sources or []), "area_ok"]
        n += 1
    from app.services.acquisition_review import audit
    if rows:
        audit(db, admin, "acq.area_merged" if target else "acq.area_approved", rows[0], f"{name} -> {target}" if target else name)
    await db.commit()
    return {"updated": n}


async def indexing_list(db: AsyncSession) -> list[dict]:
    """Page links to paste into Google Search Console, best first."""
    from app.services.seo_service import SeoService
    base = "https://khel-o.com"
    items: list[dict] = []
    cafes = (await db.execute(select(Cafe).where(Cafe.is_active.is_(True), Cafe.is_lead_listing.is_(False)).order_by(Cafe.updated_at.desc()))).scalars().all()
    for c in cafes:
        if "demo" in (c.slug or "").lower() or (c.name or "").lower().startswith(("practice", "demo")):
            continue  # demo and practice cafés must never be sent to Google
        items.append({"url": f"{base}/cafe/{c.slug or c.id}", "title": c.name, "type": "Café page", "rank": 0})
    for pg in await SeoService(db).list_indexable_pages():
        t = pg.get("type")
        items.append({"url": base + pg["path"], "title": pg["title"], "type": {"city": "City page", "area": "Area page"}.get(t, "Filter page"),
                      "rank": 1 if t == "area" else 2 if t == "city" else 3})
    items.sort(key=lambda x: x["rank"])
    return items


# ------------------------------------------------------------------ intern activity feed
async def activity_feed(db: AsyncSession, intern_id: Optional[str], days: int, limit: int = 300) -> dict:
    """Everything the interns did, newest first: calls and notes, photo uploads, submissions. Admin-only, read-only."""
    ids = list((await db.execute(select(UserRoleMapping.user_id).where(UserRoleMapping.role == UserRole.INTERN))).scalars().all())
    if intern_id:
        ids = [i for i in ids if str(i) == intern_id]
    if not ids:
        return {"items": [], "submissions": [], "interns": []}
    since = svc.utcnow() - timedelta(days=days) if days > 0 else None
    names = await svc.user_names(db, ids)
    q = (select(LeadCallLog, Cafe).join(Cafe, Cafe.id == LeadCallLog.cafe_id)
         .where(LeadCallLog.admin_id.in_(ids)).order_by(LeadCallLog.created_at.desc()).limit(limit))
    if since:
        q = q.where(LeadCallLog.created_at >= since)
    rows = (await db.execute(q)).all()
    recs = {r.cafe_id: r for r in (await db.execute(select(AcquisitionRecord).where(
        AcquisitionRecord.cafe_id.in_({c.id for _, c in rows}), AcquisitionRecord.is_practice == False))).scalars().all()}  # noqa: E712
    items = []
    for l, c in rows:
        r = recs.get(c.id)
        if r is None:
            continue
        m = l.meta or {}
        items.append({"id": str(l.id), "at": svc.aware(l.created_at).isoformat(), "internId": str(l.admin_id), "internName": names.get(l.admin_id, ""),
                      "cafeId": str(c.id), "cafeName": c.name, "area": c.address_line2, "city": c.city, "kind": l.kind, "note": l.note,
                      "reason": m.get("reason"), "callbackAt": m.get("callbackAt"), "interest": r.interest, "stage": r.stage, "photos": [],
                      "setups": m.get("setups"), "gta6": m.get("gta6"), "photosBy": m.get("photosBy"), "competitor": m.get("competitor"),
                      "founderCall": bool(m.get("founderCall")), "calledAt": m.get("calledAt")})
    # Photo uploads: one line per intern, café and day.
    recs_all = (await db.execute(select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id)
                                 .where(AcquisitionRecord.assigned_to.in_(ids), AcquisitionRecord.is_practice == False))).all()  # noqa: E712
    for r, c in recs_all:
        groups: dict[tuple, list] = {}
        for m in r.media_log or []:
            try:
                at = datetime.fromisoformat(m.get("addedAt"))
            except Exception:
                continue
            if since and svc.aware(at) < since:
                continue
            groups.setdefault((m.get("addedBy"), svc.aware(at).date()), []).append((svc.aware(at), m))
        for (by, _d), ms in groups.items():
            try:
                uid = UUID(by)
            except Exception:
                uid = r.assigned_to
            if uid not in ids:
                continue
            ms.sort(key=lambda x: x[0], reverse=True)
            items.append({"id": f"p-{r.id}-{_d}", "at": ms[0][0].isoformat(), "internId": str(uid), "internName": names.get(uid, ""), "cafeId": str(c.id),
                          "cafeName": c.name, "area": c.address_line2, "city": c.city, "kind": "photos", "note": f"{len(ms)} photo{'s' if len(ms) != 1 else ''} added",
                          "reason": None, "callbackAt": None, "interest": r.interest, "stage": r.stage, "photos": [m.get("url") for _, m in ms][:12]})
    items.sort(key=lambda x: x["at"], reverse=True)
    subs = []
    for r, c in recs_all:
        if r.submitted_at:
            tiers = await svc.live_tiers(db, c.id)
            eff = svc.effective_listing(c, tiers, r.draft or {})
            subs.append({"cafeId": str(c.id), "cafeName": c.name, "area": c.address_line2, "city": c.city, "internName": names.get(r.assigned_to, ""),
                         "submittedAt": svc.aware(r.submitted_at).isoformat(), "reviewState": r.review_state, "photoCount": len(eff["photos"]),
                         "interest": r.interest, "reviewNotes": len(r.review_notes or [])})
    subs.sort(key=lambda x: x["submittedAt"], reverse=True)
    return {"items": items[:limit], "submissions": subs[:100], "interns": [{"id": str(i), "name": names.get(i, "")} for i in ids]}
