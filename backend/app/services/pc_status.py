"""Live "how many PCs are free" for a café linked to CafeSynk."""
import time as clock
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from cryptography.fernet import InvalidToken
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.payout_encryption import decrypt_bank_account_number as decrypt_secret
from app.core.time import now_ist
from app.models.cafe import Cafe
from app.models.cafe_integration import CafeIntegration
from app.services import cafesynk_client

# Not a cache: only stops one person hammering refresh. Per worker process.
MAX_CALLS_PER_MINUTE = 6
_recent: dict = defaultdict(deque)


async def get_integration(db: AsyncSession, cafe_id: UUID) -> Optional[CafeIntegration]:
    return (await db.execute(
        select(CafeIntegration).where(CafeIntegration.cafe_id == cafe_id, CafeIntegration.enabled.is_(True))
    )).scalars().first()


def _outside_hours(cafe: Cafe) -> bool:
    o, c = cafe.opening_time, cafe.closing_time
    if not o or not c or o == c:
        return False
    t = now_ist().time().replace(tzinfo=None)
    return not (o <= t < c) if o < c else not (t >= o or t < c)


def _too_many(key: tuple) -> bool:
    now = clock.monotonic()
    calls = _recent[key]
    while calls and now - calls[0] > 60:
        calls.popleft()
    if len(calls) >= MAX_CALLS_PER_MINUTE:
        return True
    calls.append(now)
    return False


async def pc_status(db: AsyncSession, cafe: Cafe, integration: CafeIntegration, user_id: UUID) -> dict:
    """status is ok, closed or unavailable. A failed call is never reported as "0 free"."""
    result = {"status": "unavailable", "tierId": str(integration.tier_id), "total": None, "free": None,
              "pcs": [], "asOf": datetime.now(timezone.utc).isoformat()}
    if _outside_hours(cafe):
        return {**result, "status": "closed"}
    if _too_many((user_id, cafe.id)):
        return result
    try:
        key = decrypt_secret(integration.api_key_encrypted)
        pcs = await cafesynk_client.get_pc_availability(integration.base_url, key)
    except (cafesynk_client.CafeSynkError, InvalidToken):
        return result
    if not pcs:
        return result
    pcs.sort(key=lambda p: p["number"] or 0)
    return {**result, "status": "ok", "total": len(pcs), "free": sum(p["free"] for p in pcs), "pcs": pcs}
