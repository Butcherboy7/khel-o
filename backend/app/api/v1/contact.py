import uuid
from typing import Literal

from fastapi import APIRouter, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import Depends

from app.api.deps import require_admin
from app.core.exceptions import NotFoundException
from app.models.contact_message import ContactMessage
from app.services.admin_alerts import alert_admins
from app.database import get_db
from app.schemas.contact import ContactMessageCreateRequest
from app.repositories.platform_settings_repository import PlatformSettingsRepository
from app.services.notification_service import NotificationService
from app.core.logging import logger

router = APIRouter(prefix="/contact", tags=["Contact"])
admin_router = APIRouter(prefix="/admin/contact-messages", tags=["Admin contact messages"])


@router.post("", status_code=status.HTTP_202_ACCEPTED)
async def submit_contact_message(
    payload: ContactMessageCreateRequest,
    db: AsyncSession = Depends(get_db),
):
    """Public, unauthenticated — the marketing/legal contact page's form.
    Always reports success to the caller (including to bots that trip the
    honeypot) so the field's presence can't be used to fingerprint it."""
    if payload.company:
        logger.warning("contact_form_honeypot_triggered", email=payload.email)
        return {"success": True, "data": {"submitted": True}}

    settings_repo = PlatformSettingsRepository(db)
    settings = await settings_repo.get_or_create()

    # Saved first: the admin reads it in /admin/support (Contact form tab); the email below is only a copy.
    db.add(ContactMessage(name=payload.name.strip(), email=str(payload.email), category=payload.category[:40], message=payload.message.strip()))
    await db.commit()
    await alert_admins(db, "New message from the contact form", f"{payload.name}: {payload.message[:90]}", "/admin/support#contact")
    notification_service = NotificationService()
    await notification_service.send_contact_message(
        to_email=settings.support_email,
        name=payload.name,
        from_email=payload.email,
        category=payload.category,
        message=payload.message,
    )

    return {"success": True, "data": {"submitted": True}}


def _row(r: ContactMessage) -> dict:
    return {"id": str(r.id), "name": r.name, "email": r.email, "category": r.category,
            "message": r.message, "status": r.status, "createdAt": r.created_at.isoformat()}


@admin_router.get("")
async def admin_list_contact_messages(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    rows = (await db.execute(select(ContactMessage).order_by(ContactMessage.created_at.desc()).limit(300))).scalars().all()
    return {"success": True, "data": {"total": len(rows), "items": [_row(r) for r in rows]}}


class _Status(BaseModel):
    status: Literal["new", "handled"]


@admin_router.patch("/{message_id}")
async def admin_set_contact_status(message_id: str, payload: _Status, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    try:
        mid = uuid.UUID(message_id)
    except ValueError:
        raise NotFoundException(message="Message not found", error_code="CONTACT_MESSAGE_NOT_FOUND")
    row = await db.get(ContactMessage, mid)
    if row is None:
        raise NotFoundException(message="Message not found", error_code="CONTACT_MESSAGE_NOT_FOUND")
    row.status = payload.status
    await db.commit()
    return {"success": True, "data": _row(row)}
