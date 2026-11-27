"""Second Valorant message: "did you send it to a friend?" (bell + plain email, once per person).

Goes only to people who were announced to (bell dedupe key valorant-announce:<uid>) and are
not signed up. JOB env: nudge-test (TO=a@x,b@y) | nudge | announce (the first mass send).
Run on prod through scripts/ops/prod_python.sh. Safe to re-run: nobody is sent to twice.
"""
import asyncio
import html
import os

from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.notification import Notification, NotificationType
from app.models.user import User
from app.services import community_mailer as cm
from app.services import valorant_announce as va

SUBJECT = "Did you get to send it to a friend?"
BELL_TITLE = "Did you send it to a friend?"
BELL_TEXT = ("Valorant 5v5, in person at XQZ Gaming Cafe, Hyderabad, on 5 Dec. Did you get to send it to a friend "
             "who plays? It takes ten seconds and helps a lot.")
LINK = "https://khel-o.com/challenge/valorant-5v5-xqz?utm_source=email&utm_medium=nudge&utm_campaign=valorant-email"


def lines(first):
    return [
        f"Hi {first or 'there'},",
        "Abdullah from KHEL-O again. Sorry for a second mail in one day.",
        "Earlier I asked if you could pass our Valorant 5v5 on to a friend who plays. It is in person at XQZ Gaming Cafe, "
        "Gachibowli, Hyderabad, on Saturday 5 December. Did you get a chance to send it to anyone?",
        f"If not, it takes ten seconds: forward this link, or drop it in a group where people game. {LINK}",
        "If you already did, thank you, that really helps. And if you want to play yourself, it is the same link.",
        "Questions? Reply here or message me on WhatsApp at +91 81421 28389.",
        "Abdullah",
        "P.S. If you'd rather not get mail like this, reply with the word stop and I won't send another.",
    ]


async def send_nudge_mail(to, first, ref):
    from app.config import settings
    from app.services.notification_service import NotificationService
    ls = lines(first)
    htm = "<div style='font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#222'>" + "".join(
        f"<p style='margin:0 0 14px'>{html.escape(l).replace(html.escape(LINK), f'<a href={chr(39)}{LINK}{chr(39)}>{html.escape(LINK)}</a>')}</p>"
        for l in ls) + "</div>"
    return await NotificationService().send_rich_email(
        to, SUBJECT, htm, "\n\n".join(ls), from_email=settings.COMMUNITY_EMAIL_FROM,
        reply_to=settings.COMMUNITY_EMAIL_REPLY_TO or None, unsubscribe_url="", ref=ref)


async def run_nudge(db):
    skip = await va._signed_up(db)
    announced = set((await db.execute(select(Notification.user_id).where(
        Notification.dedupe_key.like("valorant-announce:%")))).scalars().all())
    nudged = set((await db.execute(select(Notification.user_id).where(
        Notification.dedupe_key.like("valorant-nudge:%")))).scalars().all())
    mailable = {u.id: u for u in await cm.recipients(db)}
    users = (await db.execute(select(User).where(User.is_active.is_(True), User.deleted_at.is_(None)))).scalars().all()
    targets = [u for u in users if u.id in announced and u.id not in skip and u.id not in nudged]
    bells = emails = 0
    for u in targets:
        try:
            async with db.begin_nested():
                db.add(Notification(user_id=u.id, title=BELL_TITLE, message=BELL_TEXT, notification_type=NotificationType.SYSTEM,
                                    link="/challenge/valorant-5v5-xqz?utm_source=bell&utm_medium=nudge&utm_campaign=valorant-bell",
                                    dedupe_key=f"valorant-nudge:{u.id}"))
            await db.commit()
            bells += 1
        except Exception:
            await db.rollback()
            continue
        if u.id in mailable:
            first = u.full_name.split()[0] if u.full_name else None
            if await send_nudge_mail(u.email, first, "valorant-nudge"):
                emails += 1
            await asyncio.sleep(0.08)
    return {"bells": bells, "emails": emails}


async def ensure_campaign(db):
    from datetime import datetime, timedelta, timezone
    from app.models.marketing_campaign import MarketingCampaign
    if (await db.execute(select(MarketingCampaign).where(MarketingCampaign.slug == "valorant-email"))).scalar_one_or_none():
        return
    today = (datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)).date()
    db.add(MarketingCampaign(slug="valorant-email", name="Valorant 5v5 · announcement email", channel="other", paid=False,
                             landing_path="/challenge/valorant-5v5-xqz", utm_source="email", utm_medium="announce",
                             status="live", started_on=today))
    await db.commit()


async def main():
    from app.config import settings
    settings.COMMUNITY_EMAIL_REPLY_TO = "khelo.support@gmail.com"  # right inbox even before the config fix is deployed
    job = os.environ.get("JOB", "")
    async with AsyncSessionLocal() as db:
        if job == "nudge-test":
            for to in os.environ["TO"].split(","):
                print(to[:4], await send_nudge_mail(to, "Uzair", "valorant-nudge-test"))
        elif job == "nudge":
            print("nudge:", await run_nudge(db))
        elif job == "announce":
            await ensure_campaign(db)
            print("announce:", await va.send_all(db))
        else:
            print("unknown JOB")


asyncio.run(main())
