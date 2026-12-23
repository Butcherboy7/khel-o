from typing import List, Optional, Dict, Any
from uuid import UUID, uuid4
from app.repositories.hardware_tier_repository import HardwareTierRepository
from app.repositories.cafe_repository import CafeRepository
from app.repositories.promotion_repository import PromotionRepository
from app.repositories.hardware_tier_unit_repository import HardwareTierUnitRepository
from app.repositories.booking_repository import BookingRepository
from app.services.promotion_service import PromotionService
from app.services.performance_rating import compute_rating, _score_gpu, _score_ram, _score_hz
from app.services.platform_derivation import derive_tier_display
from app.schemas.hardware_tier import HardwareTierCreateRequest, HardwareTierUpdateRequest, HardwareTierResponse, check_length_rules
from app.models.cafe import Cafe, VerificationStatus
from app.models.hardware_tier import HardwareTier, TierType
from app.core.exceptions import NotFoundException, ForbiddenException, ValidationException
from app.core.duration import allowed_minutes
from app.core import taxonomy

class HardwareTierService:
    def __init__(
        self,
        tier_repo: HardwareTierRepository,
        cafe_repo: Optional[CafeRepository] = None,
        promo_repo: Optional[PromotionRepository] = None,
        unit_repo: Optional[HardwareTierUnitRepository] = None,
        booking_repo: Optional[BookingRepository] = None,
    ):
        self.tier_repo = tier_repo
        self.cafe_repo = cafe_repo
        self.promo_repo = promo_repo
        self.unit_repo = unit_repo
        self.booking_repo = booking_repo

    def _validate_preset_specs(self, preset: Optional[str], specs: dict) -> Optional[str]:
        if not preset:
            return None
        
        gpu = specs.get("gpu", "")
        ram = specs.get("ram", "")
        monitor = specs.get("monitor", "")
        
        gpu_val = _score_gpu(gpu)
        
        # parse RAM
        import re
        ram_match = re.search(r'(\d+)', ram)
        ram_gb = int(ram_match.group(1)) if ram_match else 0
        
        # parse Hz
        hz_match = re.search(r'(\d+)', monitor)
        hz_val = int(hz_match.group(1)) if hz_match else 0
        
        if preset == "esports_starter":
            if gpu_val < 2.5 or ram_gb < 16 or hz_val < 144:
                return "Your specs are below the minimum for Esports Starter. Consider selecting a different tier or upgrading."
        elif preset == "pro_gaming":
            if gpu_val < 3.5 or ram_gb < 16 or hz_val < 240:
                return "Your specs are below the minimum for Pro Gaming. Consider selecting Esports Starter instead."
        elif preset == "ultra_streamer":
            if gpu_val < 4.5 or ram_gb < 32 or hz_val < 240:
                return "Your specs are below the minimum for Ultra / Streamer. Consider selecting Pro Gaming instead."
        return None

    async def add_hardware_tier(self, cafe_id: UUID, owner_id: UUID, tier_in: HardwareTierCreateRequest) -> HardwareTierResponse:
        if self.cafe_repo:
            cafe = await self.cafe_repo.get_by_id(cafe_id)
            if not cafe:
                raise NotFoundException(message="Café not found", error_code="CAFE_NOT_FOUND")
            if str(cafe.owner_id) != str(owner_id):
                raise ForbiddenException(message="You can only manage hardware tiers for your own café", error_code="FORBIDDEN")
            if cafe.verification_status == VerificationStatus.SUSPENDED:
                raise ForbiddenException(
                    message="Suspended cafés cannot modify hardware tiers. Please contact admin.",
                    error_code="CAFE_SUSPENDED"
                )

        if tier_in.price_per_hour <= 0:
            raise ValidationException(message="Price per hour must be greater than 0", error_code="INVALID_PRICE")
        if tier_in.total_seats <= 0:
            raise ValidationException(message="Seats in tier must be greater than 0", error_code="INVALID_SEATS")
        if tier_in.app_bookable_seats > tier_in.total_seats:
            raise ValidationException(message="App bookable seats cannot exceed total seats", error_code="INVALID_SEATS")

        reserved_walkin = tier_in.reserved_walkin_seats if tier_in.reserved_walkin_seats is not None else (tier_in.total_seats - tier_in.app_bookable_seats)

        try:
            derived_specs, suggested_name = derive_tier_display(tier_in.platform, tier_in.model, tier_in.is_custom_model)
        except ValueError as e:
            raise ValidationException(message=str(e), error_code="INVALID_PLATFORM_MODEL")
        final_specs = derived_specs if tier_in.platform is not None else tier_in.specs
        # An explicitly-supplied, non-blank name must survive (spec: "editable
        # by the owner for a custom corner name ('VIP Zone')") — the derived
        # name only fills in when no real name was supplied at all, whether or
        # not a platform is set. Previously the derived name always won once a
        # platform was chosen, silently renaming an owner's custom tier name
        # the next time platform/model was touched (final-review.md I7).
        explicit_name = tier_in.name.strip() if tier_in.name else ""
        final_name = explicit_name or suggested_name

        try:
            taxonomy_key = taxonomy.validate_key(tier_in.taxonomy_key)
            if taxonomy_key is None:
                # Not chosen by the owner: classify only when unambiguous.
                taxonomy_key = (
                    taxonomy.classify_name(final_name, tier_in.activity_kind)
                    if tier_in.tier_type == TierType.ACTIVITY
                    else taxonomy.classify_gaming_tier(
                        final_name, getattr(tier_in.platform, "value", tier_in.platform)
                    )
                )
            taxonomy_attrs = taxonomy.validate_attributes(taxonomy_key, tier_in.attributes)
        except ValueError as e:
            raise ValidationException(message=str(e), error_code="INVALID_TAXONOMY")
        if tier_in.tier_type == TierType.ACTIVITY:
            missing = taxonomy.missing_required(taxonomy_key, taxonomy_attrs)
            if missing:
                raise ValidationException(message=f"Please fill in: {', '.join(missing)}", error_code="ATTRIBUTE_REQUIRED")

        if tier_in.is_room:
            plat = getattr(tier_in.platform, "value", tier_in.platform)
            if tier_in.tier_type == TierType.ACTIVITY or plat != "pc":
                raise ValidationException(message="A private cabin is only for PC setups.", error_code="ROOM_NEEDS_PC")

        tier_dict = {
            "id": uuid4(),
            "cafe_id": cafe_id,
            "name": final_name,
            "description": tier_in.description,
            "specs": final_specs,
            "total_seats": tier_in.total_seats,
            "app_bookable_seats": tier_in.app_bookable_seats,
            "reserved_walkin_seats": reserved_walkin,
            "active_seats_count": tier_in.total_seats,  # starts as equal to total seats
            "preset_category": tier_in.preset_category,
            "price_per_hour": tier_in.price_per_hour,
            "platform": tier_in.platform,
            "model": tier_in.model,
            "tier_type": tier_in.tier_type,
            "activity_kind": tier_in.activity_kind,
            "taxonomy_key": taxonomy_key,
            "attributes": taxonomy_attrs,
            "coop_enabled": True if tier_in.is_room else tier_in.coop_enabled,
            "coop_max_players": tier_in.coop_max_players,
            "coop_extra_player_price": tier_in.coop_extra_player_price,
            "is_room": tier_in.is_room,
            "refresh_rate_hz": tier_in.refresh_rate_hz,
            "fps_overrides": {k: int(v) for k, v in (tier_in.fps_overrides or {}).items() if 1 <= int(v) <= 1000},
            "min_booking_minutes": tier_in.min_booking_minutes,
            "default_booking_minutes": tier_in.default_booking_minutes,
            "price_15m": tier_in.price_15m,
            "price_30m": tier_in.price_30m,
            "coop_price_30m": tier_in.coop_price_30m,
            "length_prices": {str(m): p for m, p in sorted(tier_in.length_prices.items())},
            "game_prices": tier_in.game_prices,
            "max_booking_minutes": tier_in.max_booking_minutes,
            "is_active": True
        }

        created = await self.tier_repo.create(tier_dict)

        if created.tier_type == TierType.ACTIVITY and tier_in.individual_units and self.unit_repo:
            await self.unit_repo.sync_units_to_quantity(
                created.id, created.total_seats, created.activity_kind or created.name or "Unit"
            )

        warning = self._validate_preset_specs(tier_in.preset_category, final_specs)
        rating = compute_rating(final_specs) if tier_in.tier_type == TierType.GAMING else None

        res = HardwareTierResponse.model_validate(created)
        res.performance_rating = rating
        res.warning = warning
        res.active_promotion = None
        return res

    create_tier = add_hardware_tier

    async def _check_offers_still_fit(self, tier, new_min: int, new_max) -> None:
        """Don't let a new length limit strand an offer that's still running
        for this setup (a 4-hour deal on a setup now capped at 3 hours would
        just silently never apply). Say which offer, so the owner can end it."""
        from datetime import datetime, timezone
        from types import SimpleNamespace
        from sqlalchemy import select
        from app.models.promotion import Promotion
        from app.services.promotion_service import offer_length_problem

        shadow = SimpleNamespace(name=tier.name, min_booking_minutes=new_min, max_booking_minutes=new_max)
        rows = (await self.tier_repo.db.execute(
            select(Promotion).where(
                Promotion.applicable_tier_id == tier.id,
                Promotion.is_active == True,  # noqa: E712
                Promotion.valid_until >= datetime.now(timezone.utc),
            )
        )).scalars().all()
        for promo in rows:
            if offer_length_problem(promo.promotion_type, promo.min_duration_hours, promo.min_booking_minutes, shadow):
                raise ValidationException(
                    message=f"Your offer \"{promo.title}\" needs longer bookings than this. End or change that offer first, or keep a longer limit.",
                    error_code="OFFER_NEEDS_LONGER_BOOKING",
                )

    async def update_hardware_tier(self, tier_id: UUID, owner_id: UUID, update_data: HardwareTierUpdateRequest) -> HardwareTierResponse:
        # Row-locked (not a plain get_by_id): a capacity-reducing update runs
        # a capacity-safety check below and then writes the shrunk value —
        # without this lock, a concurrent booking creation (which locks this
        # same row via get_overlapping_bookings_count_with_lock) could commit
        # a new booking against the still-old, larger capacity in between
        # this check and this write, oversell the freshly-shrunk tier, and
        # this update would never see it. Mirrors the same lock the
        # maintenance-toggle endpoint already takes for the identical reason.
        tier = await self.tier_repo.get_by_id_with_lock(tier_id)
        if not tier:
            raise NotFoundException(message="Hardware tier not found", error_code="TIER_NOT_FOUND")

        if self.cafe_repo:
            cafe = await self.cafe_repo.get_by_id(tier.cafe_id)
            if not cafe:
                raise NotFoundException(message="Café not found", error_code="CAFE_NOT_FOUND")
            if str(cafe.owner_id) != str(owner_id):
                raise ForbiddenException(message="You can only manage hardware tiers for your own café", error_code="FORBIDDEN")
            if cafe.verification_status == VerificationStatus.SUSPENDED:
                raise ForbiddenException(
                    message="Suspended cafés cannot modify hardware tiers. Please contact admin.",
                    error_code="CAFE_SUSPENDED"
                )

        total = update_data.total_seats if update_data.total_seats is not None else tier.total_seats
        bookable = update_data.app_bookable_seats if update_data.app_bookable_seats is not None else tier.app_bookable_seats
        active = update_data.active_seats_count if update_data.active_seats_count is not None else tier.active_seats_count

        if update_data.price_per_hour is not None and update_data.price_per_hour <= 0:
            raise ValidationException(message="Price per hour must be greater than 0", error_code="INVALID_PRICE")

        # Merge onto the existing row to validate the min-booking-length /
        # per-length-price combination the tier will actually end up with —
        # a PATCH may only touch one of these fields (same pattern as
        # PromotionService.update_promotion's `merged` dict).
        merged_min = update_data.min_booking_minutes if update_data.min_booking_minutes is not None else tier.min_booking_minutes
        merged_default = update_data.default_booking_minutes if "default_booking_minutes" in update_data.model_fields_set else tier.default_booking_minutes
        merged_price_hr = update_data.price_per_hour if update_data.price_per_hour is not None else tier.price_per_hour
        merged_15 = update_data.price_15m if "price_15m" in update_data.model_fields_set else tier.price_15m
        merged_30 = update_data.price_30m if "price_30m" in update_data.model_fields_set else tier.price_30m
        merged_coop_30 = update_data.coop_price_30m if "coop_price_30m" in update_data.model_fields_set else tier.coop_price_30m
        if merged_min not in (15, 30, 60):
            raise ValidationException(message="Shortest booking must be 15, 30, or 60 minutes", error_code="INVALID_DURATION")
        allowed = allowed_minutes(merged_min)
        if merged_default is not None and merged_default not in allowed:
            raise ValidationException(message="Checkout's starting length must be one of this setup's allowed lengths", error_code="INVALID_DURATION")
        if merged_min > 15 and merged_15 is not None:
            raise ValidationException(message="A 15-minute price only applies when shortest booking is 15 minutes", error_code="INVALID_DURATION_PRICE")
        if merged_min > 30 and merged_30 is not None:
            raise ValidationException(message="A 30-minute price only applies when shortest booking is 15 or 30 minutes", error_code="INVALID_DURATION_PRICE")
        if merged_15 is not None and merged_30 is not None and merged_15 > merged_30:
            raise ValidationException(message="The 15-minute price cannot be greater than the 30-minute price", error_code="INVALID_DURATION_PRICE")
        if merged_30 is not None and merged_30 > merged_price_hr:
            raise ValidationException(message="The 30-minute price cannot be greater than the hourly price", error_code="INVALID_DURATION_PRICE")
        if merged_min > 30 and merged_coop_30 is not None:
            raise ValidationException(message="A 30-minute co-op price only applies when shortest booking is 15 or 30 minutes", error_code="INVALID_DURATION_PRICE")
        merged_max = update_data.max_booking_minutes if "max_booking_minutes" in update_data.model_fields_set else tier.max_booking_minutes
        merged_packages = (
            update_data.length_prices
            if update_data.length_prices is not None
            else {int(k): float(v) for k, v in (tier.length_prices or {}).items()}
        )
        problem = check_length_rules(merged_min, merged_max, merged_default, merged_packages)
        if problem:
            raise ValidationException(message=problem, error_code="INVALID_DURATION_PRICE")
        if merged_max != tier.max_booking_minutes or merged_min != tier.min_booking_minutes:
            await self._check_offers_still_fit(tier, merged_min, merged_max)

        if total <= 0:
            raise ValidationException(message="Total seats must be greater than 0", error_code="INVALID_SEATS")
        if bookable > total:
            raise ValidationException(message="App bookable seats cannot exceed total seats", error_code="INVALID_SEATS")
        if active > total:
            raise ValidationException(message="Active seats cannot exceed total seats", error_code="INVALID_SEATS")

        shrinking_total_seats = update_data.total_seats is not None and update_data.total_seats < tier.total_seats
        shrinking_bookable_seats = update_data.app_bookable_seats is not None and bookable < tier.app_bookable_seats
        if tier.tier_type == TierType.ACTIVITY and (shrinking_total_seats or shrinking_bookable_seats):
            if self.booking_repo and self.unit_repo:
                # Conservative: assume any units already in maintenance
                # survive the resize (sync_units_to_quantity removes the
                # highest-numbered rows first regardless of status, so an
                # existing maintenance unit is not guaranteed to be one of
                # the ones removed) — subtracting the current maintenance
                # count keeps this check from ever under-estimating risk.
                maintenance_count = await self.unit_repo.count_in_maintenance(tier_id)
                new_effective_capacity = max(0, bookable - maintenance_count)
                conflict = await self.booking_repo.find_first_capacity_conflict(tier_id, new_capacity=new_effective_capacity)
                if conflict:
                    raise ValidationException(
                        message=f"Can't reduce quantity — {conflict.booking_reference} on {conflict.session_date} would no longer fit. Cancel or wait for that booking first.",
                        error_code="CAPACITY_REDUCTION_CONFLICT"
                    )

        if update_data.platform is not None or update_data.model is not None:
            effective_platform = update_data.platform if update_data.platform is not None else tier.platform
            effective_model = update_data.model if update_data.model is not None else tier.model
            effective_is_custom = update_data.is_custom_model if update_data.is_custom_model is not None else False
            try:
                derived_specs, suggested_name = derive_tier_display(effective_platform, effective_model, effective_is_custom)
            except ValueError as e:
                raise ValidationException(message=str(e), error_code="INVALID_PLATFORM_MODEL")
            # Only trust the derived specs/name when a real platform AND model
            # are both actually in play. derive_tier_display silently returns
            # a placeholder ({}, "Gaming Station") when either argument is
            # None — a single-field PATCH (e.g. {"platform": "pc"} with no
            # model, on a tier whose model is still NULL) would otherwise wipe
            # real specs and rename the tier to that placeholder even though
            # this path never gave the helper a complete platform+model pair
            # (final-review.md I4).
            if effective_platform is not None and effective_model is not None:
                # Mirrors add_hardware_tier's final_specs rule: once a
                # platform+model pair is effective, derived specs always win
                # (even over an explicit specs:{} sent alongside them in the
                # same PATCH), so changing platform can never silently leave
                # stale/empty specs.
                update_data.specs = derived_specs
                # An explicitly-supplied, non-blank name in this PATCH must
                # survive. No current consumer sends `name` on this route, and
                # the tiers page resends the tier's unchanged platform+model
                # on every edit (even a plain price/seat change) — so without
                # this guard the derived name would silently overwrite an
                # owner-authored name (e.g. "VIP Zone") on every save (I7,
                # re-review finding Important 1). Only fall back to the fresh
                # derived name when platform or model actually changed from
                # what the tier already had (first-time assignment or a real
                # platform switch); otherwise keep the tier's existing name.
                if not (update_data.name and update_data.name.strip()):
                    platform_or_model_changed = (
                        effective_platform != tier.platform or effective_model != tier.model
                    )
                    # A name the owner chose (or renamed on the Counter, "PS5 Sofa") is theirs: switching the variant or
                    # its price must never put the default back. A different platform, or a name that is still the automatic one, follows the model.
                    try:
                        old_auto = derive_tier_display(tier.platform, tier.model, bool(getattr(tier, "is_custom_model", False)))[1]                             if (tier.platform is not None and tier.model is not None) else None
                    except ValueError:
                        old_auto = None
                    name_is_custom = bool(tier.name) and tier.name != old_auto and tier.name != "Gaming Station"
                    platform_changed = effective_platform != tier.platform
                    if platform_changed or (platform_or_model_changed and not name_is_custom):
                        update_data.name = suggested_name
                    else:
                        update_data.name = tier.name or suggested_name

        update_dict = update_data.model_dump(exclude_unset=True)

        if update_dict.get("fps_overrides") is not None:
            update_dict["fps_overrides"] = {
                k: int(v) for k, v in update_dict["fps_overrides"].items() if 1 <= int(v) <= 1000
            }
        removed_photo_urls: list = []
        if update_dict.get("photos") is not None:
            from app.services.storage_service import key_from_url
            seen: list = []
            for url in update_dict["photos"]:
                key = key_from_url(url) if isinstance(url, str) else None
                # Only this café's own uploads: nobody can point a setup at someone else's file.
                if not key or not key.startswith(f"cafes/{tier.cafe_id}/"):
                    raise ValidationException(message="That photo doesn't belong to your café.", error_code="TIER_PHOTO_NOT_YOURS")
                if url not in seen:
                    seen.append(url)
            update_dict["photos"] = seen
            removed_photo_urls = [u for u in (tier.photos or []) if u not in seen]
        eff_room = update_dict.get("is_room", tier.is_room)
        if eff_room:
            eff_plat = update_data.platform if update_data.platform is not None else tier.platform
            eff_plat = getattr(eff_plat, "value", eff_plat)
            if tier.tier_type == TierType.ACTIVITY or eff_plat != "pc":
                raise ValidationException(message="A private cabin is only for PC setups.", error_code="ROOM_NEEDS_PC")
            update_dict["coop_enabled"] = True

        if "taxonomy_key" in update_dict or "attributes" in update_dict:
            try:
                new_key = taxonomy.validate_key(update_dict.get("taxonomy_key", tier.taxonomy_key))
                if "attributes" in update_dict and update_dict["attributes"] is not None:
                    new_attrs = taxonomy.validate_attributes(new_key, update_dict["attributes"])
                elif taxonomy.activity_key_for(new_key) != taxonomy.activity_key_for(tier.taxonomy_key):
                    new_attrs = {}  # details belong to the old activity; start clean
                else:
                    new_attrs = tier.attributes or {}
            except ValueError as e:
                raise ValidationException(message=str(e), error_code="INVALID_TAXONOMY")
            update_dict["taxonomy_key"] = new_key
            update_dict["attributes"] = new_attrs
        if "length_prices" in update_dict:
            # JSON keys are strings; null clears them like {} does.
            update_dict["length_prices"] = {str(m): p for m, p in sorted((update_dict["length_prices"] or {}).items())}
        if update_dict.get("game_prices", 0) is None:
            update_dict["game_prices"] = {}
        # The repository skips None values, so an owner clearing one of these
        # (back to "worked out from the hourly rate" / "8 hours" / "standard
        # start") never stuck. Clear them on the locked row directly; the
        # repository's commit below saves it.
        for field in ("default_booking_minutes", "price_15m", "price_30m", "coop_price_30m", "max_booking_minutes", "refresh_rate_hz"):
            if field in update_dict and update_dict[field] is None:
                setattr(tier, field, None)
        individual_units = update_dict.pop("individual_units", None)
        updated = await self.tier_repo.update(tier_id, update_dict)

        if removed_photo_urls:
            from app.services.storage_service import key_from_url, delete_object
            for url in removed_photo_urls:
                key = key_from_url(url)
                if key:
                    try:
                        delete_object(key)
                    except Exception:  # the setup is already saved; a failed cleanup must not fail it
                        pass

        if updated.tier_type == TierType.ACTIVITY and self.unit_repo:
            label = updated.activity_kind or updated.name or "Unit"
            if individual_units is True:
                await self.unit_repo.sync_units_to_quantity(updated.id, updated.total_seats, label)
            elif individual_units is False:
                # Pooled: one shared count, no named units.
                await self.unit_repo.sync_units_to_quantity(updated.id, 0, label)
            elif "total_seats" in update_dict:
                existing_units = await self.unit_repo.list_by_tier(updated.id)
                if existing_units:  # only individual-unit-mode tiers ever have rows here
                    await self.unit_repo.sync_units_to_quantity(updated.id, updated.total_seats, label)

        warning = self._validate_preset_specs(updated.preset_category, updated.specs)
        rating = compute_rating(updated.specs) if updated.tier_type == TierType.GAMING else None

        res = HardwareTierResponse.model_validate(updated)
        res.performance_rating = rating
        res.warning = warning
        res.active_promotion = None
        return res

    async def get_tier(self, tier_id: UUID) -> HardwareTierResponse:
        tier = await self.tier_repo.get_by_id(tier_id)
        if not tier:
            raise NotFoundException(message="Hardware tier not found", error_code="TIER_NOT_FOUND")
        
        warning = self._validate_preset_specs(tier.preset_category, tier.specs)
        rating = compute_rating(tier.specs) if tier.tier_type == TierType.GAMING else None
        
        res = HardwareTierResponse.model_validate(tier)
        res.performance_rating = rating
        res.warning = warning
        res.active_promotion = None
        return res

    async def get_cafe_tiers(self, cafe_id: UUID) -> List[HardwareTierResponse]:
        tiers = await self.tier_repo.get_by_cafe(cafe_id, active_only=True)

        active_promos = []
        if self.promo_repo:
            promo_service = PromotionService(self.promo_repo, tier_repo=self.tier_repo)
            active_promos = await promo_service.get_active_promotions_for_cafe(cafe_id)

        units_by_tier = await self.unit_repo.list_by_tier_ids([t.id for t in tiers]) if self.unit_repo and tiers else {}

        result: List[HardwareTierResponse] = []
        for t in tiers:
            warning = self._validate_preset_specs(t.preset_category, t.specs)
            rating = compute_rating(t.specs) if t.tier_type == TierType.GAMING else None
            
            r = HardwareTierResponse.model_validate(t)
            r.performance_rating = rating
            r.warning = warning
            r.tracking_mode = "individual" if (t.tier_type == TierType.ACTIVITY and units_by_tier.get(t.id)) else "pooled"
            
            matching_promo = PromotionService.pick_for_tier(active_promos, t.id, t.name)
            r.active_promotion = matching_promo
            result.append(r)

        return result

    list_cafe_tiers = get_cafe_tiers
