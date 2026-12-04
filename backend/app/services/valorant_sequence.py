"""The emails people get after they sign up for the Valorant 5v5 Challenge (and one for people who didn't finish).

Three letters, each sent at most once per person:
* format      : how the day and each match work, add a substitute, bring a +1 friend. To everyone registered.
* friend      : Thursday evening, before sign-ups close: what to sort out before the day, bring a friend. To everyone registered.
* unfinished  : "did something go wrong?" to people with an account who started but never registered.

They are written like a letter from a person (plain text first, one or two links, a real sign-off, no images), the
same way the earlier announcement was, because Gmail files that in the inbox instead of Promotions or Spam.
Nothing is sent without a person running scripts/send_valorant_sequence.py (dry run by default). The scheduled
"friend" letter also needs an explicit approval stored on the challenge.

Words: "challenge", "entry", "rewards". Never "tournament", "ticket" or "prize". Very simple English.
"""
from __future__ import annotations

import asyncio
import html
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.challenge import Challenge
from app.models.notification import Notification, NotificationType
from app.models.user import User
from app.services import challenge_followups
from app.services import challenge_teams as teams
from app.services import community_mailer as cm

logger = structlog.get_logger()
IST = timezone(timedelta(hours=5, minutes=30))
KINDS = ("format", "friend", "unfinished", "done", "bracket")
_GAP = 0.08
_NO_EMAIL = ("example.com", "example", "test", "invalid")

SUBJECTS = {
    "format": "Your Valorant 5v5 on 5 Dec: how the day works",
    "friend": "Bring a friend to XQZ on 5 Dec",
    "unfinished": "Did something go wrong with your sign-up?",
    "done": "Registrations are done: your bracket drops Friday at 4 PM",
    "bracket": "The bracket is live: your match time for Saturday at XQZ",
}


@dataclass
class Target:
    user_id: object
    email: str
    first: Optional[str]
    captain: bool = False
    has_sub: bool = True
    stage: str = "tap"  # unfinished only: pay | details | tap
    team: Optional[str] = None  # bracket only: the player's team
    mine: Optional[str] = None  # bracket only: the player's own match line
    schedule: Optional[list] = None  # bracket only: every match, in playing order


def _base() -> str:
    return settings.FRONTEND_URL.rstrip("/")


def _utm(path: str, kind: str) -> str:
    return f"{_base()}{path}?utm_source=email&utm_medium=sequence&utm_campaign=valorant-{kind}"


def _lines(kind: str, t: Target, ch_slug: str = "valorant-5v5-xqz") -> list[str]:
    name = t.first or "there"
    me = _utm(f"/challenge/{ch_slug}/me", kind)
    page = _utm(f"/challenge/{ch_slug}", kind)
    cafe = _utm("/cafe/xqz-hyderabad-gachibowli", kind)
    day = [
        "- 11:00 AM: arrive at XQZ and show your check-in QR at the desk. Check-in closes at 11:45 AM.",
        "- 12:00 PM: Quarterfinals. One game of Swift Play. The first team to win 5 rounds wins.",
        "- 1:00 PM: Semifinals. One game of Standard Competitive. The first team to win 13 rounds wins. At 12-12 you play on until one team leads by 2 rounds.",
        "- 2:15 PM: Final. One game, same rules as the semifinals.",
        "- 3:15 PM: rewards and photos.",
    ]
    rules = [
        "Before every match there is a coin toss. The team that wins the toss picks the map, and the other team picks its starting side (attack or defense).",
        "If both teams agree, the semifinals and final can be played as Swift Play instead. Standard Competitive is the default.",
        "Your own match time comes after the bracket is drawn on Friday, 4 Dec. I will email it to you.",
    ]
    sign = ["Abdullah", "KHEL-O"]
    stop = "P.S. If you would rather not get these, reply with the word stop and I won't send another."
    if kind == "format":
        extra = []
        if t.captain and not t.has_sub:
            extra.append(f"1. Add a substitute. If one of your five can't make it, your substitute plays, so you are never a player short. Open My entry and tap Add a substitute: {me}")
        elif t.captain:
            extra.append(f"1. Share the team link until all five players are in. You can check who has joined on My entry: {me}")
        else:
            extra.append("1. Ask your captain to add a substitute, so your team is never a player short.")
        extra.append(f"2. Bring a +1 friend. They can watch your matches and cheer, and play GTA 6 at XQZ while they wait. Their slot can be booked on KHEL-O: {cafe}")
        return [
            f"Hi {name},",
            "You are in for the KHEL-O Valorant 5v5 Challenge at XQZ Gaming Cafe, Gachibowli, on Saturday 5 December. "
            "This is exactly how the day works, so nothing is a surprise.",
            "The day:", *day,
            "How each match is played:", *[f"- {r}" for r in rules],
            "Two things to do now:", *extra,
            f"Everything is also on your entry page: {me}",
            "Any question, reply to this email or message me on WhatsApp at +91 81421 28389. See you at XQZ.",
            *sign, stop,
        ]
    if kind == "bracket":
        bracket = _utm(f"/challenge/{ch_slug}/bracket", kind)
        return [
            f"Hi {name},",
            "The bracket for the KHEL-O Valorant 5v5 Challenge at XQZ Gaming Cafe is live. Here it is, with every match time.",
            *([f"Your team: {t.team}."] if t.team else []),
            *([t.mine] if t.mine else []),
            "All matches (Saturday 5 Dec):",
            *[f"- {x}" for x in (t.schedule or [])],
            f"Open the live bracket on your phone (turn it sideways or zoom in to see the whole thing): {bracket}",
            f"Your own page, with your check-in QR: {me}",
            "Be at XQZ Gachibowli by 11:00 AM and show your QR at the desk. A team that is not seated 5 minutes after its match time loses the match. Times can move a little on the day, and the bracket page always shows the latest.",
            "Join the KHEL-O community on WhatsApp for live updates and special discounts: https://chat.whatsapp.com/FWVq1Iv7EgaDlyspNkS3ps",
            "Any question, reply to this email or message me on WhatsApp at +91 81421 28389.",
            *sign, stop,
        ]
    if kind == "done":
        return [
            f"Hi {name},",
            "Registrations for the KHEL-O Valorant 5v5 Challenge at XQZ Gaming Cafe are done. Every team spot is taken, so you are in.",
            f"The bracket drops on Friday, 4 Dec at 4 PM. It goes live on the challenge page, and your own match time shows on My entry: {me}",
            "The day is Saturday 5 Dec at XQZ Gachibowli. Be there by 11:00 AM and show your check-in QR at the desk. Check-in closes at 11:45 AM.",
            *([f"If one of your five can't make it, add a substitute on My entry so you are never a player short: {me}"] if t.captain and not t.has_sub else []),
            f"Follow the bracket and every update here: {page}",
            "Join the KHEL-O community on WhatsApp to stay updated and get special discounts: https://chat.whatsapp.com/FWVq1Iv7EgaDlyspNkS3ps",
            "Any question, reply to this email or message me on WhatsApp at +91 81421 28389.",
            *sign, stop,
        ]
    if kind == "friend":
        return [
            f"Hi {name},",
            "Sign-ups close tonight at 9 PM, and the bracket is drawn tomorrow. Here is what to sort out before Saturday.",
            "- Log in to your own Riot account and make sure it works. Riot may send a login code to your email, so keep your phone with you.",
            "- Nothing to bring but your phone and your Riot ID. We provide the gaming PCs, the mouse, the keyboard and the headset.",
            "- Reach XQZ by 11:00 AM. Teams that are not seated 5 minutes after their match time lose the match.",
            *([ "- Add a substitute on My entry if you have not. It takes one minute."] if t.captain and not t.has_sub else []),
            f"Bring a +1 friend. Saturday is a long day, and a friend can watch your matches and play GTA 6 at XQZ while they wait: {cafe}",
            f"Your entry, your QR and the rules are here: {me}",
            "Reply to this email if you need anything.",
            *sign, stop,
        ]
    # unfinished
    what = {
        "pay": "You got as far as the payment, and it did not finish.",
        "details": "You filled in your details, and the sign-up did not finish.",
        "tap": "You started signing up, and it did not finish.",
    }.get(t.stage, "You started signing up, and it did not finish.")
    return [
        f"Hi {name},",
        f"Abdullah from KHEL-O. You looked at the Valorant 5v5 Challenge at XQZ Gaming Cafe, Gachibowli (Saturday 5 December). {what}",
        "Did something go wrong, or is there something you wanted to ask? Reply to this email or message me on WhatsApp at +91 81421 28389. I read every message.",
        "In case it helps, this is how it works:",
        "- Teams of five play in person at XQZ. We provide the gaming PCs, so you only bring your phone and your Riot ID.",
        "- Every match is one game. Quarterfinals are Swift Play (first to 5 rounds). Semifinals and the final are Standard Competitive (first to 13 rounds).",
        "- No team? Sign up as a solo player and we will find you teammates.",
        f"Sign-ups close on Thursday 3 December at 9 PM: {page}",
        *sign, stop,
    ]


def _text(lines: list[str]) -> str:
    return "\n\n".join(lines)


_URL = re.compile(r"(https?://[^\s]+)")


def _html(lines: list[str]) -> str:
    """Plain on purpose: no images, no buttons, so it reads as a letter from a person."""
    out = []
    for line in lines:
        esc = html.escape(line)
        esc = _URL.sub(lambda m: f"<a href='{m.group(1)}'>{m.group(1)}</a>", esc)
        gap = "6px" if line.startswith(("- ", "1. ", "2. ")) else "14px"
        out.append(f"<p style='margin:0 0 {gap}'>{esc}</p>")
    return "<div style='font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#222'>" + "".join(out) + "</div>"


def render(kind: str, t: Target) -> tuple[str, str, str]:
    lines = _lines(kind, t)
    return SUBJECTS[kind], _html(lines), _text(lines)


def _can_email(email: Optional[str]) -> bool:
    if not email or "@" not in email:
        return False
    d = email.rsplit("@", 1)[-1].lower()
    return not any(d == x or d.endswith("." + x) for x in _NO_EMAIL)


async def _already(db: AsyncSession, kind: str) -> set:
    return set((await db.execute(select(Notification.user_id).where(
        Notification.dedupe_key.like(f"valorant-seq:{kind}:%")))).scalars().all())


def _clock(dt: Optional[datetime]) -> str:
    if dt is None:
        return "time to be announced"
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST).strftime("%I:%M %p").lstrip("0")


async def _bracket_info(db: AsyncSession, ch: Challenge):
    """Every match as a line, plus each team's own line ("Your first match is M3 ..."). Numbers follow playing order, byes get none."""
    from app.services import challenge_day as day
    rows = [m for m in await day.matches(db, ch.id) if not m.is_third_place]
    total = teams.rounds_of(rows)
    names = {e.id: e.name for e in await teams.team_entries(db, ch.id)}
    rows.sort(key=lambda m: (m.round, m.position))
    no, n = {}, 0
    for m in rows:
        if not m.bye:
            n += 1
            no[(m.round, m.position)] = n
    rname = lambda r: "Final" if r == total - 1 else "Semi-final" if r == total - 2 else "Quarter-final" if r == total - 3 else f"Round {r + 1}"

    def side(m, which):
        eid = m.entry_a_id if which == "a" else m.entry_b_id
        if eid is not None:
            return names.get(eid, "TBD")
        return f"winner of M{no[(m.round - 1, m.position * 2 + (0 if which == 'a' else 1))]}" if m.round > 0 and (m.round - 1, m.position * 2 + (0 if which == "a" else 1)) in no else "TBD"

    sched, first = [], {}
    for m in rows:
        if m.bye:
            continue
        sched.append(f"M{no[(m.round, m.position)]} · {_clock(m.starts_at)}{' · Lobby ' + m.lobby if m.lobby else ''} · {rname(m.round)}: {side(m, 'a')} vs {side(m, 'b')}")
        for eid in (m.entry_a_id, m.entry_b_id):
            if eid is not None and eid not in first:
                first[eid] = m
    mine = {}
    for eid, m in first.items():
        k = no[(m.round, m.position)]
        opp = side(m, "b") if m.entry_a_id == eid else side(m, "a")
        if m.round == 0:
            mine[eid] = f"Your first match is M{k} at {_clock(m.starts_at)}{', Lobby ' + m.lobby if m.lobby else ''}, against {opp}."
        else:
            mine[eid] = f"You have a bye in the first round. Your first match is M{k} at {_clock(m.starts_at)}{', Lobby ' + m.lobby if m.lobby else ''}, against {opp}."
    return sched, mine, names


async def audience(db: AsyncSession, ch: Challenge, kind: str) -> list[Target]:
    """Who would get this letter now. Skips anyone who already got it."""
    done = await _already(db, kind)
    out: list[Target] = []
    sched: list = []
    mine_by: dict = {}
    names: dict = {}
    if kind == "bracket":
        sched, mine_by, names = await _bracket_info(db, ch)
    if kind in ("format", "friend", "done", "bracket"):
        entries = {e.id: e for e in await teams.team_entries(db, ch.id) if e.status == "confirmed"}
        everyone = await teams.players(db, ch.id)
        subs_in = {p.entry_id for p in everyone if p.role == "sub" and p.status == "active"}
        seen = set()
        for p in everyone:
            if p.status != "active" or p.user_id is None or p.entry_id not in entries or p.user_id in done or p.user_id in seen:
                continue
            u = await db.get(User, p.user_id)
            if u is None or not u.is_active or not _can_email(u.email):
                continue
            seen.add(p.user_id)
            out.append(Target(u.id, (u.email or "").strip().lower(), (u.full_name or "").split()[0] if u.full_name else None,
                              captain=(p.role == "captain"), has_sub=(p.entry_id in subs_in),
                              team=names.get(p.entry_id), mine=mine_by.get(p.entry_id), schedule=sched))
        # Solo players not yet on a team still get the format letter: they are registered.
        for p in everyone:
            if p.status == "active" and p.user_id is not None and p.entry_id is None and p.user_id not in done and p.user_id not in seen:
                u = await db.get(User, p.user_id)
                if u and u.is_active and _can_email(u.email):
                    seen.add(p.user_id)
                    out.append(Target(u.id, (u.email or "").strip().lower(), (u.full_name or "").split()[0] if u.full_name else None,
                                      captain=False, has_sub=True))
        return out
    people, _ = await challenge_followups.people(db, ch)
    ok = {u.id for u in await cm.recipients(db)}
    for r in people:
        uid = r["userId"]
        from uuid import UUID
        if UUID(uid) in done or UUID(uid) not in ok or not _can_email(r["email"]):
            continue
        stage = "pay" if r["step"].startswith(("Opened payment", "Started paying")) else "details" if r["step"].startswith("Filled") else "tap"
        out.append(Target(UUID(uid), r["email"].strip().lower(), (r["name"] or "").split()[0] if r["name"] else None, stage=stage))
    return out


async def _send(t: Target, kind: str, *, test: bool = False) -> bool:
    from app.services.notification_service import NotificationService
    subject, body, text = render(kind, t)
    return await NotificationService().send_rich_email(
        t.email, f"[Test] {subject}" if test else subject, body, text,
        from_email=settings.COMMUNITY_EMAIL_FROM, reply_to=settings.COMMUNITY_EMAIL_REPLY_TO or None,
        unsubscribe_url="", ref=f"valorant-seq-{kind}")


async def send_test(kind: str, to: str, *, first: str = "Uzair", captain: bool = True, stage: str = "pay") -> bool:
    """Exactly the real letter, to one address, marked [Test]. Nobody else, nothing recorded."""
    return await _send(Target(None, to, first, captain=captain, has_sub=False, stage=stage), kind, test=True)


async def send_all(db: AsyncSession, ch: Challenge, kind: str, *, limit: Optional[int] = None, skip: frozenset = frozenset()) -> dict:
    sent = failed = 0
    for t in await audience(db, ch, kind):
        if t.email in skip:  # our own test accounts
            continue
        if limit is not None and sent >= limit:
            break
        try:
            async with db.begin_nested():  # recorded first: a second run can never send it twice
                db.add(Notification(
                    user_id=t.user_id, title=SUBJECTS[kind][:200],
                    message=("The bracket is live. Open it to see your match time." if kind == "bracket" else
                             "Registrations are done. Your bracket drops Friday, 4 Dec at 4 PM." if kind == "done" else
                             "Your Valorant 5v5 entry: how the day works." if kind == "format" else
                             "Bring a friend to XQZ on 5 Dec." if kind == "friend" else "Need help finishing your sign-up?"),
                    notification_type=NotificationType.SYSTEM, link=f"/challenge/{ch.slug}/me" if kind != "unfinished" else f"/challenge/{ch.slug}",
                    dedupe_key=f"valorant-seq:{kind}:{t.user_id}"))
            await db.commit()
        except Exception as exc:  # a clash means they already got it
            await db.rollback()
            logger.warning("valorant_seq_skipped", kind=kind, error=str(exc)[:120])
            continue
        if await _send(t, kind):
            sent += 1
        else:
            failed += 1
            row = (await db.execute(select(Notification).where(Notification.dedupe_key == f"valorant-seq:{kind}:{t.user_id}"))).scalar_one_or_none()
            if row is not None:  # take the record back so the next run tries again
                await db.delete(row)
                await db.commit()
        await asyncio.sleep(_GAP)
    logger.info("valorant_seq_done", kind=kind, sent=sent, failed=failed)
    return {"sent": sent, "failed": failed}


def due(ch: Challenge, kind: str, at: Optional[datetime] = None) -> bool:
    """The scheduled letter: 'friend' goes out on Thursday 6 PM IST, after approval, before the first match."""
    at = at or teams.now()
    first = teams._aware(ch.starts_at)
    if first is None or at >= first:
        return False
    if kind == "friend":
        day0 = first.astimezone(IST).date()
        when = datetime.combine(day0 - timedelta(days=2), datetime.min.time(), IST).replace(hour=18)
        return at >= when
    return False


async def run_scheduled(db: AsyncSession, ch: Challenge, *, at: Optional[datetime] = None) -> int:
    """Called by the reminder cron. Sends only what a person approved (script --approve)."""
    approved = set(((ch.plan_config or {}).get("team") or {}).get("sequenceApproved") or [])
    n = 0
    for kind in ("friend",):
        if kind in approved and due(ch, kind, at):
            n += (await send_all(db, ch, kind))["sent"]
    return n
