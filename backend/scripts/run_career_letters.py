"""Send the intern video-step letter to everyone who applied at least an hour ago.

Run every 5 minutes by host cron on the production box (deploy/cron/khelo-career-letters):

    docker exec -e PYTHONPATH=/app khel_o_backend python scripts/run_career_letters.py

Refuses to send outside production. Each application gets the letter once (assignment_sent_at).
"""
import asyncio
from datetime import datetime, timezone

from app.config import settings
from app.database import AsyncSessionLocal
from app.services import career_assignment


async def main() -> None:
    if settings.ENVIRONMENT != "production":
        print(f"refusing to send in {settings.ENVIRONMENT!r}", flush=True)
        return
    async with AsyncSessionLocal() as db:
        n = await career_assignment.send_due(db)
    if n:
        print(f"{datetime.now(timezone.utc).isoformat()} sent {n} intern letter(s)", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
