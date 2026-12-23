from datetime import date

from scripts.seo_watch import changed_urls, due_moments, gaming_trends

FEED = b"""<rss xmlns:ht="https://trends.google.com/trending/rss"><channel>
<item><title>gta 6 online</title><ht:approx_traffic>50000+</ht:approx_traffic></item>
<item><title>ben stokes</title><ht:approx_traffic>100+</ht:approx_traffic></item>
<item><title>steamed momos</title><ht:approx_traffic>200+</ht:approx_traffic></item></channel></rss>"""


def test_only_gaming_topics_alert():
    assert gaming_trends(FEED) == [("gta 6 online", "50000+")]


def test_reminders_at_30_14_and_3_days():
    keys = lambda d: {k for k, *_ in due_moments(d) if "god-of-war" in k}
    assert keys(date(2027, 1, 10)) == set()
    assert keys(date(2027, 1, 20)) == {"moment:god-of-war-laufey:30"}
    assert keys(date(2027, 2, 5)) == {"moment:god-of-war-laufey:14"}
    assert keys(date(2027, 2, 16)) == {"moment:god-of-war-laufey:3"}
    assert keys(date(2027, 2, 17)) == set()


def test_changed_urls_reads_lastmod():
    xml = b"""<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://x/a</loc><lastmod>2026-12-24T01:00:00Z</lastmod></url>
<url><loc>https://x/b</loc><lastmod>2026-12-01</lastmod></url><url><loc>https://x/c</loc></url></urlset>"""
    assert changed_urls(xml, date(2026, 12, 22)) == ["https://x/a"]
