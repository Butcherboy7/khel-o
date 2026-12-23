"""One way to tell a person about their café application: a bell row plus a push to their devices.

Used for the owner (changes asked, approved, rejected), the intern (form filled, owner not fixing) and the
admins (two people applied). Never raises: what is being reported is already saved.
"""
from __future__ import annotations

from typing import Iterable, Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import logger
from app.models.notification import Notification, NotificationType


async def tell(db: AsyncSession, user_ids: Iterable[Optional[UUID]], title: str, body: str, link: str, key: str) -> int:
    """Bell + push to each user, once per `key` (a repeat of the same event is ignored)."""
    ids = [u for u in dict.fromkeys(user_ids) if u]
    if not ids:
        return 0
    try:
        sent = []
        for uid in ids:
            k = f"{key}:{uid}"[:128]
            if (await db.execute(select(Notification.id).where(Notification.dedupe_key == k).limit(1))).first():
                continue
            db.add(Notification(user_id=uid, title=title[:200], message=body[:500], notification_type=NotificationType.SYSTEM,
                                link=link[:500], dedupe_key=k))
            sent.append(uid)
        if not sent:
            return 0
        await db.commit()
        from app.services.push_service import PushService
        return await PushService().send_to_users(db, sent, {"title": title, "body": body, "url": link, "type": "system", "dedupeKey": key[:200]})
    except Exception as e:  # noqa: BLE001
        await db.rollback()
        logger.warning(f"onboarding_notify failed: {e}")
        return 0


# Addresses nobody reads: our own placeholder logins and test accounts.
_NO_INBOX = ("khel-o.com", "example.com", "example", "test", "invalid")


def can_email(email: Optional[str]) -> bool:
    d = (email or "").rsplit("@", 1)[-1].lower() if "@" in (email or "") else ""
    return bool(d) and not any(d == x or d.endswith("." + x) for x in _NO_INBOX)


def _email(title: str, body: str, url: str) -> str:
    import html
    return ("<div style='font-family:Arial,sans-serif;max-width:520px;'>"
            f"<h1 style='margin:0 0 10px;font-size:22px;'>{html.escape(title)}</h1>"
            f"<p style='font-size:16px;line-height:1.5;'>{html.escape(body)}</p>"
            f"<p style='margin:20px 0;'><a href='{html.escape(url)}' style='background:#D9442F;color:#fff;padding:12px 20px;border-radius:12px;text-decoration:none;font-size:16px;'>Open it</a></p>"
            "<p style='font-size:14px;'>Need help? WhatsApp or call <a href='https://wa.me/918142128389'>+91 81421 28389</a>.</p></div>")


async def tell_owner(db: AsyncSession, user_id: Optional[UUID], title: str, body: str, link: str, key: str) -> None:
    """`tell`, plus an email when no phone of theirs has alerts on: half our owners never tap Allow, and a bell nobody opens is silence."""
    if not user_id:
        return
    try:
        seen = (await db.execute(select(Notification.id).where(Notification.dedupe_key == f"{key}:{user_id}"[:128]).limit(1))).first()
        if seen:
            return
        await tell(db, [user_id], title, body, link, key)
        from app.config import settings
        from app.models.push_subscription import PushSubscription
        from app.models.user import User
        if (await db.execute(select(PushSubscription.id).where(PushSubscription.user_id == user_id).limit(1))).first():
            return
        user = await db.get(User, user_id)
        if user is None or not can_email(user.email):
            return
        from app.services.notification_service import NotificationService
        base = (getattr(settings, "FRONTEND_URL", None) or "https://khel-o.com").rstrip("/")
        await NotificationService()._send_resend_email(user.email, title, _email(title, body.replace("Tap to", "Open it to"), f"{base}{link}" if link.startswith("/") else link), key[:120])
    except Exception as e:  # noqa: BLE001
        logger.warning(f"tell_owner failed: {e}")
