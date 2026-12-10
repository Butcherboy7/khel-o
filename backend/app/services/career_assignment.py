"""The video step of the internship application.

When someone applies (and once for everyone who already did), they get a short plain letter from
the founder: read the guide, film a 60-90 second video, paste the Drive link on one page. The link
back to that page carries a signed token, so nobody needs to log in and nobody can guess another
person's page.

The letter is written like a letter from a person: no images, no buttons, no tracking, no
unsubscribe header (Gmail files those under Promotions). Same sender as the Valorant letters."""
from __future__ import annotations

import hashlib
import hmac
import html
import json
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from typing import Optional
from urllib.parse import urlparse

from app.config import settings
from app.core.logging import logger
from app.models.job_application import JobApplication

GUIDE_PATH = "/careers/KHELO-intern-guide.pdf"
REVIEW_KEYS = ("clarity", "confidence", "benefit", "natural", "language")  # each 1-5
REPLY_TO = "founder@khel-o.com,uzair042005@gmail.com"  # replies to the intern letter reach both inboxes
_NO_EMAIL =("example.com", "example", "test", "invalid")


def _sign(application_id: uuid.UUID) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), f"career-video:{application_id.hex}".encode(), hashlib.sha256).hexdigest()[:16]


def token_for(application_id: uuid.UUID) -> str:
    return f"v{application_id.hex}{_sign(application_id)}"


def id_from_token(token: str) -> Optional[uuid.UUID]:
    token = (token or "").strip().lower()
    if len(token) != 49 or not token.startswith("v"):
        return None
    try:
        aid = uuid.UUID(hex=token[1:33])
    except ValueError:
        return None
    return aid if hmac.compare_digest(token[33:], _sign(aid)) else None


def video_page(application_id: uuid.UUID) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/careers/video/{token_for(application_id)}"


def guide_url() -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}{GUIDE_PATH}"


def can_email(email: Optional[str]) -> bool:
    if not email or "@" not in email:
        return False
    domain = email.rsplit("@", 1)[-1].lower()
    return not any(domain == d or domain.endswith("." + d) for d in _NO_EMAIL)


def clean_video_url(raw: str) -> str:
    """Any https link: Google Drive, YouTube (unlisted), Loom, Dropbox. Added https when missing."""
    url = (raw or "").strip().split()[0] if (raw or "").strip() else ""
    if url and "://" not in url:
        url = "https://" + url
    parsed = urlparse(url)
    if parsed.scheme != "https" or "." not in (parsed.hostname or "") or len(url) > 400:
        raise ValueError("Please paste the full link to your video (it should start with https://).")
    return url


def deadline_in(hours: int = 48, start: Optional[datetime] = None) -> str:
    """A real clock time, in India time, so nobody has to count hours: 'Thursday 10 December, 5 PM'."""
    base = start or datetime.now(timezone.utc)
    if base.tzinfo is None:
        base = base.replace(tzinfo=timezone.utc)
    t = base.astimezone(ZoneInfo("Asia/Kolkata")) + timedelta(hours=hours)
    t = (t + timedelta(minutes=59)).replace(minute=0, second=0, microsecond=0)  # round up to the hour
    return f"{t.strftime('%A')} {t.day} {t.strftime('%B')}, {t.hour % 12 or 12} {'AM' if t.hour < 12 else 'PM'} IST"


def lines(first: str, role: str, deadline: str, earlier: bool, again: bool = False) -> list[str]:
    """One link only: the page below holds the guide and the brief. Fewer links keeps Gmail
    from filing the letter under Promotions."""
    page = "{PAGE}"
    opening = (f"Thank you for applying for the {role} role at KHEL-O. You applied a little while ago, and here is your next step."
               if earlier else
               f"Thank you for applying for the {role} role at KHEL-O. Your application is in, and you are through to the next step.")
    if again:
        opening = (f"Sending this again in plain text, because the first copy may have gone to Promotions or Spam. "
                   f"Thank you for applying for the {role} role at KHEL-O. You are through to the next step.")
    return [
        f"Hi {first},",
        opening,
        "The next step is a short video of you, about 60 to 90 seconds, filmed on your phone in one take. No script, no slides, no need to be perfect. We just want to see how you speak, how you approach it and how confident you are, so go with the flow.",
        "In the video, answer these three questions in your own words:\n- What is KHEL-O?\n- Why do gaming cafés need it?\n- What would you tell a café owner who says \"I am busy, why should I care?\"",
        "Everything you need is on this page: our 5-page guide, the full brief, and a box to paste your video link (upload the video to Google Drive and set it to \"Anyone with the link can view\"): " + page,
        f"Please send your video within 48 hours of applying, which means {deadline}. Two of us watch every video ourselves.",
        "Applications for this role close on 12 December, and we will not take any after that.",
        "If this email landed in Promotions or Spam, please move it to your Primary inbox so you do not miss our next message. You can also reply to it with any question.",
        "Any doubt at all, about KHEL-O, how it works or the video? Text me on WhatsApp at +91 81421 28389. I answer as soon as I can.",
        "Abdullah\nFounder, KHEL-O",
    ]


def render(app: JobApplication, *, earlier: bool = False, again: bool = False) -> tuple[str, str, str]:
    first = (app.name or "there").split()[0].title()
    deadline = f"by {deadline_in(48, getattr(app, 'created_at', None))}"
    page = video_page(app.id)
    parts = [ln.replace("{PAGE}", page) for ln in lines(first, app.role_title, deadline, earlier, again)]
    text = "\n\n".join(parts)
    paras = []
    for ln in parts:
        esc = html.escape(ln).replace("\n", "<br>")
        for url in (page,):
            esc = esc.replace(html.escape(url), f"<a href='{html.escape(url)}'>{html.escape(url)}</a>")
        if ln.startswith("- "):
            esc = "&bull; " + esc[2:]
            paras.append(f"<p style='margin:0 0 6px 14px'>{esc}</p>")
        else:
            paras.append(f"<p style='margin:0 0 14px'>{esc}</p>")
    body = "<div style='font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#222'>" + "".join(paras) + "</div>"
    return "Your next step for the KHEL-O internship (a short video)", body, text


async def send(app: JobApplication, *, earlier: bool = False, to: Optional[str] = None, test: bool = False, plain: bool = True, again: bool = False) -> bool:
    """One letter. `to` + `test` sends the real letter to someone else, marked [Test], recording nothing."""
    from app.services.notification_service import NotificationService
    target = (to or app.email or "").strip().lower()
    if not can_email(target):
        return False
    subject, body, text = render(app, earlier=earlier, again=again)
    return await NotificationService().send_rich_email(
        target, f"[Test] {subject}" if test else subject, "" if plain else body, text,
        from_email=settings.COMMUNITY_EMAIL_FROM, reply_to=REPLY_TO,
        unsubscribe_url="", ref="career-video-step")


async def send_and_record(db, app: JobApplication, *, earlier: bool = False) -> bool:
    """Once per application: the sent time is saved first-come, so a second run never repeats it."""
    if app.assignment_sent_at is not None:
        return False
    try:
        ok = await send(app, earlier=earlier)
    except Exception as e:  # never break the application over a letter
        logger.error("career_assignment_failed", error=str(e))
        return False
    if ok:
        app.assignment_sent_at = datetime.now(timezone.utc)
        await db.commit()
    return ok


LETTER_DELAY = timedelta(hours=1)


async def send_due(db) -> int:
    """Send the letter to everyone who applied at least an hour ago and has not had it yet."""
    from sqlalchemy import select
    cutoff = datetime.now(timezone.utc) - LETTER_DELAY
    rows = (await db.execute(
        select(JobApplication).where(
            JobApplication.assignment_sent_at.is_(None),
            JobApplication.created_at <= cutoff,
            JobApplication.status != "rejected",
        ).order_by(JobApplication.created_at)
    )).scalars().all()
    sent = 0
    for r in rows:
        if await send_and_record(db, r):
            sent += 1
    return sent


def review_total(raw: Optional[str]) -> Optional[int]:
    if not raw:
        return None
    try:
        d = json.loads(raw)
        vals = [int(d[k]) for k in REVIEW_KEYS if k in d]
    except (ValueError, TypeError):
        return None
    return sum(vals) if len(vals) == len(REVIEW_KEYS) else None


NUDGE_SUBJECT = "Your KHEL-O internship application was not finished"


def nudge_text(first: str, role: str, url: str) -> str:
    return "\n\n".join([
        f"Hi {first},",
        f"You started applying for the {role} role at KHEL-O, but the form was not submitted. If you still want it, it takes about 2 minutes: {url}",
        "As soon as you apply, you get the next step: a short video of you, 60 to 90 seconds, no script. Everything is explained on the page.",
        "If something stopped you (the form, the resume upload, anything), just reply to this email and tell us. We read every reply.",
        "Abdullah\nFounder, KHEL-O",
    ])


async def send_nudge(to: str, first: str, role: str, url: str) -> bool:
    from app.services.notification_service import NotificationService
    if not can_email(to):
        return False
    return await NotificationService().send_rich_email(
        to.strip().lower(), NUDGE_SUBJECT, "", nudge_text(first, role, url),
        from_email=settings.COMMUNITY_EMAIL_FROM, reply_to=REPLY_TO, unsubscribe_url="", ref="career-nudge")



FOUNDER_PHONE_TEXT = "+91 81421 28389"
FOUNDER_WA = "918142128389"
ALT_PHONE_TEXT = "+91 91001 90067"
DOUBTS_SUBJECT = "Any doubts about KHEL-O? Text me on WhatsApp"


def doubts_text(first: str) -> str:
    return "\n\n".join([
        f"Hi {first},",
        "If you have any doubt about KHEL-O, how it works, the internship, the video, or literally anything else, you can text me directly on WhatsApp: "
        f"{FOUNDER_PHONE_TEXT}",
        f"Tap to open the chat: https://wa.me/{FOUNDER_WA}",
        "Ask me anything. I will answer as soon as I can.",
        f"If I am slow to reply, you can also text Sathvik from our team: {ALT_PHONE_TEXT}",
        "Abdullah\nFounder, KHEL-O",
    ])


async def send_doubts(to: str, first: str) -> bool:
    from app.services.notification_service import NotificationService
    if not can_email(to):
        return False
    return await NotificationService().send_rich_email(
        to.strip().lower(), DOUBTS_SUBJECT, "", doubts_text(first),
        from_email=settings.COMMUNITY_EMAIL_FROM, reply_to=REPLY_TO, unsubscribe_url="", ref="career-doubts")


REMINDER_SUBJECT = "Please send your KHEL-O video within 48 hours"


def reminder_text(first: str, page: str, deadline: str) -> str:
    return "\n\n".join([
        f"Hi {first},",
        f"A quick note on your KHEL-O internship application. Please send your short video within the next 48 hours, by {deadline}.",
        'Film it on your phone, upload it to Google Drive, set it to "Anyone with the link can view", and paste the link on your page: ' + page,
        "There is no script to follow. We just want to see how you speak, how you approach it and how confident you are. Go with the flow, in your own words, 60 to 90 seconds.",
        "Not sure what to say? Your page has the three questions: what is KHEL-O, why do gaming cafés need it, and what would you tell a busy café owner. If you are stuck, just reply to this email.",
        "Abdullah\nFounder, KHEL-O",
    ])


async def send_reminder(app: JobApplication, deadline: str) -> bool:
    from app.services.notification_service import NotificationService
    if not can_email(app.email):
        return False
    return await NotificationService().send_rich_email(
        app.email.strip().lower(), REMINDER_SUBJECT, "", reminder_text((app.name or "there").split()[0].title(), video_page(app.id), deadline),
        from_email=settings.COMMUNITY_EMAIL_FROM, reply_to=REPLY_TO, unsubscribe_url="", ref="career-video-reminder")
