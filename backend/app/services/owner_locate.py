"""Work out where a café is from a Google Maps link or the phone's GPS, so the owner never types city / area / pincode.

Only the link or the coordinates leave the server (to Google to follow a short link, and to OpenStreetMap's public
reverse geocoder). Nothing about the person is sent. Every failure returns what we did find; the form then asks.
"""
from __future__ import annotations

import re
from typing import Optional
from urllib.parse import unquote, urlparse, parse_qs

import httpx

from app.core.exceptions import ValidationException

MAPS_HOSTS = ("google.com", "google.co.in", "goo.gl", "g.co", "maps.app.goo.gl", "share.google")
UA = "khelo-onboarding/1.0 (place lookup for café owners)"


def _host_ok(url: str) -> bool:
    h = (urlparse(url).hostname or "").lower()
    return any(h == d or h.endswith("." + d) for d in MAPS_HOSTS)


def _coords(url: str) -> Optional[tuple[float, float]]:
    for pat in (r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)", r"@(-?\d+\.\d+),(-?\d+\.\d+)"):
        m = re.search(pat, url)
        if m:
            return float(m.group(1)), float(m.group(2))
    q = parse_qs(urlparse(url).query)
    for key in ("q", "ll", "query", "destination"):
        for v in q.get(key, []):
            m = re.fullmatch(r"\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*", v)
            if m:
                return float(m.group(1)), float(m.group(2))
    return None


def _place_name(url: str) -> Optional[str]:
    m = re.search(r"/maps/place/([^/@?]+)", url)
    if m:
        name = unquote(m.group(1).replace("+", " ")).strip()
        return name[:255] or None
    q = parse_qs(urlparse(url).query).get("q", [""])[0]
    if q and not re.fullmatch(r"[-\d.,\s]+", q):
        return q.strip()[:255] or None
    return None


async def _follow(client: httpx.AsyncClient, url: str) -> str:
    """Follow redirects by hand, and only through Google hosts (a short link is a redirect to the long one)."""
    for _ in range(6):
        if not _host_ok(url):
            break
        r = await client.get(url, follow_redirects=False)
        loc = r.headers.get("location")
        if r.status_code in (301, 302, 303, 307, 308) and loc:
            url = str(httpx.URL(url).join(loc))
            continue
        break
    return url


async def _reverse(client: httpx.AsyncClient, lat: float, lng: float) -> dict:
    r = await client.get("https://nominatim.openstreetmap.org/reverse",
                         params={"format": "jsonv2", "lat": lat, "lon": lng, "zoom": 18, "addressdetails": 1, "accept-language": "en"},
                         headers={"User-Agent": UA})
    r.raise_for_status()
    a = (r.json() or {}).get("address") or {}
    city = a.get("city") or a.get("town") or a.get("municipality") or a.get("state_district") or a.get("county") or a.get("village")
    area = a.get("suburb") or a.get("neighbourhood") or a.get("city_district") or a.get("quarter") or a.get("residential") or a.get("hamlet")
    road = ", ".join(x for x in (a.get("house_number"), a.get("road")) if x)
    pin = re.sub(r"\D", "", a.get("postcode") or "")
    return {"city": (city or "").replace(" District", "").strip() or None, "area": area, "address": road or None,
            "pincode": pin if re.fullmatch(r"[1-9]\d{5}", pin) else None, "state": a.get("state")}


async def locate(maps_url: Optional[str], lat: Optional[float], lng: Optional[float]) -> dict:
    name: Optional[str] = None
    final = None
    async with httpx.AsyncClient(timeout=7) as client:
        if maps_url:
            url = maps_url.strip()
            if not url.lower().startswith("http"):
                url = "https://" + url
            if not _host_ok(url):
                raise ValidationException(message="That isn't a Google Maps link. On Google Maps: open your café, tap Share, then Copy link.", error_code="LINK_INVALID")
            try:
                final = await _follow(client, url)
            except httpx.HTTPError:
                final = url
            name = _place_name(final)
            pt = _coords(final)
            if pt:
                lat, lng = pt
        out: dict = {"name": name, "lat": lat, "lng": lng, "mapsUrl": final if final and _host_ok(final) else (maps_url or None),
                     "city": None, "area": None, "pincode": None, "address": None}
        if lat is not None and lng is not None and -90 <= lat <= 90 and -180 <= lng <= 180:
            if not maps_url:
                out["mapsUrl"] = f"https://www.google.com/maps?q={lat:.6f},{lng:.6f}"
            try:
                out.update({k: v for k, v in (await _reverse(client, lat, lng)).items() if v})
            except (httpx.HTTPError, ValueError):
                pass
    out["found"] = bool(out["city"])
    return out
