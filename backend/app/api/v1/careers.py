"""Careers: anyone can apply for an open role with a PDF résumé (no account).
Same invisible bot checks as the launch list. The résumé is stored privately in the
application row; admins read it through an authenticated download, never a public link."""
import base64
import asyncio
import binascii
import ipaddress
import json
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Literal, Optional
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, Request, Response, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from pydantic.alias_generators import to_camel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.api.deps import require_admin
from app.api.v1.owner_intros import normalise_phone
from app.config import settings
from app.core import bot_guard
from app.core.exceptions import BadRequestException, NotFoundException
from app.database import get_db
from app.models.career_visit import CareerVisit
from app.models.job_application import JobApplication
from app.services import career_assignment, resume_fit
from app.services.admin_alerts import alert_admins
from app.services.auth_service import AuthService
from app.services.linkedin import clean_linkedin
from app.services.notification_service import NotificationService

public_router = APIRouter(prefix="/careers", tags=["Careers"])
admin_router = APIRouter(prefix="/admin/careers", tags=["Admin Careers"])

# Open roles. The Careers page lists the same slugs (frontend/src/lib/careers.ts).
ROLES: dict[str, str] = {
    "gaming-cafe-outreach-intern": "Gaming Café Sales & Onboarding Intern",
}
MAX_RESUME_BYTES = 3 * 1024 * 1024
FOUNDER_EMAIL = "founder@khel-o.com"
Level = Literal["native", "fluent", "basic"]
Status = Literal["new", "shortlisted", "interview", "hired", "rejected"]


class ApplyRequest(BaseModel):
    role_slug: str = Field(..., max_length=80)
    name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    phone: str = Field(..., min_length=10, max_length=20)
    city: str = Field(..., min_length=2, max_length=80)
    english_level: Level
    hindi_level: Level
    knows_telugu: bool = False
    linkedin_url: Optional[str] = Field(None, max_length=300)
    why: str = Field(..., min_length=20, max_length=2000)
    resume_name: str = Field(..., min_length=1, max_length=200)
    resume_base64: str = Field(..., min_length=20, max_length=5_000_000)
    source: Optional[str] = Field(None, max_length=80)
    prior_experience: Optional[bool] = None
    visitor: Optional[str] = Field(None, max_length=40, pattern=r"^[A-Za-z0-9-]+$")
    form_ticket: Optional[str] = None
    website: Optional[str] = None

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    @field_validator("name", "city")
    @classmethod
    def _text(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("This one can't be empty")
        return v

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str) -> str:
        return normalise_phone(v)

    @field_validator("linkedin_url")
    @classmethod
    def _linkedin(cls, v: Optional[str]) -> Optional[str]:
        # Any way people write it (no https, share link, short link, "in/name") becomes one clean link.
        return clean_linkedin(v)

    @field_validator("source")
    @classmethod
    def _strip(cls, v: Optional[str]) -> Optional[str]:
        return (v or "").strip() or None


class AdminUpdate(BaseModel):
    status: Optional[Status] = None
    admin_note: Optional[str] = Field(None, max_length=2000)
    video_review: Optional[dict[str, int]] = None
    whatsapp_sent: Optional[bool] = None
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


def decode_resume(b64: str) -> bytes:
    """A real PDF, within the size cap. Checked by its content, not by the file name."""
    try:
        data = base64.b64decode(b64.split(",", 1)[-1], validate=True)
    except (binascii.Error, ValueError):
        raise BadRequestException("That résumé file could not be read. Please upload a PDF.")
    if not data.startswith(b"%PDF-"):
        raise BadRequestException("Please upload your résumé as a PDF.")
    if len(data) > MAX_RESUME_BYTES:
        raise BadRequestException("The PDF is too large. Please keep it under 3 MB.")
    return data


@public_router.post("/apply", status_code=status.HTTP_201_CREATED)
async def apply(payload: ApplyRequest, request: Request, db: AsyncSession = Depends(get_db)):
    if payload.role_slug not in ROLES:
        raise NotFoundException(message="This role is not open any more", error_code="ROLE_NOT_FOUND")
    try:
        await bot_guard.check(db, request, "careers", payload.email, payload.form_ticket, payload.website)
    except bot_guard.Blocked as blocked:
        raise bot_guard.refusal(blocked.reason)
    data = decode_resume(payload.resume_base64)
    email = payload.email.lower()
    already = (await db.execute(
        select(func.count()).select_from(JobApplication)
        .where(JobApplication.role_slug == payload.role_slug, func.lower(JobApplication.email) == email)
    )).scalar_one()
    if already:
        raise BadRequestException("You have already applied for this role. We will be in touch if it is a fit.")
    title = ROLES[payload.role_slug]
    row = JobApplication(
        role_slug=payload.role_slug, role_title=title, name=payload.name, email=email, phone=payload.phone,
        city=payload.city, english_level=payload.english_level, hindi_level=payload.hindi_level,
        knows_telugu=payload.knows_telugu, linkedin_url=payload.linkedin_url, why=payload.why.strip(),
        resume_name=payload.resume_name[:200], resume_size=len(data), resume_data=data, source=payload.source,
        visitor=payload.visitor, prior_experience=payload.prior_experience,
    )
    row.fit_score, row.fit_notes = resume_fit.fit_for(
        data, english=payload.english_level, hindi=payload.hindi_level, telugu=payload.knows_telugu,
        why=payload.why, linkedin_url=payload.linkedin_url, prior=payload.prior_experience)
    db.add(row)
    if payload.visitor:
        v = (await db.execute(select(CareerVisit).where(CareerVisit.role_slug == payload.role_slug,
                                                        CareerVisit.visitor == payload.visitor))).scalar_one_or_none()
        if v:
            row.geo = v.geo
            row.email_verified = bool(v.google_verified and (v.email or "") == email)
            v.stage, v.name, v.email, v.phone, v.last_seen = "applied", payload.name, email, payload.phone, datetime.now(timezone.utc)
    await db.commit()
    await alert_admins(db, f"New application: {title} · {resume_fit.label(row.fit_score)} ({row.fit_score}/100)",
                       f"{payload.name}, {payload.city}", "/admin/careers")
    await NotificationService().send_career_application(
        FOUNDER_EMAIL, title, payload.name, email, payload.phone,
        f"{settings.FRONTEND_URL.rstrip('/')}/admin/careers",
    )
    # The video-step letter is not sent here: it goes out an hour later (scripts/run_career_letters.py).
    return {"success": True, "data": {"received": True}}


class VideoRequest(BaseModel):
    token: str = Field(..., min_length=10, max_length=80)
    url: str = Field(..., min_length=4, max_length=400)
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


async def _by_token(db: AsyncSession, token: str) -> JobApplication:
    aid = career_assignment.id_from_token(token)
    row = await db.get(JobApplication, aid) if aid else None
    if row is None:
        raise NotFoundException(message="This link is not valid. Please use the link from your email.", error_code="VIDEO_LINK_INVALID")
    return row


@public_router.get("/video/{token}")
async def video_status(token: str, db: AsyncSession = Depends(get_db)):
    row = await _by_token(db, token)
    return {"success": True, "data": {"name": row.name.split()[0].title(), "role": row.role_title,
                                      "submitted": bool(row.video_url), "url": row.video_url}}


@public_router.post("/video")
async def video_submit(payload: VideoRequest, request: Request, db: AsyncSession = Depends(get_db)):
    row = await _by_token(db, payload.token)
    try:
        url = career_assignment.clean_video_url(payload.url)
    except ValueError as e:
        raise BadRequestException(str(e))
    again = bool(row.video_url)
    row.video_url, row.video_at = url, datetime.now(timezone.utc)
    if row.status == "new":
        row.status = "shortlisted"
    await db.commit()
    await alert_admins(db, f"{'New video link' if again else 'Video received'}: {row.name}",
                       f"{row.role_title} · {resume_fit.label(row.fit_score) if row.fit_score is not None else ''}",
                       "/admin/careers", dedupe=f"career-video:{row.id}:{url[-24:]}")
    return {"success": True, "data": {"received": True}}


class ActivityRequest(BaseModel):
    """What the application page reports while someone is on it. Only `left` carries contact details,
    and only what the person typed into the form themselves."""
    role_slug: str = Field(..., max_length=80)
    stage: Literal["opened", "started", "left", "details", "lead"]
    visitor: str = Field(..., min_length=6, max_length=40, pattern=r"^[A-Za-z0-9-]+$")
    ref: Optional[str] = Field(None, max_length=80)
    device: Optional[Literal["mobile", "desktop"]] = None
    referrer: Optional[str] = Field(None, max_length=200)
    campaign: Optional[str] = Field(None, max_length=80)
    tz: Optional[str] = Field(None, max_length=60)
    lang: Optional[str] = Field(None, max_length=20)
    city: Optional[str] = Field(None, max_length=80)
    linkedin: Optional[str] = Field(None, max_length=300)
    prior_experience: Optional[bool] = None
    english: Optional[Level] = None
    hindi: Optional[Level] = None
    telugu: Optional[bool] = None
    name: Optional[str] = Field(None, max_length=120)
    email: Optional[str] = Field(None, max_length=200)
    phone: Optional[str] = Field(None, max_length=20)
    filled: list[str] = Field(default_factory=list, max_length=12)
    internal: bool = False
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


def client_ip(request: Request) -> str:
    return (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "") or "?").split(",")[0].strip()


async def lookup_geo(ip: str) -> Optional[str]:
    """A rough place ("Hyderabad, Telangana, IN") from the visitor's IP, through a free web lookup (ipwho.is).
    Mobile networks are often a city or two off, so treat it as a hint. Never raises, never waits long."""
    try:
        if not ipaddress.ip_address(ip).is_global:
            return None
    except ValueError:
        return None
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            d = (await client.get(f"https://ipwho.is/{ip}", params={"fields": "success,city,region,country_code"})).json()
        if not d.get("success"):
            return None
        return ", ".join(x for x in (d.get("city"), d.get("region"), d.get("country_code")) if x)[:160] or None
    except Exception:  # noqa: BLE001
        return None


# A public endpoint that pings phones must not become a spam cannon: per-IP and overall caps.
_HITS: dict[str, deque] = defaultdict(deque)
IP_CAP, ALL_CAP, WINDOW = 12, 80, 3600.0


def _allow(ip: str) -> bool:
    now = time.monotonic()
    for key, cap in ((ip, IP_CAP), ("*", ALL_CAP)):
        q = _HITS[key]
        while q and now - q[0] > WINDOW:
            q.popleft()
        if len(q) >= cap:
            return False
    _HITS[ip].append(now)
    _HITS["*"].append(now)
    return True


FIELD_WORDS = {"name": "name", "email": "email", "phone": "phone", "city": "city", "linkedin": "LinkedIn",
               "why": "why they fit", "resume": "résumé"}


def _where(ref: Optional[str], device: Optional[str]) -> str:
    r = (ref or "").lower()
    src = ("LinkedIn" if ("linkedin" in r or "lnkd.in" in r) else "WhatsApp" if "whatsapp" in r else "Instagram" if "instagram" in r
           else "a direct link" if r in ("", "direct") else ref)
    return f"From {src}" + (f" · on a {'phone' if device == 'mobile' else 'computer'}" if device else "")


_RANK = {"opened": 0, "started": 1, "details": 1, "left": 2, "lead": 3, "applied": 4}


async def _record(db: AsyncSession, p: "ActivityRequest", ip: str = "") -> CareerVisit | None:
    """Keep one row per browser: how often they came back, where from, how far they got, and whatever
    they typed. Never raises: the alert must still go out."""
    try:
        now = datetime.now(timezone.utc)
        v = (await db.execute(select(CareerVisit).where(CareerVisit.role_slug == p.role_slug,
                                                        CareerVisit.visitor == p.visitor))).scalar_one_or_none()
        if v is None:
            v = CareerVisit(role_slug=p.role_slug, visitor=p.visitor, first_seen=now, last_seen=now, opens=0, stage="opened",
                            ref=(p.ref or None), referrer=p.referrer, campaign=p.campaign, device=p.device, tz=p.tz, lang=p.lang)
            db.add(v)
        v.last_seen = now
        if p.stage == "opened":
            v.opens = (v.opens or 0) + 1
        if p.stage != "details" and _RANK[p.stage] > _RANK.get(v.stage, 0):
            v.stage = p.stage
        for f in ("device", "tz", "lang"):
            if getattr(p, f) and not getattr(v, f):
                setattr(v, f, getattr(p, f))
        name = " ".join((p.name or "").split())[:120]
        if name:
            v.name = name
        if p.email and "@" in p.email:
            v.email = p.email.strip().lower()[:200]
        if p.phone and len(p.phone.strip()) >= 10:
            v.phone = p.phone.strip()[:20]
        if not v.geo and ip:
            v.geo = await lookup_geo(ip)
        if p.city:
            v.city = " ".join(p.city.split())[:80]
        if p.linkedin:
            v.linkedin = clean_linkedin(p.linkedin)
        for f in ("prior_experience", "english", "hindi", "telugu"):
            if getattr(p, f) is not None:
                setattr(v, f, getattr(p, f))
        if p.filled:
            v.filled = ",".join(f for f in p.filled if f in FIELD_WORDS)
        await db.commit()
        return v
    except Exception:  # noqa: BLE001
        await db.rollback()
        return None


class GoogleBody(BaseModel):
    id_token: str = Field(..., min_length=20, max_length=4096)
    role_slug: str = Field(..., max_length=80)
    visitor: str = Field(..., min_length=6, max_length=40, pattern=r"^[A-Za-z0-9-]+$")
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


@public_router.post("/google")
async def google_details(payload: GoogleBody, request: Request, db: AsyncSession = Depends(get_db)):
    """Optional "Continue with Google" on the application form: confirms the person's name and email with Google
    so the form can fill itself in. It does not create a KHEL-O account or log anyone in."""
    if payload.role_slug not in ROLES or not _allow(client_ip(request)):
        raise BadRequestException("Please try again in a little while.")
    info = await AuthService(None).verify_google_id_token(payload.id_token)
    email = (info.get("email") or "").strip().lower()
    if not email or str(info.get("email_verified")).lower() != "true":
        raise BadRequestException("Google did not share a verified email. Please type your details instead.")
    name = " ".join((info.get("name") or "").split())[:120]
    v = (await db.execute(select(CareerVisit).where(CareerVisit.role_slug == payload.role_slug,
                                                    CareerVisit.visitor == payload.visitor))).scalar_one_or_none()
    if v:
        v.email, v.google_verified = email[:200], True
        if name:
            v.name = name
        await db.commit()
    return {"success": True, "data": {"name": name, "email": email}}


@public_router.post("/activity")
async def activity(payload: ActivityRequest, request: Request, db: AsyncSession = Depends(get_db)):
    """Pings the founder when someone opens a role, starts the form, or leaves it half-filled.
    Each happens at most once per visitor per day; a finished application has its own alert."""
    title = ROLES.get(payload.role_slug)
    ip = client_ip(request)
    if not title or (payload.internal and payload.stage == "opened") or not _allow(ip):
        return {"success": True, "data": {"ok": True}}
    visit = await _record(db, payload, ip)
    if payload.stage == "details":
        return {"success": True, "data": {"ok": True}}
    short = title.replace("Gaming Café ", "")
    where = _where(payload.ref, payload.device)
    if visit and visit.opens and visit.opens > 1 and payload.stage == "opened":
        where += f" · visit #{visit.opens}"

    day = datetime.now(timezone.utc).strftime("%Y%m%d")
    dedupe = f"careers:{payload.stage}:{payload.visitor}:{day}"
    url = "/admin/careers"
    if payload.stage == "lead":
        early = resume_fit.early_score(english=payload.english, hindi=payload.hindi, telugu=payload.telugu,
                                       prior=payload.prior_experience, linkedin=bool(payload.linkedin))
        who = " ".join((payload.name or "").split())[:120] or "Someone"
        bits = [x for x in (payload.phone and payload.phone.strip(), (payload.email or "").strip().lower(), payload.city) if x]
        exp = "has done a similar internship" if payload.prior_experience else "no similar internship"
        await alert_admins(db, f"{who} left their details for the {short} job",
                           f"{' · '.join(bits)} · {exp} · early score {early}/100. {where}", url, dedupe=dedupe)
        return {"success": True, "data": {"ok": True}}
    if payload.stage == "opened":
        who = visit.name if visit and visit.name else "Someone"
        await alert_admins(db, f"{who} opened the {short} job", where, url, dedupe=dedupe)
    elif payload.stage == "started":
        await alert_admins(db, f"Someone is filling the {short} application", where, url, dedupe=dedupe)
    else:
        email = (payload.email or "").strip().lower()
        if email and (await db.execute(select(func.count()).select_from(JobApplication)
                                       .where(func.lower(JobApplication.email) == email))).scalar_one():
            return {"success": True, "data": {"ok": True}}  # they applied after all
        name = " ".join((payload.name or "").split())[:120]
        contact = " · ".join(x for x in (payload.phone and payload.phone.strip(), email) if x)
        done = ", ".join(FIELD_WORDS[f] for f in payload.filled if f in FIELD_WORDS) or "nothing yet"
        who = name or "Someone"
        await alert_admins(db, f"{who} didn't finish the {short} application",
                           f"{contact + ' · ' if contact else ''}Filled: {done}. {where}", url, dedupe=dedupe)
        # No email for a half-finished form: only a submitted application with a résumé emails the founder.
    return {"success": True, "data": {"ok": True}}


def _row(r: JobApplication) -> dict:
    return {
        "id": str(r.id), "roleSlug": r.role_slug, "roleTitle": r.role_title, "name": r.name, "email": r.email,
        "phone": r.phone, "city": r.city, "englishLevel": r.english_level, "hindiLevel": r.hindi_level,
        "knowsTelugu": r.knows_telugu, "linkedinUrl": clean_linkedin(r.linkedin_url), "why": r.why, "resumeName": r.resume_name,
        "resumeSize": r.resume_size, "priorExperience": r.prior_experience, "geo": r.geo, "emailVerified": r.email_verified, "fitScore": r.fit_score, "fitLabel": resume_fit.label(r.fit_score) if r.fit_score is not None else None,
        "fitNotes": json.loads(r.fit_notes) if r.fit_notes else [], "status": r.status, "adminNote": r.admin_note, "source": r.source,
        "createdAt": r.created_at.isoformat(),
        "assignmentSentAt": r.assignment_sent_at.isoformat() if r.assignment_sent_at else None,
        "videoUrl": r.video_url, "videoAt": r.video_at.isoformat() if r.video_at else None,
        "videoReview": json.loads(r.video_review) if r.video_review else None,
        "videoScore": career_assignment.review_total(r.video_review),
        "whatsappAt": r.whatsapp_at.isoformat() if r.whatsapp_at else None,
    }


async def _get(db: AsyncSession, application_id: str) -> JobApplication:
    try:
        aid = uuid.UUID(application_id)
    except ValueError:
        raise NotFoundException(message="Application not found", error_code="APPLICATION_NOT_FOUND")
    row = await db.get(JobApplication, aid)
    if row is None:
        raise NotFoundException(message="Application not found", error_code="APPLICATION_NOT_FOUND")
    return row


@admin_router.get("")
async def admin_list(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    # Older applications get their score the first time the inbox is opened.
    for r in (await db.execute(select(JobApplication).where(JobApplication.fit_score.is_(None)))).scalars().all():
        r.fit_score, r.fit_notes = resume_fit.fit_for(r.resume_data, english=r.english_level, hindi=r.hindi_level,
                                                      telugu=r.knows_telugu, why=r.why, linkedin_url=r.linkedin_url, prior=r.prior_experience)
    await db.commit()
    # Not loading resume_data for the list: it is the big column.
    rows = (await db.execute(
        select(JobApplication).options(defer(JobApplication.resume_data)).order_by(JobApplication.created_at.desc())
    )).scalars().all()
    items = [_row(r) for r in rows]
    return {"success": True, "data": {"total": len(items), "items": items}}


@admin_router.get("/{application_id}/resume")
async def admin_resume(application_id: str, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    row = await _get(db, application_id)
    safe = "".join(ch if ch.isalnum() or ch in "-_." else "_" for ch in row.resume_name) or "resume.pdf"
    if not safe.lower().endswith(".pdf"):
        safe += ".pdf"
    return Response(
        content=row.resume_data, media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{safe}"', "X-Content-Type-Options": "nosniff",
                 "Cache-Control": "private, no-store"},
    )


@admin_router.patch("/{application_id}")
async def admin_update(application_id: str, payload: AdminUpdate, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    row = await _get(db, application_id)
    if payload.status is not None:
        row.status = payload.status
    if payload.admin_note is not None:
        row.admin_note = payload.admin_note.strip() or None
    if payload.whatsapp_sent:
        row.whatsapp_at = datetime.now(timezone.utc)
    if payload.video_review is not None:
        row.video_review = json.dumps({k: min(max(int(payload.video_review[k]), 1), 5)
                                       for k in career_assignment.REVIEW_KEYS if k in payload.video_review})
    await db.commit()
    return {"success": True, "data": _row(row)}


class AssignmentSend(BaseModel):
    to: Optional[EmailStr] = None   # a test: the real letter to this address, marked [Test], nothing recorded
    only_new: bool = True
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


@admin_router.post("/assignment/send")
async def admin_assignment_send(payload: AssignmentSend, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    """With `to`: one test letter. Without: the letter to everyone who has not had it yet (once each)."""
    rows = (await db.execute(select(JobApplication).options(defer(JobApplication.resume_data))
                             .order_by(JobApplication.created_at))).scalars().all()
    if payload.to:
        ok = await career_assignment.send(rows[0], earlier=True, to=str(payload.to), test=True) if rows else False
        return {"success": True, "data": {"tested": ok}}
    sent = skipped = failed = 0
    for r in rows:
        if r.assignment_sent_at is not None or not career_assignment.can_email(r.email):
            skipped += 1
            continue
        if await career_assignment.send_and_record(db, r, earlier=True):
            sent += 1
        else:
            failed += 1
    return {"success": True, "data": {"sent": sent, "skipped": skipped, "failed": failed}}


@admin_router.post("/{application_id}/assignment")
async def admin_assignment_resend(application_id: str, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    row = await _get(db, application_id)
    ok = await career_assignment.send(row, earlier=True)
    if ok:
        row.assignment_sent_at = datetime.now(timezone.utc)
        await db.commit()
    return {"success": True, "data": {"sent": ok}}


@admin_router.get("/{application_id}/letter")
async def admin_assignment_letter(application_id: str, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    """The exact email (as text) this person gets, with their own video-page link, so the founder can see and copy it."""
    row = await _get(db, application_id)
    subject, _html, text = career_assignment.render(row)
    return {"success": True, "data": {"to": row.email, "subject": subject, "text": text, "videoPage": career_assignment.video_page(row.id)}}


@admin_router.get("/visitors")
async def admin_visitors(limit: int = 200, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    """Everyone who opened a role, newest first, with where from and how far they got."""
    rows = (await db.execute(select(CareerVisit).order_by(CareerVisit.last_seen.desc()).limit(min(max(limit, 1), 500)))).scalars().all()
    total = (await db.execute(select(func.count()).select_from(CareerVisit))).scalar_one()
    items = [{
        "id": str(v.id), "firstSeen": v.first_seen.isoformat(), "lastSeen": v.last_seen.isoformat(), "opens": v.opens,
        "stage": v.stage, "source": _where(v.ref, None).replace("From ", ""), "ref": v.ref, "referrer": v.referrer,
        "campaign": v.campaign, "device": v.device, "tz": v.tz, "lang": v.lang, "name": v.name, "email": v.email,
        "phone": v.phone, "filled": [x for x in (v.filled or "").split(",") if x],
        "city": v.city, "geo": v.geo, "googleVerified": v.google_verified, "linkedin": clean_linkedin(v.linkedin), "priorExperience": v.prior_experience, "english": v.english, "hindi": v.hindi,
        "telugu": v.telugu,
        "earlyScore": resume_fit.early_score(english=v.english, hindi=v.hindi, telugu=v.telugu, prior=v.prior_experience, linkedin=bool(v.linkedin))
        if v.english or v.hindi else None,
    } for v in rows]
    return {"success": True, "data": {"total": total, "items": items}}
