"""Post-booking nudge: ONE short, skippable question after a paid booking.

Rules: one question per booking, each question asked once per person (skipping
counts as asked, so nobody is nagged), order is the order below, nothing is asked
of someone who switched personalised recommendations off. Answers feed the
recommendations later and the café weekly report; they are voluntary and deleted
with the account.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.booking import Booking
from app.models.user import User, UserRole
from app.models.user_pref_answer import UserPrefAnswer
from app.services import tracking_consent_service
from app.services.conversion_report import PAID_BOOKING

ASK_WITHIN = timedelta(hours=48)  # the moment is right after booking, not a week later

# key, text, "single" | "multi", [(option key, label)]. Casual on purpose; the order is the rotation.
QUESTIONS: list[dict[str, Any]] = [
    {"key": "games", "text": "What are you playing? 🎮", "kind": "multi", "options": [
        ("valorant", "Valorant"), ("gta", "GTA"), ("fifa", "FIFA / EA FC"), ("cod", "Call of Duty"),
        ("cs2", "CS2"), ("fortnite", "Fortnite"), ("racing", "Racing games"), ("other", "Something else")]},
    {"key": "squad", "text": "Who's in the squad?", "kind": "single", "options": [
        ("solo", "Just me"), ("two", "Me + 1"), ("three_four", "3 or 4 of us"), ("five_plus", "5 or more")]},
    {"key": "food", "text": "Snack or chai while you play?", "kind": "multi", "options": [
        ("chai_coffee", "Chai / coffee"), ("snacks", "Snacks"), ("meals", "A proper meal"), ("cold_drinks", "Cold drinks"), ("nothing", "Nah, just play")]},
    {"key": "time", "text": "When do you usually play?", "kind": "multi", "options": [
        ("weekday_evenings", "Weekday evenings"), ("weekend_afternoons", "Weekend afternoons"),
        ("weekend_nights", "Weekend nights"), ("late_night", "Late night"), ("varies", "It varies")]},
    {"key": "length", "text": "How long's a usual session?", "kind": "single", "options": [
        ("one_hr", "About an hour"), ("two_hr", "2 hours"), ("three_four_hr", "3 to 4 hours"), ("all_day", "Basically all day")]},
]
BY_KEY = {q["key"]: q for q in QUESTIONS}


def public(q: dict[str, Any]) -> dict[str, Any]:
    return {"key": q["key"], "text": q["text"], "kind": q["kind"], "options": [{"key": k, "label": l} for k, l in q["options"]],
            "why": "So we can show you cafes that fit. Skip any time."}


async def next_question(db: AsyncSession, user: User, booking_id: uuid.UUID, now: datetime | None = None) -> dict[str, Any] | None:
    if user.role != UserRole.GAMER or await tracking_consent_service.is_opted_out(db, user.id):
        return None
    now = now or datetime.now(timezone.utc)
    b = (await db.execute(select(Booking).where(Booking.id == booking_id, Booking.gamer_id == user.id))).scalar_one_or_none()
    if b is None or b.status not in PAID_BOOKING:
        return None
    created = b.created_at if b.created_at.tzinfo else b.created_at.replace(tzinfo=timezone.utc)
    if now - created > ASK_WITHIN:
        return None
    rows = (await db.execute(select(UserPrefAnswer.question_key, UserPrefAnswer.booking_id).where(UserPrefAnswer.user_id == user.id))).all()
    if any(bid == booking_id for _, bid in rows):
        return None  # this booking already had its one question
    asked = {k for k, _ in rows}
    for q in QUESTIONS:
        if q["key"] not in asked:
            return public(q)
    return None


class NudgeError(Exception):
    pass


async def answer(db: AsyncSession, user: User, booking_id: uuid.UUID, question_key: str, picked: list[str] | None) -> None:
    """picked=None (or empty) is a skip."""
    q = BY_KEY.get(question_key)
    if q is None:
        raise NudgeError("unknown question")
    offered = await next_question(db, user, booking_id)
    if offered is None or offered["key"] != question_key:
        raise NudgeError("that question isn't being asked now")
    picked = list(dict.fromkeys(picked or []))
    valid = {k for k, _ in q["options"]}
    if any(p not in valid for p in picked) or (q["kind"] == "single" and len(picked) > 1):
        raise NudgeError("invalid answer")
    db.add(UserPrefAnswer(user_id=user.id, question_key=question_key, booking_id=booking_id, answer=picked, skipped=not picked))
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise NudgeError("already answered")


async def answers_for(db: AsyncSession, user_id: uuid.UUID) -> list[dict[str, Any]]:
    rows = (await db.execute(
        select(UserPrefAnswer).where(UserPrefAnswer.user_id == user_id, UserPrefAnswer.skipped.is_(False)).order_by(UserPrefAnswer.created_at)
    )).scalars().all()
    out = []
    for r in rows:
        q = BY_KEY.get(r.question_key)
        labels = dict(q["options"]) if q else {}
        out.append({"question": q["text"] if q else r.question_key, "key": r.question_key,
                    "answer": [labels.get(a, a) for a in r.answer], "at": r.created_at.isoformat()})
    return out
