"""Admin watcher: buzzes every admin phone about things nobody is told about otherwise.

Run every 10 minutes by host cron on the production box (deploy/cron/khelo-admin-watch):

    docker exec -e PYTHONPATH=/app khel_o_backend python scripts/admin_watch_alerts.py

  * A page that crossed 100 / 250 / 500 / 1000 views today (IST).
  * After 9 pm IST, once a day: what the interns did today and the top leaks (admin_priorities).
  * Someone who started paying 20+ minutes ago and has not paid: a booking, a GTA 6 slot,
    or a tournament sign-up. First name only, so a lock screen shows no private details.

Each alert is sent once (dedupe key). Production only; --dry-run prints instead of sending.
"""
import argparse
import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from app.config import settings
from app.database import AsyncSessionLocal
from app.models.analytics_event import AnalyticsEvent
from app.models.booking import Booking, BookingStatus
from app.models.cafe import Cafe
from app.models.challenge import Challenge, ChallengePayment
from app.models.drop import Drop, DropReservation
from app.models.user import User
from app.services.admin_alerts import alert_admins

MILESTONES = (100, 250, 500, 1000, 2500, 5000)
IST = timezone(timedelta(hours=5, minutes=30))
MIN_AGE = timedelta(minutes=20)
MAX_AGE = timedelta(hours=6)


def first_name(u: User | None) -> str:
    return ((u.full_name if u else "") or "Someone").split(" ")[0]


async def send(db, dry: bool, title: str, body: str, url: str, key: str) -> int:
    if dry:
        print("WOULD SEND:", title, "|", body, "|", key, flush=True)
        return 1
    return 1 if await alert_admins(db, title, body, url, dedupe=key) else 0


async def page_milestones(db, dry: bool) -> int:
    now = datetime.now(IST)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    path = AnalyticsEvent.event_metadata["path"].as_string()
    rows = (await db.execute(
        select(path, func.count(func.distinct(AnalyticsEvent.session_id)))
        .where(AnalyticsEvent.event_type == "page_view", AnalyticsEvent.created_at >= start)
        .group_by(path)
        .having(func.count(func.distinct(AnalyticsEvent.session_id)) >= MILESTONES[0])
    )).all()
    sent = 0
    for p, n in rows:
        if not p or p.startswith("/admin"):
            continue
        hit = max(m for m in MILESTONES if n >= m)
        sent += await send(db, dry, f"{hit}+ people viewed a page today", f"{p} has {n} visitors so far today.",
                           "/admin/analytics/traffic", f"views:{now:%Y%m%d}:{hit}:{p}")
    return sent


async def unpaid(db, dry: bool) -> int:
    now = datetime.now(timezone.utc)
    old, young = now - MAX_AGE, now - MIN_AGE
    sent = 0

    bookings = (await db.execute(
        select(Booking, User, Cafe).join(User, User.id == Booking.gamer_id).join(Cafe, Cafe.id == Booking.cafe_id)
        .where(Booking.status == BookingStatus.PENDING_PAYMENT, Booking.created_at <= young, Booking.created_at >= old)
    )).all()
    for b, u, c in bookings:
        sent += await send(db, dry, "Started a booking, didn't pay",
                           f"{first_name(u)} began booking {c.name} (Rs {int(b.total_amount)}) and hasn't paid. Worth a follow-up.",
                           "/admin/users", f"unpaid-booking:{b.id}")

    res = (await db.execute(
        select(DropReservation, User, Drop).join(User, User.id == DropReservation.user_id).join(Drop, Drop.id == DropReservation.drop_id)
        .where(DropReservation.status.in_(("pending_payment", "expired")), DropReservation.paid_at.is_(None),
               DropReservation.created_at <= young, DropReservation.created_at >= old)
    )).all()
    for r, u, d in res:
        sent += await send(db, dry, "Picked a slot, didn't pay",
                           f"{first_name(u)} picked a {d.game} slot (Rs {int(r.deposit_amount)}) and hasn't paid.",
                           "/admin/gta6-requests", f"unpaid-slot:{r.id}")

    pays = (await db.execute(
        select(ChallengePayment, User, Challenge).join(User, User.id == ChallengePayment.user_id).join(Challenge, Challenge.id == ChallengePayment.challenge_id)
        .where(ChallengePayment.status.in_(("created", "expired")), ChallengePayment.created_at <= young, ChallengePayment.created_at >= old)
    )).all()
    for p, u, ch in pays:
        sent += await send(db, dry, "Tournament sign-up, not paid",
                           f"{first_name(u)} started signing up for {ch.title} (Rs {int(p.amount)}) and hasn't paid. Ask them why.",
                           "/admin/challenges", f"unpaid-challenge:{p.id}")
    return sent


async def daily_digest(db, dry: bool, force: bool = False) -> int:
    """Once a day after 9 pm IST: what the interns did today, and the top leaks to fix tomorrow."""
    now = datetime.now(IST)
    if now.hour < 21 and not force:
        return 0
    from sqlalchemy import text
    from app.services.admin_priorities import priorities
    start = now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    rows = (await db.execute(text(
        "select l.kind, count(*) from lead_call_logs l join user_roles r on r.user_id=l.admin_id and r.role::text in ('intern','INTERN') "
        "join acquisition_records a on a.cafe_id=l.cafe_id and not a.is_practice where l.created_at >= :s group by l.kind"), {"s": start})).all()
    k = dict(rows)
    calls = sum(v for kk, v in k.items() if kk not in ("note", "stage_change", "submitted", "review"))
    intern = (f"Interns: {calls} calls, {k.get('interested', 0)} interested, {k.get('not_interested', 0)} not interested, "
              f"{k.get('submitted', 0)} sent for approval." if calls or k else "Interns: no calls logged today.")
    top = [p for p in await priorities(db) if p["level"] in ("now", "today")][:3]
    fix = " Fix first: " + "; ".join(f"{p['title']} ({p['count']})" for p in top) + "." if top else ""
    return await send(db, dry, "Today at KHEL-O", intern + fix, "/admin", f"digest:{now:%Y%m%d}")


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--digest-now", action="store_true")
    args = parser.parse_args()
    if settings.ENVIRONMENT != "production" and not args.dry_run:
        print(f"refusing to alert in {settings.ENVIRONMENT!r}; use --dry-run", flush=True)
        return
    async with AsyncSessionLocal() as db:
        a = await page_milestones(db, args.dry_run)
        b = await unpaid(db, args.dry_run)
        try:
            c = await daily_digest(db, args.dry_run, args.digest_now)
        except Exception as e:  # noqa: BLE001
            print(f"digest failed: {e}", flush=True)
            c = 0
    if a or b or c or args.dry_run:
        print(f"{datetime.now(timezone.utc).isoformat()} admin alerts: views={a} unpaid={b}", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
