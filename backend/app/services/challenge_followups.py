"""Who tapped Sign up or started paying for a team challenge but never registered.

Used by the admin desk (the follow-up list) and by the reminder emails.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.challenge import Challenge, ChallengePayment, ChallengePlayer
from app.models.user import User


async def people(db: AsyncSession, ch: Challenge) -> tuple[list[dict], int]:
    """(people with an account, how many tapped Sign up without one). Newest first."""
    from app.models.analytics_event import AnalyticsEvent

    paid_users = set((await db.execute(
        select(ChallengePayment.user_id).where(ChallengePayment.challenge_id == ch.id, ChallengePayment.status == "paid")
    )).scalars().all())
    # A teammate who joined with the captain's link doesn't pay, so being on a team also counts as done.
    paid_users |= set((await db.execute(
        select(ChallengePlayer.user_id).where(ChallengePlayer.challenge_id == ch.id, ChallengePlayer.user_id.is_not(None),
                                              ChallengePlayer.status.in_(("active", "waitlist")))
    )).scalars().all())
    rows: dict = {}

    def put(uid, step, at, amount=None, phone=None):
        if uid is None or uid in paid_users:
            return
        cur = rows.get(uid)
        if cur is None:
            rows[uid] = {"userId": uid, "step": step, "at": at, "amount": amount, "formPhone": phone}
            return
        if at > cur["at"]:
            cur["step"], cur["at"] = step, at
        cur["amount"] = cur["amount"] or amount
        cur["formPhone"] = cur["formPhone"] or phone

    pays = (await db.execute(
        select(ChallengePayment).where(ChallengePayment.challenge_id == ch.id, ChallengePayment.status.in_(("created", "expired", "failed")))
    )).scalars().all()
    for p in pays:
        form_phone = ((p.form or {}).get("player") or {}).get("phone")
        put(p.user_id, "Started paying, didn't pay", p.created_at, int(p.amount), form_phone)

    steps = {"challenge_signup_started": "Tapped Sign up", "challenge_details_done": "Filled details, didn't pay",
             "challenge_pay_started": "Opened payment, didn't pay"}
    ev = (await db.execute(
        select(AnalyticsEvent.user_id, AnalyticsEvent.session_id, AnalyticsEvent.created_at, AnalyticsEvent.event_metadata)
        .where(AnalyticsEvent.event_type == "ui_action", AnalyticsEvent.created_at >= ch.created_at,
               AnalyticsEvent.event_metadata["challenge"].as_string() == ch.slug,
               AnalyticsEvent.event_metadata["action"].as_string().in_(tuple(steps)))
    )).all()
    anon_sessions = set()
    for uid, sid, at, meta in ev:
        if uid is None:
            anon_sessions.add(sid)
            continue
        put(uid, steps.get((meta or {}).get("action"), "Tapped Sign up"), at)

    users = {}
    if rows:
        users = {u.id: u for u in (await db.execute(select(User).where(User.id.in_(list(rows))))).scalars().all()}
    out = []
    marks = (ch.plan_config or {}).get("followContacts") or {}
    for uid, r in rows.items():
        u = users.get(uid)
        if u is None or not u.is_active:
            continue
        out.append({
            "userId": str(uid),
            "name": u.full_name, "phone": r["formPhone"] or u.phone_number, "email": u.email,
            "step": r["step"], "at": r["at"].isoformat(), "amount": r["amount"],
        })
    out.sort(key=lambda x: x["at"], reverse=True)
    return out, len(anon_sessions)


