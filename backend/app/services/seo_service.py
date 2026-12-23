"""Programmatic SEO: which /cafes/<city>/<facet> pages exist, and which of
them deserve to be indexed.

Every page is built only from real café data (tiers, specs, games, prices,
hours). The eligibility rules are the guardrail against thin or duplicate
pages:

  * 0 matching cafés   -> the page does not exist (404)
  * 1 matching café    -> rendered for users, `noindex` (too thin to rank on)
  * all cafés in city  -> rendered, `noindex`, canonical to the city page
                          (it would be a duplicate of it)
  * same cafés as another  -> `noindex`, canonical to the one kept: per
    page in the city           identical café set only the most specific
                               page survives (activity > game > gpu >
                               price; lowest price cap first)
  * otherwise (>= 2, a real subset) -> indexable, in the sitemap, linked

Activity pages use the shared taxonomy, so "French Snooker Table" and
"pool in french table" both land on /snooker. A Booking Soon listing has no
tiers; only its own name ("TAG Lounge - Snooker hub", "BOUNCE Bowling") can
file it under an activity, and nothing else (price, platform) is ever guessed.
Area pages (/cafes/hyderabad/kompally) come from the café's locality, which
is kept in address_line2.

Only indexable pages are linked from other pages or listed in sitemaps, so
nothing low-value is ever advertised to crawlers.
"""
import math
import re
from app.core.demo import not_demo_cafe
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import time
from typing import Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import taxonomy
from app.core.activities import activity_def, tier_activity
from app.core.game_platforms import rule_for, tier_runs_gta6
from app.core.slug import slugify
from app.models.cafe import Cafe, VerificationStatus
from app.models.hardware_tier import HardwareTier

MIN_INDEXABLE_CAFES = 2
# Locality (area) pages: the original rule applies (2+ listed cafés). DECISION 2026-11-28: no new indexing
# restriction, and no existing locality page is noindexed, until the locality-guide system is approved
# (docs/seo/2026-11-28-expansion). The "2 bookable cafés" rule approved earlier was withdrawn. Set this to 2
# only if a future, separately approved change wants it; AREA_INDEX_GRANDFATHERED then keeps named pages indexed.
MIN_INDEXABLE_BOOKABLE_AREA = 0
AREA_INDEX_GRANDFATHERED: set[str] = set()
PRICE_BUCKETS = (100, 150, 200, 250, 300)
NEARBY_KM = 15
NEARBY_LIMIT = 6

_GPU_RE = re.compile(r"\b(rtx|gtx|rx)\s*-?\s*(\d{3,4})\s*(super|ti|xt|xtx)?\b", re.I)

_BARE_RTX_RE = re.compile(r"\b([345]0[5-9]0)\s*(super|ti)?\b", re.I)

# Gaming platforms have their own pages (PLATFORM_FACETS); these are the rest.
_GAMING_KEYS = {"pc-gaming", "console"}
# People search "snooker" for snooker, pool and billiards halls alike, so cue
# sports share one page.
_CUE_SPORTS = {"snooker", "pool", "billiards"}
ACTIVITY_PAGES = {  # activity key -> (slug, label, heading); slugs are live URLs, keep them
    "snooker": ("snooker", "Snooker & Pool", "Snooker & Pool Clubs"),
    "bowling": ("bowling", "Bowling", "Bowling Alleys"),
    "vr": ("vr", "VR gaming", "VR Gaming Zones"),
    "racing-simulator": ("racing-simulator", "Racing simulators", "Racing Simulator Venues"),
}
# Order used to pick the page kept when two pages list the same cafés.
FACET_ORDER = ["activity", "area", "hours", "game", "gpu", "price"]
# Cities whose area pages also carry the locality guide (nearest bookable cafés, WhatsApp, "know a café?"),
# so one listed café is already enough to be worth indexing. Without this, Kondapur (1 café) was hidden
# from Google while an area with no café at all was not.
GUIDE_CITIES = {"hyderabad"}
# Games whose page lives somewhere better than /cafes/<city>/<game>.
PAGE_OVERRIDES = {
    # frontend/src/constants/upcomingGames.ts
    ("hyderabad", "forza-horizon-6"): "/play/forza-horizon-6",
    ("hyderabad", "god-of-war-laufey"): "/play/god-of-war-laufey",
}
# Several games run in the same cafés; when their café sets match, this one keeps the page.
GAME_PRIORITY = ("valorant",)
AREA_MAX_LEN = 30

PLATFORM_FACETS = {
    "pc": ("pc-gaming", "PC gaming", "PC Gaming Cafés"),
    "playstation": ("playstation", "PlayStation", "PlayStation (PS5) Gaming Cafés"),
    "xbox": ("xbox", "Xbox", "Xbox Gaming Cafés"),
    "nintendo": ("nintendo-switch", "Nintendo Switch", "Nintendo Switch Gaming Cafés"),
}


def gpu_slug(raw: str | None) -> Optional[tuple[str, str]]:
    """'NVIDIA RTX 4090 24GB' -> ('rtx-4090', 'RTX 4090'); non-GPU text -> None."""
    m = _GPU_RE.search(raw or "")
    if not m:
        # "I7 12th 3050": the number alone names one card family (30/40/50-series are all RTX).
        bare = _BARE_RTX_RE.search(raw or "")
        if not bare:
            return None
        return gpu_slug(f"RTX {bare.group(1)} {bare.group(2) or ''}")
    brand, num, suffix = m.group(1).upper(), m.group(2), (m.group(3) or "")
    suffix_label = {"SUPER": "Super", "TI": "Ti"}.get(suffix.upper(), suffix.upper())
    label = f"{brand} {num}" + (f" {suffix_label}" if suffix else "")
    return slugify(label), label


# One name per game: owners type "GTA5", "GTA 5" and "GTA V Online" for the same thing, which split one
# search ("gta 5 gaming cafe") across three thin pages.
_GAME_ALIASES = {
    "gta5": "GTA 5", "gta-5": "GTA 5", "gta-v": "GTA 5", "gta-v-online": "GTA 5", "gta-online": "GTA 5",
    "cs2": "Counter-Strike 2", "cs-2": "Counter-Strike 2", "csgo": "Counter-Strike 2", "cs-go": "Counter-Strike 2",
    "fifa": "EA Sports FC (FIFA)", "ea-sports-fc-24": "EA Sports FC (FIFA)", "ea-fc-24": "EA Sports FC (FIFA)",
    "ea-fc-25": "EA Sports FC (FIFA)", "ea-sports-fc-25": "EA Sports FC (FIFA)", "ea-sports-fc-26": "EA Sports FC (FIFA)",
}
_GAME_SLUGS = {"GTA 5": "gta-5", "Counter-Strike 2": "counter-strike-2", "EA Sports FC (FIFA)": "fifa"}


def game_label(raw: str) -> str:
    return _GAME_ALIASES.get(slugify(raw.strip()), raw.strip())


def game_slug(raw: str) -> str:
    label = game_label(raw)
    return _GAME_SLUGS.get(label, slugify(label))


def _haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


@dataclass
class Facet:
    type: str  # activity | area | gpu | game | price
    slug: str
    label: str
    heading: str


@dataclass
class Setup:
    """One bookable device type, reduced to what a landing page states about it."""
    tier_id: UUID
    name: str
    platform: Optional[str]  # pc | playstation | xbox | nintendo | None (activity)
    price: float
    seats: int
    refresh_hz: Optional[int]
    runs_gta6: bool
    facets: set[str] = field(default_factory=set)  # the facet pages this device answers


@dataclass
class CafeFacts:
    id: UUID
    name: str
    slug: Optional[str]
    city_slug: str
    city_raw: str
    min_price: Optional[float]
    closing: Optional[time]
    coords: Optional[tuple[float, float]]
    bookable: bool = False  # has an active, priced setup: a real booking can be made
    facets: dict[str, Facet] = field(default_factory=dict)
    games: list[str] = field(default_factory=list)
    gpus: list[str] = field(default_factory=list)
    setups: list[Setup] = field(default_factory=list)


def _platforms_of(tier: HardwareTier) -> set[str]:
    if tier.tier_type == "activity":
        return set()
    if tier.platform is not None:
        value = getattr(tier.platform, "value", tier.platform)
        return {value} if value in PLATFORM_FACETS else set()
    # Legacy tiers without a confirmed platform: same name-keyword fallback
    # the frontend's platform chips use (lib/platformTags.ts).
    name = (tier.name or "").lower()
    if any(k in name for k in ("ps5", "ps4", "playstation")):
        return {"playstation"}
    if "xbox" in name:
        return {"xbox"}
    if (tier.specs or {}).get("gpu") or "pc" in name.split():
        return {"pc"}
    return set()


def _activity_facet(key: str, raw_label: str) -> Facet:
    key = "snooker" if key in _CUE_SPORTS else key
    if key in ACTIVITY_PAGES:
        slug, label, heading = ACTIVITY_PAGES[key]
    else:
        label = activity_def(key, raw_label).label
        slug, heading = key, f"{label} Venues"
    return Facet("activity", slug, label, heading)


def _tier_activity(tier) -> Optional[tuple[str, str]]:
    """Non-gaming activity of a tier as (taxonomy key, raw label). Free text the
    catalog doesn't know ("French Snooker Table") goes through the taxonomy's
    name rules; an ambiguous name keeps its own slug."""
    a = tier_activity(tier)
    if a is None or a[0] in _GAMING_KEYS:
        return None
    key, raw = a
    if activity_def(key, raw).rank >= 100:
        key = taxonomy.activity_key_for(taxonomy.classify_name(tier.name, tier.activity_kind)) or key
    return (None if key in _GAMING_KEYS else (key, raw))


# A venue with no tiers yet is filed by its name with the same rule its own page
# uses (frontend/src/lib/venueKind.ts): bowling, else cue sports, else nothing.
# Looser words ("Game Zone", "VR Gaming") don't say what a place has, so they
# never put a venue on the arcade or VR pages.
_BOWLING_NAME = re.compile(r"bowling", re.I)
_CUE_NAME = re.compile(r"snooker|billiard|pool", re.I)


def name_activity(name: str | None) -> Optional[str]:
    """Activity a venue's own name declares ("Lucky Billiards" -> snooker), or None."""
    if _BOWLING_NAME.search(name or ""):
        return "bowling"
    if _CUE_NAME.search(name or ""):
        return "snooker"
    return None


_NEAR_RE = re.compile(r"^\s*(?:near|nr\.?|around)\s+", re.I)
_PAREN_RE = re.compile(r"\s*\([^)]*\)")


# Spellings and long forms of one place, as owners typed them. Mirrored in frontend/src/lib/venueKind.ts.
_AREA_ALIASES = [
    (re.compile(r"kukatpally housing board|\bkphb\b", re.I), "KPHB Colony"),
    (re.compile(r"\bchik+a?dpally\b", re.I), "Chikkadpally"),
    (re.compile(r"^\s*chanda\s+nagar\s*$", re.I), "Chandanagar"),
]


def clean_area(raw: str | None) -> str:
    """One name per place. Researched cafés were filed as "near Tolichowki", "Porur / Kolapakkam" or
    "Navalur (OMR)", which split one locality into several thin pages. Keep the first named place."""
    for pattern, name in _AREA_ALIASES:
        if pattern.search(raw or ""):
            return name
    area = _PAREN_RE.sub("", raw or "")
    area = _NEAR_RE.sub("", area)
    area = re.split(r"\s*/\s*", area)[0]
    area = re.sub(r"\s+", " ", area).strip(" -,.")
    return area.title() if len(area) > 4 and area.isupper() else area


def cafe_area(address_line2: str | None) -> Optional[str]:
    """The locality kept in address_line2 ("Kompally"), or None for a longer address line."""
    area = clean_area(address_line2)
    return area if area and len(area) <= AREA_MAX_LEN and "," not in area else None


def open_after_midnight(opening: Optional[time], closing: Optional[time]) -> bool:
    """Listed hours run past midnight: open 24 hours, or closing between 00:30 and 6 AM."""
    if not opening or not closing:
        return False
    if opening == closing or (opening == time(0, 0) and closing >= time(23, 59)):
        return True
    return time(0, 30) <= closing <= time(6, 0)


def page_title(facet: Facet, city: str) -> str:
    # Area headings already name the place: "... in Kompally, Hyderabad".
    return f"{facet.heading}, {city}" if facet.type == "area" else f"{facet.heading} in {city}"


class SeoService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def _load(self) -> list[CafeFacts]:
        # Same visibility rule as the public café list.
        cafes = (await self.db.execute(
            select(Cafe).where(
                Cafe.verification_status == VerificationStatus.VERIFIED,
                Cafe.is_active == True,  # noqa: E712
                Cafe.is_emergency_mode == False,  # noqa: E712
                Cafe.bookings_paused == False,  # noqa: E712
                not_demo_cafe(),
            )
        )).scalars().all()
        tiers = (await self.db.execute(
            select(HardwareTier).where(
                HardwareTier.is_active == True,  # noqa: E712
                HardwareTier.cafe_id.in_([c.id for c in cafes] or [None]),
            )
        )).scalars().all()
        by_cafe: dict[UUID, list[HardwareTier]] = defaultdict(list)
        for t in tiers:
            by_cafe[t.cafe_id].append(t)

        facts = []
        for c in cafes:
            ts = by_cafe.get(c.id, [])
            f = CafeFacts(
                id=c.id, name=c.name, slug=c.slug, city_slug=slugify(c.city), city_raw=c.city.strip(),
                min_price=min((float(t.price_per_hour) for t in ts), default=None),
                closing=c.closing_time,
                bookable=bool(ts) and not c.is_lead_listing,
                coords=(float(c.latitude), float(c.longitude)) if c.latitude is not None and c.longitude is not None else None,
            )

            def add(facet: Facet) -> None:
                f.facets.setdefault(facet.slug, facet)  # first type wins on a slug clash

            for p in sorted({p for t in ts for p in _platforms_of(t)}):
                s, label, heading = PLATFORM_FACETS[p]
                add(Facet("activity", s, label, heading))
            for t in ts:
                a = _tier_activity(t)
                if a:
                    add(_activity_facet(*a))
            if not ts:
                key = name_activity(c.name)
                if key:
                    add(_activity_facet(key, key))
            area = cafe_area(c.address_line2)
            if area and slugify(area) != f.city_slug:
                add(Facet("area", slugify(area), area, f"Gaming Cafés in {area}"))
            for t in ts:
                g = gpu_slug((t.specs or {}).get("gpu"))
                if g:
                    add(Facet("gpu", g[0], g[1], f"Gaming Cafés with {g[1]} PCs"))
                    if g[1] not in f.gpus:
                        f.gpus.append(g[1])
            if f.min_price is not None:
                for cap in PRICE_BUCKETS:
                    if f.min_price <= cap:
                        add(Facet("price", f"under-{cap}", f"Under ₹{cap}/hr", f"Gaming Cafés Under ₹{cap}/hr"))
            # A game counts only on a device the café still has. A leftover list ("titles": ["Valorant"]) at a
            # PS5-only café used to put it on the Valorant page.
            by_platform = {str(k).lower(): v for k, v in (c.supported_games or {}).items() if isinstance(v, list)}
            for t in ts:
                platforms = _platforms_of(t)
                setup = Setup(
                    tier_id=t.id, name=(t.name or "").strip(), platform=next(iter(platforms), None),
                    price=float(t.price_per_hour), seats=int(t.total_seats or 0),
                    refresh_hz=t.refresh_rate_hz, runs_gta6=tier_runs_gta6(t),
                )
                setup.facets.update(PLATFORM_FACETS[p][0] for p in platforms)
                act = _tier_activity(t)
                if act:
                    setup.facets.add(_activity_facet(*act).slug)
                g = gpu_slug((t.specs or {}).get("gpu"))
                if g:
                    setup.facets.add(g[0])
                    setup.name = f"{g[1]} PC"
                for p in platforms:
                    for raw in by_platform.get(p, []):
                        # GTA 6 has its own pages (/gta6/<city>); a second one here disagreed with them.
                        if not isinstance(raw, str) or not raw.strip() or rule_for(raw):
                            continue
                        label, gs = game_label(raw), game_slug(raw)
                        add(Facet("game", gs, label, f"Gaming Cafés to Play {label}"))
                        setup.facets.add(gs)
                        if label not in f.games:
                            f.games.append(label)
                f.setups.append(setup)
            if open_after_midnight(c.opening_time, c.closing_time):
                add(Facet("hours", "open-late", "Open after midnight", "Late Night Gaming Cafés"))
            facts.append(f)
        return facts

    @staticmethod
    def _city_label(cafes: list[CafeFacts]) -> str:
        raw = Counter(c.city_raw for c in cafes).most_common(1)[0][0]
        return raw if raw != raw.lower() else raw.title()

    @staticmethod
    def _eligibility(matched: int, city_total: int, facet: Optional[Facet] = None, bookable: int = 0, city_slug: str = "") -> bool:
        if MIN_INDEXABLE_BOOKABLE_AREA and facet is not None and facet.type == "area" and facet.slug not in AREA_INDEX_GRANDFATHERED:
            if bookable < MIN_INDEXABLE_BOOKABLE_AREA:
                return False
        need = 1 if facet is not None and facet.type == "area" and city_slug in GUIDE_CITIES else MIN_INDEXABLE_CAFES
        return matched >= need and matched < city_total

    def _facet_pages(self, city_cafes: list[CafeFacts]) -> list[tuple[Facet, list[CafeFacts]]]:
        facets: dict[str, Facet] = {}
        members: dict[str, list[CafeFacts]] = defaultdict(list)
        for c in city_cafes:
            for s, facet in c.facets.items():
                facets.setdefault(s, facet)
                members[s].append(c)
        return [(facets[s], members[s]) for s in facets]

    @staticmethod
    def _specificity(facet: Facet) -> tuple:
        cap = int(facet.slug.split("-")[1]) if facet.type == "price" else 0
        first = 0 if facet.type != "game" or facet.slug in GAME_PRIORITY else 1
        return (FACET_ORDER.index(facet.type), first, cap, facet.slug)

    @staticmethod
    def _path(city_slug: str, slug: str) -> str:
        return PAGE_OVERRIDES.get((city_slug, slug), f"/cafes/{city_slug}/{slug}")

    def _indexable(self, city_cafes: list[CafeFacts]) -> dict[str, str]:
        """slug -> canonical slug for every facet page in the city that passes
        eligibility. A page whose café set duplicates a more specific page's
        maps to that page instead of itself."""
        kept_by_set: dict[frozenset, str] = {}
        result: dict[str, str] = {}
        eligible = [
            (f, m) for f, m in self._facet_pages(city_cafes) if self._eligibility(len(m), len(city_cafes), f, sum(1 for c in m if c.bookable), city_cafes[0].city_slug)
        ]
        for facet, matched in sorted(eligible, key=lambda fm: self._specificity(fm[0])):
            key = frozenset(c.id for c in matched)
            result[facet.slug] = kept_by_set.setdefault(key, facet.slug)
        return result

    async def list_indexable_pages(self) -> list[dict]:
        facts = await self._load()
        by_city: dict[str, list[CafeFacts]] = defaultdict(list)
        for f in facts:
            by_city[f.city_slug].append(f)
        pages = []
        for city_slug, cafes in by_city.items():
            city = self._city_label(cafes)
            pages.append({"path": f"/cafes/{city_slug}", "title": f"Gaming Cafés in {city}", "type": "city",
                          "city": city, "cafe_count": len(cafes)})
            canon = self._indexable(cafes)
            for facet, matched in self._facet_pages(cafes):
                # An overridden page is a fixed route the sitemap already lists.
                if canon.get(facet.slug) == facet.slug and (city_slug, facet.slug) not in PAGE_OVERRIDES:
                    pages.append({"path": f"/cafes/{city_slug}/{facet.slug}", "title": page_title(facet, city),
                                  "type": facet.type, "city": city, "cafe_count": len(matched)})
        return pages

    async def get_page(self, city_slug: str, facet_slug: Optional[str] = None) -> Optional[dict]:
        facts = await self._load()
        city_cafes = [f for f in facts if f.city_slug == city_slug]
        if not city_cafes:
            return None
        city = self._city_label(city_cafes)
        city_path = f"/cafes/{city_slug}"

        facet_pages = self._facet_pages(city_cafes)
        canon = self._indexable(city_cafes)
        related = [
            {"path": self._path(city_slug, facet.slug), "label": facet.label, "type": facet.type, "count": len(m)}
            for facet, m in facet_pages
            if canon.get(facet.slug) == facet.slug and facet.slug != facet_slug
        ]
        related.sort(key=lambda r: (FACET_ORDER.index(r["type"]), -r["count"], r["label"]))

        if facet_slug is None:
            facet, matched, index, canonical = None, city_cafes, True, city_path
        else:
            hit = next(((f, m) for f, m in facet_pages if f.slug == facet_slug), None)
            if hit is None:
                return None
            facet, matched = hit
            target = canon.get(facet_slug)
            index = target == facet_slug and (city_slug, facet_slug) not in PAGE_OVERRIDES
            if len(matched) == len(city_cafes):
                canonical = city_path  # same as the city page
            elif target:
                canonical = self._path(city_slug, target)  # itself, or the page it duplicates
            else:
                canonical = f"{city_path}/{facet_slug}"  # thin: noindex, self-canonical

        # Price of the device that answers the page: a Valorant page quotes PCs, never the café's cheaper Xbox.
        by_device = facet is not None and facet.type in ("activity", "game", "gpu")
        live = [c for c in matched if c.bookable] or matched
        setups = sorted(
            ((c, s) for c in live for s in c.setups if not by_device or facet.slug in s.facets),
            key=lambda cs: cs[1].price,
        )
        prices = [s.price for _, s in setups]
        from_prices: dict[str, float] = {}
        for c, s in setups:
            if not c.bookable:
                continue
            keys = {s.platform} if s.platform else {f for f in s.facets if f in {a[0] for a in ACTIVITY_PAGES.values()}}
            if s.runs_gta6 and s.platform == "playstation":
                keys.add("ps5")
            for k in keys:
                from_prices.setdefault(k, s.price)
        games = Counter(g for c in matched for g in c.games)
        gpus = Counter(g for c in matched for g in c.gpus)
        return {
            "city": {"slug": city_slug, "name": city, "path": city_path, "cafe_count": len(city_cafes)},
            "facet": facet.__dict__ if facet else None,
            "cafe_ids": [str(c.id) for c in matched],
            "index": index,
            "canonical": canonical,
            "stats": {
                "cafe_count": len(matched),
                "min_price": min(prices) if prices else None,
                "max_price": max(prices) if prices else None,
                "games": [g for g, _ in games.most_common(12)],
                "gpus": [g for g, _ in gpus.most_common(8)],
                "open_late": sum(1 for c in matched if c.closing and (c.closing >= time(23, 0) or c.closing < time(5, 0))),
            },
            "related": related,
            # Cheapest bookable device of each kind on this page (stored prices; the site shows ₹1 less).
            "from_prices": from_prices,
            # The devices that answer this page, cheapest first, for "pick your setup".
            "setups": [
                {"cafe_id": str(c.id), "cafe_name": c.name, "cafe_slug": c.slug, "tier_id": str(s.tier_id),
                 "name": s.name, "platform": s.platform, "price": s.price, "seats": s.seats, "refresh_hz": s.refresh_hz}
                for c, s in setups if c.bookable
            ],
        }

    async def get_cafe_links(self, cafe_id: UUID) -> Optional[dict]:
        facts = await self._load()
        me = next((f for f in facts if f.id == cafe_id), None)
        if me is None:
            return None
        city_cafes = [f for f in facts if f.city_slug == me.city_slug]
        city_path = f"/cafes/{me.city_slug}"
        canon = self._indexable(city_cafes)
        facets = [
            {"path": self._path(me.city_slug, s), "label": facet.label, "type": facet.type}
            for s, facet in me.facets.items()
            if canon.get(s) == s
        ]
        nearby = []
        if me.coords:
            for f in facts:
                if f.id != me.id and f.coords:
                    d = _haversine_km(me.coords, f.coords)
                    if d <= NEARBY_KM:
                        nearby.append((d, f))
        nearby.sort(key=lambda x: x[0])
        return {
            "city": {"name": self._city_label(city_cafes), "path": city_path},
            "facets": facets,
            "nearby": [
                {"id": str(f.id), "name": f.name, "path": f"/cafe/{f.slug or f.id}", "km": round(d, 1),
                 "min_price": f.min_price}
                for d, f in nearby[:NEARBY_LIMIT]
            ],
        }
