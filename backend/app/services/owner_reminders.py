"""Reminders for owners who haven't sent what we asked for: to them after 1 and 3 days, then to the founder after 4.

Run by scripts/run_owner_nudges.py every 15 minutes. How far we got is kept on the record, tied to the request, so a
new request starts again from day 1 and nothing is ever sent twice.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import IST
from app.models.acquisition import AcquisitionRecord
from app.models.cafe import Cafe
from app.services import acquisition_service as svc
from app.services import owner_form as of

FROM_HOUR, TO_HOUR = 10, 20                                     # nobody wants this at 3 AM
OWNER_AFTER = (timedelta(days=1), timedelta(days=3))
FOUNDER_AFTER = timedelta(days=4)
UNFINISHED_AFTER, UNFINISHED_UNTIL = timedelta(days=1), timedelta(days=14)


def _due(since: Optional[str], now: datetime) -> tuple[int, bool]:
    """(how many owner reminders are due by now, is it the founder's turn)"""
    try:
        age = now - svc.aware(datetime.fromisoformat(since or ""))
    except ValueError:
        return 0, False
    return sum(1 for d in OWNER_AFTER if age >= d), age >= FOUNDER_AFTER


def _opened(rec: AcquisitionRecord) -> str:
    o = of.link_opens(rec)
    return "" if not o["askKnown"] else "They opened it but didn't send it. " if o["askSeenAt"] else "They never opened it. "


async def run(db: AsyncSession, now: Optional[datetime] = None) -> dict:
    from app.services.admin_alerts import alert_admins
    from app.services.cafe_joining import still_needed
    from app.services.onboarding_notify import tell_owner
    now = now or svc.utcnow()
    out = {"owner": 0, "founder": 0, "unfinished": 0}
    if not FROM_HOUR <= now.astimezone(IST).hour < TO_HOUR:
        return out
    ids = (await db.execute(select(AcquisitionRecord.id).where(AcquisitionRecord.is_practice.is_(False), AcquisitionRecord.review_state.in_(("changes_requested", "none"))))
           ).scalars().all()
    for rid in ids:
        rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.id == rid).with_for_update(skip_locked=True).execution_options(populate_existing=True))).scalars().first()
        if rec is None:
            continue
        st, fixes = of._state(rec), of.fix_list(rec)
        cafe = await db.get(Cafe, rec.cafe_id)
        if cafe is None or rec.interest == "not_interested" or (rec.research or {}).get("onHold"):
            await db.commit()
            continue
        name, link, who = svc.display(cafe, rec)[0], of.owner_link(cafe, rec), rec.claimant_user_id
        if fixes:
            asked = max(f.get("at") or "" for f in fixes)
            due, founder = _due(asked, now)
            was = st.get("reminded") if (st.get("reminded") or {}).get("for") == asked else {"for": asked, "owner": 0, "founder": False}
            to_owner, to_founder = due > was["owner"] and bool(who and link), founder and not was["founder"]
            if not (to_owner or to_founder):
                await db.commit()
                continue
            of._put_state(rec, {**st, "reminded": {"for": asked, "owner": max(due, was["owner"]), "founder": was["founder"] or founder}})
            cid = cafe.id
            await db.commit()                                   # written down first: a crash must not mean a second message
            need = await still_needed(db, cafe, rec)
            if to_owner:
                await tell_owner(db, who, f"{name} is almost on KHEL-O", f"Still needed: {need}"[:300] + ". Tap to do it.", link, f"own-rem{due}-{rid}-{asked[:19]}")
                out["owner"] += 1
            if to_founder:
                await alert_admins(db, f"Call the owner: {name}", f"No reply for 4 days. {_opened(rec)}You asked for: {need}"[:400] + ("" if who else ". They never signed in, so only a call or WhatsApp reaches them."),
                                   f"/admin/acquisition/cafes/{cid}", dedupe=f"own-late-{rid}-{asked[:19]}")
                out["founder"] += 1
        elif rec.review_state == "none" and who and link and not st.get("submittedAt") and not st.get("reminded"):
            begun = svc.aware(rec.claimed_at) if rec.claimed_at else None
            if begun is None or not UNFINISHED_AFTER <= now - begun <= UNFINISHED_UNTIL:
                await db.commit()
                continue
            of._put_state(rec, {**st, "reminded": {"for": "unfinished"}})
            await db.commit()
            await tell_owner(db, who, f"Finish {name} on KHEL-O", "Your answers are saved. Tap to carry on where you left off.", link, f"own-unfinished-{rid}")
            out["unfinished"] += 1
        else:
            await db.commit()
    return out
