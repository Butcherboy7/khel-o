"""Careers: anyone can apply for an open role with a PDF résumé (no account).
Same invisible bot checks as the launch list. The résumé is stored privately in the
application row; admins read it through an authenticated download, never a public link."""
import base64
import binascii
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Literal, Optional
from urllib.parse import urlparse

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
from app.models.job_application import JobApplication
from app.services.admin_alerts import alert_admins
from app.services.notification_service import NotificationService

public_router = APIRouter(prefix="/careers", tags=["Careers"])
admin_router = APIRouter(prefix="/admin/careers", tags=["Admin Careers"])

# Open roles. The Careers page lists the same slugs (frontend/src/lib/careers.ts).
ROLES: dict[str, str] = {
    "gaming-cafe-outreach-intern": "Gaming Café Outreach Intern",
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
        v = (v or "").strip()
        if not v:
            return None
        if "://" not in v:
            v = "https://" + v
        if urlparse(v).scheme not in ("http", "https") or not urlparse(v).hostname:
            raise ValueError("Paste a valid link")
        return v[:300]

    @field_validator("source")
    @classmethod
    def _strip(cls, v: Optional[str]) -> Optional[str]:
        return (v or "").strip() or None


class AdminUpdate(BaseModel):
    status: Optional[Status] = None
    admin_note: Optional[str] = Field(None, max_length=2000)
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
    )
    db.add(row)
    await db.commit()
    await alert_admins(db, f"New application: {title}", f"{payload.name}, {payload.city}", "/admin/careers")
    await NotificationService().send_career_application(
        FOUNDER_EMAIL, title, payload.name, email, payload.phone,
        f"{settings.FRONTEND_URL.rstrip('/')}/admin/careers",
    )
    return {"success": True, "data": {"received": True}}


class ActivityRequest(BaseModel):
    """What the application page reports while someone is on it. Only `left` carries contact details,
    and only what the person typed into the form themselves."""
    role_slug: str = Field(..., max_length=80)
    stage: Literal["opened", "started", "left"]
    visitor: str = Field(..., min_length=6, max_length=40, pattern=r"^[A-Za-z0-9-]+$")
    ref: Optional[str] = Field(None, max_length=80)
    device: Optional[Literal["mobile", "desktop"]] = None
    name: Optional[str] = Field(None, max_length=120)
    email: Optional[str] = Field(None, max_length=200)
    phone: Optional[str] = Field(None, max_length=20)
    filled: list[str] = Field(default_factory=list, max_length=12)
    internal: bool = False
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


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
    src = ("LinkedIn" if "linkedin" in r else "WhatsApp" if "whatsapp" in r else "Instagram" if "instagram" in r
           else "a direct link" if r in ("", "direct") else ref)
    return f"From {src}" + (f" · on a {'phone' if device == 'mobile' else 'computer'}" if device else "")


@public_router.post("/activity")
async def activity(payload: ActivityRequest, request: Request, db: AsyncSession = Depends(get_db)):
    """Pings the founder when someone opens a role, starts the form, or leaves it half-filled.
    Each happens at most once per visitor per day; a finished application has its own alert."""
    title = ROLES.get(payload.role_slug)
    ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "") or "?").split(",")[0].strip()
    if not title or (payload.internal and payload.stage == "opened") or not _allow(ip):
        return {"success": True, "data": {"ok": True}}
    short = title.replace("Gaming Café ", "")
    where = _where(payload.ref, payload.device)
    day = datetime.now(timezone.utc).strftime("%Y%m%d")
    dedupe = f"careers:{payload.stage}:{payload.visitor}:{day}"
    url = "/admin/careers"
    if payload.stage == "opened":
        await alert_admins(db, f"Someone opened the {short} job", where, url, dedupe=dedupe)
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
        if contact:
            await NotificationService().send_career_dropoff(FOUNDER_EMAIL, title, who, payload.phone or "", email, done, where)
    return {"success": True, "data": {"ok": True}}


def _row(r: JobApplication) -> dict:
    return {
        "id": str(r.id), "roleSlug": r.role_slug, "roleTitle": r.role_title, "name": r.name, "email": r.email,
        "phone": r.phone, "city": r.city, "englishLevel": r.english_level, "hindiLevel": r.hindi_level,
        "knowsTelugu": r.knows_telugu, "linkedinUrl": r.linkedin_url, "why": r.why, "resumeName": r.resume_name,
        "resumeSize": r.resume_size, "status": r.status, "adminNote": r.admin_note, "source": r.source,
        "createdAt": r.created_at.isoformat(),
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
    await db.commit()
    return {"success": True, "data": _row(row)}
