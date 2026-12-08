from typing import List, Optional, Tuple, Any, Dict
from app.core.demo import not_demo_cafe
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_, and_, case, cast, Float, String
from sqlalchemy.dialects.postgresql import JSONB

from app.core.game_platforms import tier_runs_gta6
from app.core.search_words import strip_gta6_words
from app.models.cafe import Cafe, VerificationStatus
from app.models.user import User
from app.models.hardware_tier import HardwareTier, TierType
from app.models.review import Review
from app.repositories.base import BaseRepository
from app.core.time import now_ist
from app.core.activities import activity_def, cafe_activities, sort_keys

class CafeRepository(BaseRepository[Cafe]):
    def __init__(self, db: AsyncSession):
        super().__init__(Cafe, db)

    async def get_by_id(self, cafe_id: UUID) -> Optional[Cafe]:
        result = await self.db.execute(select(Cafe).where(Cafe.id == cafe_id))
        return result.scalars().first()

    async def get_by_owner_id(self, owner_id: UUID) -> List[Cafe]:
        result = await self.db.execute(select(Cafe).where(Cafe.owner_id == owner_id))
        return list(result.scalars().all())

    get_by_owner = get_by_owner_id

    async def get_all_admin(
        self,
        verification_status: Optional[str] = None,
        city: Optional[str] = None,
        is_active: Optional[bool] = None,
        page: int = 1,
        limit: int = 20
    ) -> Tuple[List[Tuple[Cafe, str]], int]:
        stmt = select(Cafe, User.email).join(User, Cafe.owner_id == User.id)
        filters = [not_demo_cafe()]

        if verification_status:
            filters.append(Cafe.verification_status == verification_status)
        if city and city.strip():
            filters.append(func.lower(Cafe.city) == city.strip().lower())
        if is_active is not None:
            filters.append(Cafe.is_active == is_active)

        if filters:
            stmt = stmt.where(and_(*filters))

        # Admin's café list surfaces currently-open cafés first, then falls
        # back to created_at desc within each group. "Open now" is computed
        # against IST wall-clock time (via app.core.time.now_ist), matching
        # the convention already established for session_date/start_time
        # comparisons (see app/core/time.py) and mirrored on the frontend by
        # lib/format.ts's isCafeOpenNow — KHEL-O is India-only, and
        # opening_time/closing_time are naive IST wall-clock values, never
        # UTC. A café missing either hour is never treated as "open" here
        # (sorts with the closed group) since there's no basis to claim it's
        # open right now.
        current_ist_time = now_ist().time()
        hours_present = Cafe.opening_time.is_not(None) & Cafe.closing_time.is_not(None)
        # Same-day hours (e.g. 09:00-22:00): open when current time falls
        # between opening and closing on the same day.
        same_day_open = (Cafe.opening_time <= current_ist_time) & (current_ist_time < Cafe.closing_time)
        # Overnight hours (e.g. 18:00-02:00): closing_time is "earlier" than
        # opening_time in raw time-of-day terms because closing happens after
        # midnight. Open when current time is at/after opening (still "today"
        # before midnight) OR before closing (already "tomorrow" after
        # midnight). Mirrors frontend lib/format.ts's isCafeOpenNow.
        overnight_open = (current_ist_time >= Cafe.opening_time) | (current_ist_time < Cafe.closing_time)
        is_open_now = case(
            (
                hours_present & (Cafe.closing_time <= Cafe.opening_time) & overnight_open,
                0,
            ),
            (
                hours_present & (Cafe.closing_time > Cafe.opening_time) & same_day_open,
                0,
            ),
            else_=1,
        )
        stmt = stmt.order_by(is_open_now, Cafe.created_at.desc())

        count_stmt = select(func.count()).select_from(stmt.subquery())
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar() or 0

        offset = (page - 1) * limit
        paginated_stmt = stmt.offset(offset).limit(limit)
        result = await self.db.execute(paginated_stmt)
        rows = result.all()

        items = [(row[0], row[1] or "") for row in rows]
        return items, total

    async def count_by_verification_status(self) -> Dict[str, int]:
        stmt = select(Cafe.verification_status, func.count(Cafe.id)).where(not_demo_cafe()).group_by(Cafe.verification_status)
        res = await self.db.execute(stmt)
        rows = res.all()
        counts = {"pending": 0, "verified": 0, "rejected": 0, "suspended": 0}
        for s, cnt in rows:
            s_str = s.value if hasattr(s, "value") else str(s)
            counts[s_str] = cnt
        return counts

    @staticmethod
    def _visible_cafes():
        return select(Cafe).where(
            Cafe.verification_status == VerificationStatus.VERIFIED,
            Cafe.is_active == True,
            Cafe.is_emergency_mode == False,
            Cafe.bookings_paused == False,
            not_demo_cafe(),
        )

    async def _activities_by_cafe(self, city: Optional[str] = None) -> Dict[UUID, Dict[str, str]]:
        # Activities are derived from tiers in Python (see app/core/activities.py),
        # so filtering/counting loads every visible café's tiers — a few
        # hundred rows at most, far cheaper than mirroring the rules in SQL.
        stmt = self._visible_cafes().with_only_columns(Cafe.id)
        if city and city.strip():
            stmt = stmt.where(func.lower(func.trim(Cafe.city)) == city.strip().lower())
        cafe_ids = list((await self.db.execute(stmt)).scalars().all())
        if not cafe_ids:
            return {}
        tiers = (await self.db.execute(
            select(HardwareTier).where(HardwareTier.cafe_id.in_(cafe_ids), HardwareTier.is_active == True)
        )).scalars().all()
        by_cafe: Dict[UUID, List[HardwareTier]] = {cid: [] for cid in cafe_ids}
        for t in tiers:
            by_cafe[t.cafe_id].append(t)
        return {cid: cafe_activities(ts) for cid, ts in by_cafe.items()}

    async def _cafe_ids_with_activity(self, key: str) -> List[UUID]:
        return [cid for cid, acts in (await self._activities_by_cafe()).items() if key in acts]

    async def activity_counts(self, city: Optional[str] = None) -> List[Dict[str, Any]]:
        """Activities on offer in a city (all cities if None), with café counts."""
        counts: Dict[str, int] = {}
        labels: Dict[str, str] = {}
        for acts in (await self._activities_by_cafe(city)).values():
            for key, raw in acts.items():
                counts[key] = counts.get(key, 0) + 1
                labels.setdefault(key, raw)
        out = []
        for key in sort_keys(counts):
            d = activity_def(key, labels[key])
            out.append({"key": key, "label": d.label, "group": d.group, "count": counts[key]})
        return out

    async def gta6_cafes(self) -> List[Dict[str, Any]]:
        """Every visible café with a setup that runs GTA 6 (PS5, PS5 Pro, Xbox Series), with the lowest price
        among those setups. This is what "supports GTA 6" means everywhere: the owner does not have to type the game."""
        rows = (await self.db.execute(self._visible_cafes())).scalars().all()
        if not rows:
            return []
        tiers = (await self.db.execute(
            select(HardwareTier).where(
                HardwareTier.cafe_id.in_([c.id for c in rows]),
                HardwareTier.is_active == True,
                HardwareTier.tier_type == TierType.GAMING,
            )
        )).scalars().all()
        best: Dict[UUID, float] = {}
        for t in tiers:
            if tier_runs_gta6(t):
                price = float(t.price_per_hour)
                best[t.cafe_id] = min(price, best.get(t.cafe_id, price))
        out: List[Dict[str, Any]] = []
        for c in rows:
            if c.id not in best:
                continue
            photos = list(c.photos) if isinstance(c.photos, list) else []
            first = photos[0] if photos else None
            out.append({
                "id": str(c.id),
                "slug": c.slug,
                "name": c.name,
                "addressLine2": c.address_line2,
                "address": c.address_line1,
                "city": c.city,
                "isLeadListing": bool(c.is_lead_listing),
                "price": best[c.id],
                "openingTime": str(c.opening_time)[:5] if c.opening_time else None,
                "closingTime": str(c.closing_time)[:5] if c.closing_time else None,
                "photo": (first.get("url") if isinstance(first, dict) else first) if first else None,
            })
        return out

    async def games_by_cafe(self) -> List[Dict[str, Any]]:
        """Every visible café that LISTS games, with the titles it lists.

        Only what the owner typed into "supported games" counts: nothing is
        guessed from PC / PS5, so a game search never names the wrong café.
        """
        rows = (await self.db.execute(self._visible_cafes())).scalars().all()
        gta6_ids = {g["id"] for g in await self.gta6_cafes()}
        out: List[Dict[str, Any]] = []
        for c in rows:
            raw = c.supported_games if isinstance(c.supported_games, dict) else {}
            titles: List[str] = []
            seen: set[str] = set()
            for games in raw.values():
                if not isinstance(games, list):
                    continue
                for g in games:
                    if not isinstance(g, str):
                        continue
                    t = g.strip()
                    if t and t.lower() not in seen:
                        seen.add(t.lower())
                        titles.append(t)
            if str(c.id) in gta6_ids and "gta 6" not in seen and not any(t.lower() in ("gta6", "gta vi") for t in titles):
                titles.append("GTA 6")
            if titles:
                out.append({
                    "id": str(c.id),
                    "slug": c.slug,
                    "name": c.name,
                    "addressLine2": c.address_line2,
                    "city": c.city,
                    "isLeadListing": c.is_lead_listing,
                    "games": titles,
                })
        return out

    async def flex_search_verified(
        self,
        city: Optional[str] = None,
        query: Optional[str] = None,
        min_price: Optional[float] = None,
        max_price: Optional[float] = None,
        amenities: Optional[List[str]] = None,
        activity_kind: Optional[str] = None,
        activity: Optional[str] = None,
        style: Optional[str] = None,
        waiting: Optional[bool] = None,
        page: int = 1,
        limit: int = 20
    ) -> Tuple[List[Dict[str, Any]], int]:
        stmt = self._visible_cafes()

        if city and city.strip():
            # func.trim on both sides: new cafés are now validated against a
            # canonical city list at write time (see app/constants.py), but
            # this stays resilient to whitespace drift in already-stored rows
            # rather than dropping them from their own city's filter.
            stmt = stmt.where(func.lower(func.trim(Cafe.city)) == city.strip().lower())

        if query and query.strip():
            # Typed a city ("Delhi") while another city is picked: search that city.
            typed = query.strip().lower()
            if len(typed.split()) <= 2:
                city_hit = (await self.db.execute(
                    select(func.min(Cafe.city)).where(func.lower(func.trim(Cafe.city)) == typed)
                )).scalar()
                if city_hit:
                    stmt = self._visible_cafes().where(func.lower(func.trim(Cafe.city)) == typed)
                    query = None

        if query and query.strip():
            # "gta", "gta 6", "gta vi kukatpally": cafés with a setup that runs GTA 6, plus any other words.
            rest, wants_gta6 = strip_gta6_words(query)
            if wants_gta6:
                tiers = (await self.db.execute(
                    select(HardwareTier).where(HardwareTier.is_active == True, HardwareTier.tier_type == TierType.GAMING)
                )).scalars().all()
                ids = sorted({t.cafe_id for t in tiers if tier_runs_gta6(t)}, key=str)
                stmt = stmt.where(Cafe.id.in_(ids) if ids else Cafe.id.is_(None))
                query = rest

        if query and query.strip():
            def matches(word: str):
                pattern = f"%{word}%"
                tier_match_subquery = select(HardwareTier.cafe_id).where(
                    HardwareTier.is_active == True,
                    or_(
                        func.lower(HardwareTier.name).like(pattern),
                        func.lower(HardwareTier.description).like(pattern),
                        func.lower(cast(HardwareTier.specs, String)).like(pattern),
                        func.lower(HardwareTier.preset_category).like(pattern)
                    )
                )
                return or_(
                    func.lower(Cafe.name).like(pattern),
                    func.lower(Cafe.description).like(pattern),
                    func.lower(Cafe.city).like(pattern),
                    func.lower(Cafe.state).like(pattern),
                    func.lower(Cafe.address_line1).like(pattern),
                    func.lower(cast(Cafe.amenities, String)).like(pattern),
                    Cafe.id.in_(tier_match_subquery)
                )

            words = query.strip().lower().split()
            # Every word must match somewhere ("rockstar hyderabad"), and the
            # name also matches with spaces ignored, because phone keyboards
            # autocorrect "Rockstar" to "Rock star".
            compact = "".join(words)
            stmt = stmt.where(
                or_(
                    and_(*[matches(w) for w in words]),
                    func.replace(func.lower(Cafe.name), " ", "").like(f"%{compact}%"),
                )
            )

        if amenities:
            for amenity in amenities:
                if amenity.strip():
                    stmt = stmt.where(Cafe.amenities.contains([amenity.strip()]))

        if min_price is not None or max_price is not None:
            tier_subquery = select(HardwareTier.cafe_id).where(HardwareTier.is_active == True)
            if min_price is not None:
                tier_subquery = tier_subquery.where(HardwareTier.price_per_hour >= min_price)
            if max_price is not None:
                tier_subquery = tier_subquery.where(HardwareTier.price_per_hour <= max_price)
            stmt = stmt.where(Cafe.id.in_(tier_subquery))

        if activity_kind and activity_kind.strip():
            activity_subquery = select(HardwareTier.cafe_id).where(
                HardwareTier.is_active == True,
                HardwareTier.tier_type == TierType.ACTIVITY,
                func.lower(func.trim(HardwareTier.activity_kind)) == activity_kind.strip().lower()
            )
            stmt = stmt.where(Cafe.id.in_(activity_subquery))

        if style and style.strip():
            # A style is a taxonomy key like "pool.american" — only cafés
            # whose active tier was classified to it. Unclassified tiers are
            # never filtered out by this (the filter is opt-in per request).
            stmt = stmt.where(Cafe.id.in_(
                select(HardwareTier.cafe_id).where(
                    HardwareTier.is_active == True,
                    HardwareTier.taxonomy_key == style.strip().lower(),
                )
            ))

        if activity and activity.strip():
            ids = await self._cafe_ids_with_activity(activity.strip().lower())
            stmt = stmt.where(Cafe.id.in_(ids or [None]))

        # "Waiting" = a Booking soon café with no photo yet. waiting=False keeps them off the main
        # list, waiting=True is the "coming soon" list (by city, then name); None = everything.
        photoless_lead = (Cafe.is_lead_listing == True) & (func.coalesce(func.json_array_length(Cafe.photos), 0) == 0)  # noqa: E712
        if waiting is True:
            stmt = stmt.where(photoless_lead)
        elif waiting is False:
            stmt = stmt.where(~photoless_lead)

        # Live cafés (bookable) rank above Booking Soon ones, and within each
        # group the most-reviewed / highest-rated cafés lead -- social proof
        # is the whole point of a ranked explore page. One grouped subquery
        # joined in for ordering, not fetched per-row, to keep this a single
        # query rather than N+1.
        review_agg = (
            select(
                Review.cafe_id.label("cafe_id"),
                func.avg(Review.rating).label("avg_rating"),
                func.count(Review.id).label("review_count"),
            )
            .where(Review.is_visible == True, Review.subject.is_(None))
            .group_by(Review.cafe_id)
            .subquery()
        )
        stmt = stmt.outerjoin(review_agg, review_agg.c.cafe_id == Cafe.id)
        # A Booking Soon card with real photos is recognisable; one with only
        # the placeholder isn't, so photo listings lead within each group.
        no_photos = case((func.coalesce(func.json_array_length(Cafe.photos), 0) > 0, 0), else_=1)
        stmt = stmt.order_by(
            *((Cafe.city.asc(), Cafe.name.asc()) if waiting is True else ()),
            Cafe.is_lead_listing.asc(),
            no_photos,
            func.coalesce(review_agg.c.review_count, 0).desc(),
            func.coalesce(review_agg.c.avg_rating, 0).desc(),
            Cafe.created_at.desc(),
        )

        count_stmt = select(func.count()).select_from(stmt.subquery())
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar() or 0

        offset = (page - 1) * limit
        paginated_stmt = stmt.offset(offset).limit(limit)
        cafes_result = await self.db.execute(paginated_stmt)
        cafes = list(cafes_result.scalars().all())

        if not cafes:
            return [], total

        cafe_ids = [c.id for c in cafes]
        tiers_stmt = select(HardwareTier).where(
            HardwareTier.cafe_id.in_(cafe_ids),
            HardwareTier.is_active == True
        )
        tiers_result = await self.db.execute(tiers_stmt)
        tiers = list(tiers_result.scalars().all())

        tiers_by_cafe: Dict[UUID, List[HardwareTier]] = {}
        for t in tiers:
            tiers_by_cafe.setdefault(t.cafe_id, []).append(t)

        # One grouped query for the whole page rather than one per card.
        from app.repositories.waitlist_repository import WaitlistRepository
        waitlist_counts = await WaitlistRepository(self.db).counts_for(cafe_ids)

        items: List[Dict[str, Any]] = []
        for c in cafes:
            cafe_tiers = tiers_by_cafe.get(c.id, [])
            prices = [float(t.price_per_hour) for t in cafe_tiers]
            starting_price = min(prices) if prices else None
            tier_names = [t.name for t in cafe_tiers]
            gaming_tiers_for_platforms = [t for t in cafe_tiers if t.tier_type == TierType.GAMING]
            platforms = sorted({t.platform.value for t in gaming_tiers_for_platforms if t.platform is not None})
            # True only when every one of this café's active tiers has been
            # migrated to a real platform. The frontend (lib/platformTags.ts)
            # only trusts `platforms` exclusively when this is true; a
            # partially-migrated café unions it with the legacy name-based
            # fallback instead, so a still-unconfirmed tier can never make a
            # real badge silently disappear (see final-review.md I1).
            # Activity tiers (snooker, arcade, ...) have no platform by
            # design and must never count against this — otherwise every
            # café with even one activity tier would incorrectly report
            # platforms_complete=False.
            platforms_complete = all(t.platform is not None for t in gaming_tiers_for_platforms)
            activity_kinds = sorted({
                t.activity_kind.strip() for t in cafe_tiers
                if t.tier_type == TierType.ACTIVITY and t.activity_kind and t.activity_kind.strip()
            })

            photo_list = list(c.photos) if isinstance(c.photos, list) and c.photos else []
            amenity_list = list(c.amenities) if isinstance(c.amenities, list) and c.amenities else []

            items.append({
                "id": c.id,
                "slug": c.slug,
                "name": c.name,
                "address_line2": c.address_line2,
                "updated_at": c.updated_at,
                "city": c.city,
                "state": c.state,
                "latitude": c.latitude,
                "longitude": c.longitude,
                # Real values are filled in by CafeService from ReviewRepository.
                # These are neutral defaults, not a placeholder rating -- a
                # hardcoded 4.8 here would ship an invented rating for every
                # café if the service were ever built without a review repo.
                "average_rating": 0.0,
                "total_reviews": 0,
                "starting_price": starting_price,
                "tier_names": tier_names,
                "platforms": platforms,
                "has_gta6": any(tier_runs_gta6(t) for t in gaming_tiers_for_platforms),
                "platforms_complete": platforms_complete,
                "activity_kinds": activity_kinds,
                "has_coop": any(getattr(t, 'coop_enabled', False) and not getattr(t, 'is_room', False) and t.is_active for t in cafe_tiers),
                "activities": sort_keys(cafe_activities(cafe_tiers)),
                "styles": sorted({t.taxonomy_key for t in cafe_tiers if t.is_active and t.taxonomy_key and "." in t.taxonomy_key}),
                "photos": photo_list,
                "amenities": amenity_list,
                "has_active_promotion": False,
                "verification_status": c.verification_status,
                "is_active": c.is_active,
                "opening_time": c.opening_time,
                "closing_time": c.closing_time,
                "is_lead_listing": c.is_lead_listing,
                "waitlist_count": waitlist_counts.get(c.id, 0),
                "waitlist_goal": c.waitlist_goal,
            })

        return items, total

    search_verified = flex_search_verified

    async def create(self, cafe_data: dict[str, Any] | Cafe) -> Cafe:
        if isinstance(cafe_data, Cafe):
            cafe_obj = cafe_data
        else:
            cafe_obj = Cafe(**cafe_data)
        self.db.add(cafe_obj)
        await self.db.commit()
        await self.db.refresh(cafe_obj)
        return cafe_obj

    async def update(self, cafe_id: UUID, update_data: dict[str, Any]) -> Optional[Cafe]:
        cafe = await self.get_by_id(cafe_id)
        if not cafe:
            return None
        for field, value in update_data.items():
            if hasattr(cafe, field) and value is not None:
                setattr(cafe, field, value)
        await self.db.commit()
        await self.db.refresh(cafe)
        return cafe

    async def update_verification_status(
        self,
        cafe_id: UUID,
        status: VerificationStatus,
        reason: Optional[str] = None
    ) -> Optional[Cafe]:
        is_active = (status == VerificationStatus.VERIFIED)
        update_fields: Dict[str, Any] = {
            "verification_status": status,
            "is_active": is_active
        }
        if reason is not None:
            update_fields["rejection_reason"] = reason
        updated = await self.update(cafe_id, update_fields)

        # bookable_stations defaults to 0 at café creation and is otherwise
        # only ever initialized by the owner's pause/resume toggle (see
        # owner.py's toggle_bookings_paused). A café approved here without
        # ever going through that toggle stays at 0, which the booking
        # eligibility checks (cafes.py, owner.py) read as "bookings paused"
        # even though nothing was explicitly paused. Initialize it the same
        # way that toggle does — 70% of total seats, rescaled per tier.
        if updated and is_active and updated.bookable_stations == 0:
            tiers_result = await self.db.execute(
                select(HardwareTier).where(HardwareTier.cafe_id == cafe_id)
            )
            tiers = list(tiers_result.scalars().all())
            total_seats = sum(t.total_seats for t in tiers) if tiers else (updated.total_seats or 20)
            if total_seats > 0:
                updated.bookable_stations = max(1, round(total_seats * 0.7))
                updated.app_bookable_seats = updated.bookable_stations
                ratio = updated.bookable_stations / total_seats
                for t in tiers:
                    if t.app_bookable_seats_locked:
                        continue
                    scaled_seats = max(0, min(t.total_seats, round(t.total_seats * ratio)))
                    if scaled_seats == 0 and t.total_seats >= 1:
                        scaled_seats = 1
                    t.app_bookable_seats = scaled_seats
                await self.db.commit()
                await self.db.refresh(updated)
        return updated

    async def get_pending_verification(self, page: int = 1, limit: int = 20) -> Tuple[List[Cafe], int]:
        stmt = select(Cafe).where(Cafe.verification_status == VerificationStatus.PENDING, not_demo_cafe())
        
        count_stmt = select(func.count()).select_from(stmt.subquery())
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar() or 0

        offset = (page - 1) * limit
        paginated_stmt = stmt.offset(offset).limit(limit)
        result = await self.db.execute(paginated_stmt)
        items = list(result.scalars().all())

        return items, total

    async def get_by_slug(self, slug: str) -> Optional[Cafe]:
        result = await self.db.execute(select(Cafe).where(Cafe.slug == slug))
        return result.scalars().first()
