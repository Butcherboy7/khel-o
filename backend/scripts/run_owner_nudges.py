"""Tell the intern when a café owner hasn't fixed the founder's notes within a day, and remind the owner themselves
(services/owner_reminders). Run every 15 minutes from cron.

A "nudge_owner" task is created when the founder asks for changes (due +24 h) and closed when the owner resubmits.
Overdue tasks only sat in the intern's list before; this turns each into one push + bell, once.
"""
import asyncio
from datetime import datetime, timezone

from sqlalchemy import select

from app.config import settings
from app.database import AsyncSessionLocal
from app.models.acquisition import AcquisitionRecord, AcquisitionTask
from app.models.cafe import Cafe
from app.services.onboarding_notify import tell


async def main() -> None:
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(select(AcquisitionTask, AcquisitionRecord, Cafe)
                                 .join(AcquisitionRecord, AcquisitionRecord.cafe_id == AcquisitionTask.cafe_id)
                                 .join(Cafe, Cafe.id == AcquisitionTask.cafe_id)
                                 .where(AcquisitionTask.kind == "nudge_owner", AcquisitionTask.status == "open", AcquisitionTask.due_at <= now,
                                        AcquisitionRecord.review_state == "changes_requested"))).all()
        sent = 0
        for task, rec, cafe in rows:
            who = rec.assigned_to
            if who:
                sent += await tell(db, [who], f"Nudge the owner: {cafe.name}", "They haven't fixed the founder's notes in a day. Tap to send a reminder.",
                                   f"/intern/owners#{cafe.id}", f"nudge-{task.id}")
            task.escalated = True
        await db.commit()
        print(f"owner nudges: {len(rows)} overdue, {sent} told")
        if not settings.OWNER_REMINDERS_ENABLED:
            print("owner reminders: off (OWNER_REMINDERS_ENABLED)")
            return
        from app.services import owner_reminders
        print(f"owner reminders: {await owner_reminders.run(db)}")


if __name__ == "__main__":
    asyncio.run(main())
