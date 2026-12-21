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
