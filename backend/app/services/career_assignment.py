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
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlparse

from app.config import settings
from app.core.logging import logger
from app.models.job_application import JobApplication

GUIDE_PATH = "/careers/KHELO-intern-guide.pdf"
REVIEW_KEYS = ("clarity", "confidence", "benefit", "natural", "language")  # each 1-5
_NO_EMAIL = ("example.com", "example", "test", "invalid")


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


def lines(first: str, role: str, deadline: str, earlier: bool) -> list[str]:
    guide, page = guide_url(), "{PAGE}"
    opening = (f"Thank you for applying for the {role} role at KHEL-O. You applied a little while ago, and here is your next step."
               if earlier else
               f"Thank you for applying for the {role} role at KHEL-O. Your application is in, and you are through to the next step.")
    return [
        f"Hi {first},",
        opening,
        f"The next step is a short video of you. Please read our 5-page guide first. It explains what KHEL-O is, what an intern does every day, and what 200 calls a week looks like: {guide}",
        "About the video:",
        "- 60 to 90 seconds, filmed on your phone, in one take.",
        "- No script, no slides, no editing. We want to hear how you talk.",
        "- Hindi or English, whichever you speak best.",
        "- Say these three things in your own words: (1) What is KHEL-O? (2) Why do gaming cafés need it? (3) A café owner says \"I am busy, why should I care?\" What do you tell them?",
        "Before you film, open khel-o.com on your phone and look at a café page. Mention one thing you saw.",
        "Upload the video to Google Drive and set it to \"Anyone with the link can view\", then paste the link on this page: " + page,
        f"Please send it {deadline}. Two of us watch every video ourselves.",
        "If anything is unclear, just reply to this email.",
        "Abdullah\nFounder, KHEL-O",
    ]


def render(app: JobApplication, *, earlier: bool = False) -> tuple[str, str, str]:
    first = (app.name or "there").split()[0].title()
    deadline = "in the next 3 days" if earlier else "within 48 hours"
    page = video_page(app.id)
    parts = [ln.replace("{PAGE}", page) for ln in lines(first, app.role_title, deadline, earlier)]
    text = "\n\n".join(parts)
    paras = []
    for ln in parts:
        esc = html.escape(ln).replace("\n", "<br>")
        for url in (guide_url(), page):
            esc = esc.replace(html.escape(url), f"<a href='{html.escape(url)}'>{html.escape(url)}</a>")
        if ln.startswith("- "):
            esc = "&bull; " + esc[2:]
            paras.append(f"<p style='margin:0 0 6px 14px'>{esc}</p>")
        else:
            paras.append(f"<p style='margin:0 0 14px'>{esc}</p>")
    body = "<div style='font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#222'>" + "".join(paras) + "</div>"
    return "Your next step for the KHEL-O internship (a short video)", body, text


async def send(app: JobApplication, *, earlier: bool = False, to: Optional[str] = None, test: bool = False) -> bool:
    """One letter. `to` + `test` sends the real letter to someone else, marked [Test], recording nothing."""
    from app.services.notification_service import NotificationService
    target = (to or app.email or "").strip().lower()
    if not can_email(target):
        return False
    subject, body, text = render(app, earlier=earlier)
    return await NotificationService().send_rich_email(
        target, f"[Test] {subject}" if test else subject, body, text,
        from_email=settings.COMMUNITY_EMAIL_FROM, reply_to=settings.COMMUNITY_EMAIL_REPLY_TO or None,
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


def review_total(raw: Optional[str]) -> Optional[int]:
    if not raw:
        return None
    try:
        d = json.loads(raw)
        vals = [int(d[k]) for k in REVIEW_KEYS if k in d]
    except (ValueError, TypeError):
        return None
    return sum(vals) if len(vals) == len(REVIEW_KEYS) else None
