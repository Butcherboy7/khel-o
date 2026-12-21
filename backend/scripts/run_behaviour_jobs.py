"""Hourly behaviour jobs: derive booking events, mark abandoned bookings, purge activity older than 12 months.

Host cron (deploy/cron/khelo-behaviour-jobs):

    docker exec -e PYTHONPATH=/app khel_o_backend python scripts/run_behaviour_jobs.py

Safe to run anywhere and any number of times (idempotent; writes only analytics rows).
"""
import asyncio
from datetime import datetime, timezone

from app.database import AsyncSessionLocal
from app.services import behaviour_jobs


async def main() -> None:
    async with AsyncSessionLocal() as db:
        derived = await behaviour_jobs.derive_booking_events(db)
        abandoned = await behaviour_jobs.mark_abandoned(db)
        purged = await behaviour_jobs.purge_old(db)
    print(f"{datetime.now(timezone.utc).isoformat()} derived={derived} abandoned={abandoned} purged={purged}", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
