"""One-off: email every applicant (once per address) that they can WhatsApp the founder with any doubt.

    docker exec -e PYTHONPATH=/app khel_o_backend python scripts/send_doubts_email.py [--to someone@x.com] [--go]

Without --go it only lists who would get it. --to sends one copy to that address (a test).
"""
import asyncio
import sys

from sqlalchemy import select

from app.config import settings
from app.database import AsyncSessionLocal
from app.models.job_application import JobApplication
from app.services import career_assignment as ca


async def main() -> None:
    args = sys.argv[1:]
    if "--to" in args:
        to = args[args.index("--to") + 1]
        print("test sent:", await ca.send_doubts(to, "there"), flush=True)
        return
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(select(JobApplication).order_by(JobApplication.created_at))).scalars().all()
    seen, todo = set(), []
    for a in rows:
        e = (a.email or "").strip().lower()
        if e and e not in seen and ca.can_email(e):
            seen.add(e)
            todo.append((e, (a.name or "there").split()[0].title()))
    print(f"{len(todo)} applicants:", [e for e, _ in todo], flush=True)
    if "--go" not in args:
        return
    if settings.ENVIRONMENT != "production":
        print("refusing outside production")
        return
    ok = 0
    for e, first in todo:
        r = await ca.send_doubts(e, first)
        ok += bool(r)
        print(e, r, flush=True)
        await asyncio.sleep(1)
    print(f"SENT {ok}/{len(todo)}", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
