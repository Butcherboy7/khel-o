# Bring old "Become a partner" applicants into the acquisition desk. DRY RUN unless APPLY=1.
#   bash scripts/ops/prod_python.sh scripts/ops/backfill_self_applied.py           (prints what it would do)
#   bash scripts/ops/prod_python.sh scripts/ops/backfill_self_applied.py APPLY=1   (writes)
import asyncio
import os

from app.database import AsyncSessionLocal
from app.services.owner_backfill import run


async def main():
    apply = os.environ.get("APPLY") == "1"
    async with AsyncSessionLocal() as db:
        if not apply:
            await db.execute(__import__("sqlalchemy").text("SET TRANSACTION READ ONLY"))
        for line in await run(db, apply):
            print(line)
    print("APPLIED" if apply else "DRY RUN: nothing was written")

asyncio.run(main())
