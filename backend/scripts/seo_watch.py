"""Never miss the next GTA 6: tells admins when a game starts trending, and tells search engines about new pages.

Run by host cron on the production box (deploy/cron/khelo-seo-watch):

    docker exec -e PYTHONPATH=/app khel_o_backend python scripts/seo_watch.py            # hourly: trends + calendar
    docker exec -e PYTHONPATH=/app khel_o_backend python scripts/seo_watch.py --index    # daily: also IndexNow

  * Reads Google Trends' public "trending now in India" feed and alerts once per topic when it is about games.
  * Warns 30, 14 and 3 days before each date in app/core/moments.py.
  * --index: sends pages changed in the last two days to IndexNow (Bing, which Copilot and ChatGPT search use).
    Google has no such door for normal pages: it finds them through the sitemap and links.

Production only; --dry-run prints instead of sending.
"""
import argparse
import asyncio
import json
import re
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone

from app.config import settings
from app.core.moments import MOMENTS, TREND_WORDS, WARN_DAYS

FEED = "https://trends.google.com/trending/rss?geo=IN"
HOST = "khel-o.com"
KEY = "9a719b35303ed3675454ab6a05294b35"  # public by design: served at /<KEY>.txt
UA = {"User-Agent": "Mozilla/5.0 (compatible; seo-watch/1.0)"}
IST = timezone(timedelta(hours=5, minutes=30))
_WORDS = re.compile(r"\b(" + "|".join(re.escape(w) for w in TREND_WORDS) + r")\b", re.I)


def get(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        return r.read()


def gaming_trends(xml: bytes) -> list[tuple[str, str]]:
    """[(topic, searches)] for trending topics that are about games. The topic itself must match: news headlines
    under a cricket topic often mention "gaming" and would alert every hour."""
    out = []
    for item in ET.fromstring(xml).iter("item"):
        title = (item.findtext("title") or "").strip()
        if title and _WORDS.search(title):
            out.append((title, (item.findtext("{https://trends.google.com/trending/rss}approx_traffic") or "?").strip()))
    return out


def due_moments(today: date) -> list[tuple[str, int, str, str]]:
    """Moments whose next warning is due. A missed run still warns, because the window (not the exact day) counts."""
    out = []
    for key, day, what, todo in MOMENTS:
        left = (day - today).days
        stage = min((d for d in WARN_DAYS if left <= d), default=None)
        if left >= 0 and stage is not None:
            out.append((f"moment:{key}:{stage}", left, what, todo))
    return out


def changed_urls(sitemap: bytes, since: date) -> list[str]:
    ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
    urls = []
    for u in ET.fromstring(sitemap).iter(f"{ns}url"):
        mod = (u.findtext(f"{ns}lastmod") or "")[:10]
        if mod and mod >= since.isoformat():
            urls.append(u.findtext(f"{ns}loc") or "")
    return [u for u in urls if u]


def submit(urls: list[str]) -> int:
    body = json.dumps({"host": HOST, "key": KEY, "keyLocation": f"https://{HOST}/{KEY}.txt", "urlList": urls[:10000]}).encode()
    # bing.com directly: api.indexnow.org answered 422 for this host.
    req = urllib.request.Request("https://www.bing.com/indexnow", data=body, method="POST",
                                 headers={**UA, "Content-Type": "application/json; charset=utf-8"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status


async def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--index", action="store_true")
    a = p.parse_args()
    if settings.ENVIRONMENT != "production" and not a.dry_run:
        print(f"refusing to run in {settings.ENVIRONMENT!r}; use --dry-run", flush=True)
        return
    today = datetime.now(IST).date()
    alerts = [(f"{left} days to go: {what}" if left else f"Today: {what}", todo, "/admin", key) for key, left, what, todo in due_moments(today)]
    try:
        for topic, searches in gaming_trends(get(FEED)):
            alerts.append((f"Trending in India: {topic}", f"{searches} searches. Can people play it at our cafés? Post about it and check we have a page.",
                           "/admin", f"trend:{today:%Y%W}:{topic.lower()}"[:128]))
    except Exception as e:  # noqa: BLE001  a feed hiccup must not stop the calendar
        print(f"trends feed failed: {e}", flush=True)
    if a.dry_run:
        for x in alerts:
            print("WOULD SEND:", x, flush=True)
    elif alerts:
        from app.database import AsyncSessionLocal
        from app.services.admin_alerts import alert_admins
        async with AsyncSessionLocal() as db:
            for title, body, url, key in alerts:
                await alert_admins(db, title, body, url, dedupe=key)
    if a.index:
        urls = changed_urls(get(f"https://{HOST}/sitemap.xml"), today - timedelta(days=2))
        print(f"{'would submit' if a.dry_run else 'submitting'} {len(urls)} changed URLs", flush=True)
        if urls and not a.dry_run:
            print(f"IndexNow: {submit(urls)}", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
