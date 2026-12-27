import re
import string
import random
import math
from app.core import taxonomy
from app.models.hardware_tier import TierType
from app.core.demo import DEMO_SLUG_PREFIX
from decimal import Decimal
from typing import List, Optional, Dict, Any
from uuid import UUID, uuid4
from datetime import datetime, timezone, timedelta, date, time

from app.core.time import IST, session_end_ist
from app.core.duration import length_text, tier_allowed_minutes
from app.services.checkout_maths import checkout_money, first_booking_offer_for
from app.services.pricing_service import base_price, has_game_price, tier_for_game
from app.repositories.booking_repository import BookingRepository
from app.repositories.cafe_repository import CafeRepository
from app.repositories.hardware_tier_repository import HardwareTierRepository
from app.services.promotion_service import PromotionService
from app.schemas.booking import BookingCreateRequest, BookingResponse, BookingCancelRequest, QuoteRequest, QuoteResponse
from app.services.pricing_service import base_price_for_minutes
from app.models.booking import Booking, BookingStatus
from app.models.user import User, UserRole
from app.models.cafe import VerificationStatus
from app.models.platform_fee import PlatformFee
from app.repositories.platform_settings_repository import PlatformSettingsRepository
from app.core.exceptions import NotFoundException, ForbiddenException, ValidationException
from app.services.cafe_notifier import CafeNotifier
import logging

logger = logging.getLogger(__name__)

class BookingService:
    def __init__(
        self,
        booking_repo: BookingRepository,
        cafe_repo: Optional[CafeRepository] = None,
        tier_repo: Optional[HardwareTierRepository] = None,
        promo_service: Optional[PromotionService] = None
    ):
        self.booking_repo = booking_repo
        self.cafe_repo = cafe_repo
        self.tier_repo = tier_repo
        self.promo_service = promo_service

    @staticmethod
    def _check_group_fits(tier, players: int, units: int) -> None:
        cap = taxonomy.players_cap(tier.attributes)
        if cap and players > cap * units:
            raise ValidationException(
                message=f"This fits up to {cap} players per booked unit; "
                        f"you booked {units}, which takes {cap * units}.",
                error_code="TOO_MANY_PLAYERS",
            )

    def _generate_reference(self) -> str:
        year = datetime.now(timezone.utc).year
        random_suffix = ''.join(random.choices(string.ascii_uppercase + string.digits, k=6))
        return f"GC-{year}-{random_suffix}"

    async def create_booking(self, gamer_id: UUID, booking_in: BookingCreateRequest,
                             base_amount_override: Optional[Decimal] = None, cafe_said_yes: bool = False) -> BookingResponse:
        """`base_amount_override` is for server-side callers only (an Allowed GTA 6 request is priced from the
        café's GTA 6 listing); it is never part of the public request body.
        `cafe_said_yes`: an admin already checked this slot with the café, so an ask-first café may be booked."""
        # Validate Cafe
        cafe = None
        if self.cafe_repo:
            cafe = await self.cafe_repo.get_by_id(booking_in.cafe_id)
            if not cafe or cafe.verification_status != VerificationStatus.VERIFIED or not cafe.is_active:
                raise ValidationException(message="Café is not available for booking", error_code="CAFE_NOT_AVAILABLE")
            if cafe.is_emergency_mode:
                raise ValidationException(message="Café is currently in emergency mode and not accepting new bookings", error_code="EMERGENCY_MODE_ACTIVE")
            if cafe.bookings_paused:
                raise ValidationException(message="Café is currently not accepting new bookings", error_code="BOOKINGS_PAUSED")
            # Listed by KHEL-O from research; the venue has not agreed to take
            # bookings yet. Checked before tier validation so the refusal names
            # the real reason instead of blaming a missing hardware tier.
            if cafe.is_lead_listing:
                raise ValidationException(message="This café isn't taking bookings on KHEL-O yet.", error_code="LEAD_LISTING_NOT_BOOKABLE")
            if (cafe.slug or "").startswith(DEMO_SLUG_PREFIX):
                raise ValidationException(message="This is a demo café and can't be booked.", error_code="DEMO_NOT_BOOKABLE")
            effective_stations = cafe.bookable_stations if cafe.bookable_stations > 0 else (cafe.total_seats or 10)
            if effective_stations <= 0:
                raise ValidationException(message="Café has no bookable stations available", error_code="NO_BOOKABLE_STATIONS")

        # Validate Hardware Tier
        if not self.tier_repo:
            raise ValidationException(message="Hardware tier repository missing", error_code="INTERNAL_ERROR")

        tier = await self.tier_repo.get_by_id(booking_in.hardware_tier_id)
        if not tier or str(tier.cafe_id) != str(booking_in.cafe_id) or not tier.is_active:
            raise ValidationException(message="Selected hardware tier is not available", error_code="TIER_NOT_AVAILABLE")

        # Time Validation — all submitted times are IST (UTC+5:30)
        now_ist = datetime.now(IST)
        start_datetime = datetime.combine(booking_in.session_date, booking_in.start_time).replace(tzinfo=IST)

        # A slot can be booked right up to its start (11:30 PM at 11:29 PM): no lead time.
        if start_datetime <= now_ist:
            raise ValidationException(
                message="That start time has already passed. Pick a later time.",
                error_code="INVALID_START_TIME"
            )

        duration_minutes = round(booking_in.duration_hours * 60)
        # Only 15, 30, 60, then 30-minute steps up to the setup's longest
        # booking (8 hours unless the owner set less) — e.g. 45 min and 1h15
        # are never valid. See app/core/duration.py.
        if duration_minutes not in tier_allowed_minutes(tier):
            raise ValidationException(message=self._length_rule_text(tier), error_code="INVALID_DURATION")

        end_datetime = start_datetime + timedelta(hours=booking_in.duration_hours)
        end_time = end_datetime.time()

        # Overnight sessions (end_time <= start_time, e.g. 22:30 -> 00:30) are
        # not yet supported: the capacity overlap query in
        # booking_repository.get_overlapping_bookings_count compares
        # start_time/end_time as pure wall-clock values with no date
        # component, so two overnight bookings that both wrap past midnight
        # never register as overlapping and capacity can be oversold. Until
        # that query is made date-aware, refuse the booking outright rather
        # than risk taking payment for a slot that can't be honoured.
        if end_time <= booking_in.start_time:
            raise ValidationException(
                message="This session would run past midnight, which isn't supported yet. "
                        "Please choose a start time and duration that stay within the same day.",
                error_code="OVERNIGHT_BOOKING_UNSUPPORTED"
            )

        seats_requested = getattr(booking_in, 'seats_count', 1)
        players = booking_in.players_count or seats_requested
        # Set only for a cabin: fixed-price deals check it matches their group size.
        room_players = players if getattr(tier, 'is_room', False) else None
        # Tables, lanes and rooms are priced per unit, never per person. The
        # group size only has to fit what the owner says one unit takes.
        is_activity = tier.tier_type == TierType.ACTIVITY.value
        if is_activity:
            self._check_group_fits(tier, players, seats_requested)
        self._check_room_is_one_unit(tier, seats_requested)
        # Co-op: more people than consoles means friends share ONE console.
        is_coop = (not is_activity) and players > seats_requested
        if is_coop:
            if not getattr(tier, 'coop_enabled', False):
                raise ValidationException(message="This setup doesn't allow sharing a console", error_code="COOP_NOT_ALLOWED")
            if seats_requested != 1 or players > int(tier.coop_max_players or 2):
                is_room = bool(getattr(tier, 'is_room', False))
                raise ValidationException(
                    message=(
                        f"Up to {tier.coop_max_players} PCs fit in one cabin here"
                        if is_room
                        else f"Up to {tier.coop_max_players} players can share one console here"
                    ),
                    error_code="COOP_TOO_MANY_PLAYERS"
                )

        # A pay link from the café's Counter: their reservation is this customer's seat, so it must not count against them.
        from app.services import counter_service as _csvc
        claimed_holds, replaced_booking = [], None
        if getattr(booking_in, "counter_hold", None):
            claimed_holds, replaced_booking = await _csvc.claim_holds(
                self.booking_repo.db, booking_in.counter_hold, booking_in.cafe_id, tier.id, gamer_id)
        # An ask-first café is booked only once an admin has its yes, or through the café's own Counter link.
        if cafe is not None and getattr(cafe, "ask_first", False) is True and not (cafe_said_yes or claimed_holds or replaced_booking):
            raise ValidationException(message="We check with this café first. Tap Ask for this slot and pay after they say yes.", error_code="ASK_FIRST")
        _hold_token = _csvc.HOLD_EXCLUDE.set(frozenset(h.id for h in claimed_holds)) if claimed_holds else None
        _book_token = _csvc.BOOKING_EXCLUDE.set(replaced_booking) if replaced_booking else None

        # Seat Availability Checking (with locking) - uses tier app_bookable_seats for inventory
        try:
            overlapping_count, capacity = await self.booking_repo.get_overlapping_bookings_count_with_lock(
                tier_id=tier.id,
                session_date=booking_in.session_date,
                start_time=booking_in.start_time,
                end_time=end_time,
                use_cafe_capacity=False,
                cafe_id=booking_in.cafe_id
            )
        finally:
            if _hold_token is not None:
                _csvc.HOLD_EXCLUDE.reset(_hold_token)
            if _book_token is not None:
                _csvc.BOOKING_EXCLUDE.reset(_book_token)

        if overlapping_count + seats_requested > capacity:
            raise ValidationException(
                message=f"Requested {seats_requested} seat(s) exceeds remaining capacity ({capacity - overlapping_count} available)",
                error_code="SLOT_OVERCAPACITY"
            )
        
        gamer_daily_seats = await self.booking_repo.get_gamer_daily_seats_count(
            gamer_id=gamer_id,
            cafe_id=booking_in.cafe_id,
            session_date=booking_in.session_date
        )
        
        if gamer_daily_seats + seats_requested > 60:
            raise ValidationException(
                message=f"Exceeded maximum cumulative booking limit of 60 seats per user per venue per day (you have {gamer_daily_seats} seats booked)",
                error_code="USER_DAILY_LIMIT_EXCEEDED"
            )

        # Financial Math (Decimal) & Promotion Application
        duration = Decimal(str(booking_in.duration_hours))
        # A game with its own price on this setup (GTA 6) is charged that price. A "₹99 for 1 hour" deal is a price for
        # the setup's normal rate, so it never replaces a game's own price.
        priced = tier_for_game(tier, booking_in.game)
        set_price_deals = not has_game_price(tier, booking_in.game)
        base_amount = base_price(priced, booking_in.duration_hours, players=players, is_coop=is_coop, seats=seats_requested)
        if base_amount_override is not None:
            base_amount = base_amount_override

        discount_amount = Decimal('0.00')
        # promotion_id wins if both are somehow present — it's the
        # auto-applied-at-checkout offer path already validated client-side;
        # promo_code is the KHELO code path (typed in or from a QR deep
        # link). Resolving the code to a promotion_id here is just a lookup —
        # apply_promotion_to_booking below still does the one authoritative,
        # row-locked re-validation regardless of which path supplied the id.
        # A code may open a link-only campaign ("Founders' price"): then the best
        # offer inside it for this slot is picked below, and only the campaign's
        # own code can unlock its offers.
        campaign = None
        if booking_in.promo_code and self.promo_service:
            campaign = await self.promo_service.resolve_campaign(
                booking_in.promo_code, booking_in.cafe_id, user_id=gamer_id, seats=seats_requested,
            )
        if campaign is None and self.promo_service:
            # A reward they earned that needs no code (the checked-in thank-you).
            campaign = await self.promo_service.automatic_reward(booking_in.cafe_id, gamer_id, seats_requested)
        campaign_id = campaign.id if campaign is not None else None

        resolved_promotion_id = booking_in.promotion_id
        if not resolved_promotion_id and booking_in.promo_code and campaign is None:
            if not self.promo_service:
                raise ValidationException(message="Promotion service missing", error_code="INTERNAL_ERROR")
            resolved_promotion_id = await self.promo_service.resolve_code_to_promotion_id(
                code=booking_in.promo_code,
                cafe_id=booking_in.cafe_id,
            )

        # No offer chosen and no code: the best offer for this exact slot
        # applies on its own, the same one checkout's quote already showed.
        # Offers are automatic; a code only picks or unlocks one on purpose.
        if not resolved_promotion_id and self.promo_service:
            auto_promo, _auto_discount, _h, _m = await self.promo_service.get_best_quote_offer(
                cafe_id=booking_in.cafe_id,
                tier_id=booking_in.hardware_tier_id,
                base_amount=base_amount,
                session_datetime=start_datetime,
                duration_hours=duration,
                seats_count=seats_requested,
                is_coop=is_coop,
                campaign_id=campaign_id,
                room_players=room_players,
                set_price_deals=set_price_deals,
            )
            if auto_promo is not None:
                resolved_promotion_id = auto_promo.id

        if resolved_promotion_id:
            if not self.promo_service:
                raise ValidationException(message="Promotion service missing", error_code="INTERNAL_ERROR")
            discount_amount = await self.promo_service.apply_promotion_to_booking(
                promotion_id=resolved_promotion_id,
                cafe_id=booking_in.cafe_id,
                tier_id=booking_in.hardware_tier_id,
                base_amount=base_amount,
                session_datetime=start_datetime,  # IST-aware — promo hour/day
                # windows are café-local, and this is the actual booked slot,
                # not "now" (see promotion_service.apply_promotion_to_booking)
                duration_hours=duration,
                seats_count=seats_requested,
                is_coop=is_coop,
                campaign_id=campaign_id,
                gamer_id=gamer_id,
                room_players=room_players,
                set_price_deals=set_price_deals,
            )

        subtotal = base_amount - discount_amount
        # Single combined platform service fee, Super Admin-controlled via
        # PlatformSetting.platform_fee_percentage (Admin → Platform Settings).
        # Stored in the `gateway_fee` column for backward compatibility; the old
        # separate flat convenience fee is retired (kept at 0, not removed from
        # the schema, so historical bookings still read correctly). The rate
        # actually applied is snapshotted onto PlatformFee.fee_percentage_applied
        # below — a later admin rate change must never alter what this booking
        # is shown to have paid.
        platform_settings = await PlatformSettingsRepository(self.booking_repo.db).get_or_create()
        service_fee_percent = Decimal(str(platform_settings.platform_fee_percentage))
        # KHEL-O's ₹1 price drop and the first-booking launch offer (no booking
        # fee) — see services/checkout_maths.py. The café's share stays `subtotal`.
        first_offer = await first_booking_offer_for(self.booking_repo.db, gamer_id)
        money = checkout_money(subtotal, service_fee_percent, first_offer)
        gateway_fee = money.booking_fee
        convenience_fee = Decimal('0.00')
        total_amount = money.total + convenience_fee

        booking_ref = self._generate_reference()

        booking_dict = {
            "id": uuid4(),
            "booking_reference": booking_ref,
            "gamer_id": gamer_id,
            "cafe_id": booking_in.cafe_id,
            "hardware_tier_id": booking_in.hardware_tier_id,
            "session_date": booking_in.session_date,
            "start_time": booking_in.start_time,
            "end_time": end_time,
            "duration_hours": float(duration),
            "seats_count": seats_requested,
            "players_count": players,
            "base_amount": float(base_amount),
            "discount_amount": float(discount_amount),
            "gateway_fee": float(gateway_fee),
            "convenience_fee": float(convenience_fee),
            "total_amount": float(total_amount),
            "khelo_discount": float(money.khelo_discount),
            "first_booking_offer": money.first_booking_offer,
            "status": BookingStatus.PENDING_PAYMENT,
            "promotion_id": resolved_promotion_id,
            "notes": booking_in.notes,
            "game": booking_in.game
        }

        created = await self.booking_repo.create(booking_dict)
        for _h in claimed_holds:
            _h.linked_booking_id = created.id  # committed with the fee record below

        # Create Platform Fee record
        platform_fee_dict = {
            "id": uuid4(),
            "booking_id": created.id,
            "convenience_fee": float(convenience_fee),
            "gateway_fee": float(gateway_fee),
            "fee_percentage_applied": float(service_fee_percent),
            "tds_amount": 0.00,
            "owner_settlement_amount": float(subtotal)
        }
        fee_obj = PlatformFee(**platform_fee_dict)
        self.booking_repo.db.add(fee_obj)
        await self.booking_repo.db.commit()

        # The offer is not counted as redeemed yet: that happens when the
        # payment succeeds (BookingRepository.update recounts it).

        await self._alert_admins_started(created, gamer_id)
        return BookingResponse.model_validate(created)

    async def _alert_admins_started(self, booking, gamer_id: UUID) -> None:
        """Every booking someone starts reaches the admin phones (who, where, what, when). Best effort, never blocks the booking."""
        try:
            from app.models.cafe import Cafe
            from app.models.hardware_tier import HardwareTier
            from app.models.user import User
            from app.services.admin_alerts import alert_admins
            db = self.booking_repo.db
            gamer = await db.get(User, gamer_id)
            if gamer is not None and (gamer.email or "").startswith("khelo.demo."):
                return
            cafe = await db.get(Cafe, booking.cafe_id)
            tier = await db.get(HardwareTier, booking.hardware_tier_id)
            who = ((gamer.full_name if gamer else "") or "A player").split(" (")[0].split()[0]
            phone = f" ({gamer.phone_number})" if gamer and gamer.phone_number else ""
            await alert_admins(
                db, "New booking started",
                f"{who}{phone} · {cafe.name if cafe else 'a café'} · {tier.name if tier else ''}"
                f" · {booking.session_date:%a %d %b} {booking.start_time:%H:%M}-{booking.end_time:%H:%M} · Rs {int(booking.total_amount)}",
                "/admin/bookings", dedupe=f"booked:{booking.id}")
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"admin new-booking alert failed: {exc}")

    async def get_quote(self, quote_in: 'QuoteRequest', gamer_id: Optional[UUID] = None,
                        base_amount_override: Optional[Decimal] = None) -> 'QuoteResponse':
        """Read-only price/eligibility preview for checkout — same math as
        create_booking (base_price, allowed lengths, fee, auto-picked
        offer), no booking is created and nothing is written. This is what
        makes the price checkout shows match what create_booking actually
        charges: both call the same pricing/promotion code."""
        if not self.tier_repo:
            raise ValidationException(message="Hardware tier repository missing", error_code="INTERNAL_ERROR")
        tier = await self.tier_repo.get_by_id(quote_in.hardware_tier_id)
        if not tier or str(tier.cafe_id) != str(quote_in.cafe_id) or not tier.is_active:
            raise ValidationException(message="Selected hardware tier is not available", error_code="TIER_NOT_AVAILABLE")

        allowed = tier_allowed_minutes(tier)
        duration_minutes = round(quote_in.duration_hours * 60)
        if duration_minutes not in allowed:
            raise ValidationException(message=self._length_rule_text(tier), error_code="INVALID_DURATION")

        seats_requested = quote_in.seats_count
        players = quote_in.players_count or seats_requested
        room_players = players if getattr(tier, 'is_room', False) else None
        is_activity = tier.tier_type == TierType.ACTIVITY.value
        if is_activity:
            self._check_group_fits(tier, players, seats_requested)
        self._check_room_is_one_unit(tier, seats_requested)
        is_coop = (not is_activity) and players > seats_requested

        start_datetime = datetime.combine(quote_in.session_date, quote_in.start_time).replace(tzinfo=IST)
        duration = Decimal(str(quote_in.duration_hours))
        priced = tier_for_game(tier, quote_in.game)
        set_price_deals = not has_game_price(tier, quote_in.game)
        base_amount = base_price(priced, quote_in.duration_hours, players=players, is_coop=is_coop, seats=seats_requested)
        if base_amount_override is not None:
            base_amount = base_amount_override   # a confirmed-slot link: same price claiming it will charge

        discount_amount = Decimal('0.00')
        applied_offer = None
        offer_hint = None
        offer_note = None
        available_offers = []

        if self.promo_service:
            # A code that opens a link-only campaign unlocks its offers for this
            # quote. A full campaign unlocks nothing, and we say so plainly.
            campaign = None
            campaign_full = False
            if quote_in.promo_code:
                campaign = await self.promo_service.resolve_campaign(
                    quote_in.promo_code, quote_in.cafe_id, user_id=gamer_id, seats=seats_requested,
                )
                if campaign is not None:
                    campaign_full = (await self.promo_service.campaign_status(campaign))["full"]
            if campaign is None:
                campaign = await self.promo_service.automatic_reward(quote_in.cafe_id, gamer_id, seats_requested)
            campaign_id = campaign.id if campaign is not None and not campaign_full else None

            eligible, hint_promo, hint_message, hint_minutes = await self.promo_service.list_eligible_offers(
                cafe_id=quote_in.cafe_id,
                tier_id=quote_in.hardware_tier_id,
                base_amount=base_amount,
                session_datetime=start_datetime,
                duration_hours=duration,
                seats_count=seats_requested,
                is_coop=is_coop,
                campaign_id=campaign_id,
                room_players=room_players,
                set_price_deals=set_price_deals,
            )

            # A customer-chosen offer (tapped, or typed as a code) wins if it
            # really applies to this slot. If it doesn't, say why in one plain
            # sentence and fall back to the best automatic offer, so a stale
            # choice never leaves the customer paying full price by surprise.
            resolved_promotion_id = quote_in.promotion_id
            if campaign_full:
                offer_note = f"All the {campaign.name} spots are claimed."
            elif not resolved_promotion_id and quote_in.promo_code and campaign is None:
                try:
                    resolved_promotion_id = await self.promo_service.resolve_code_to_promotion_id(
                        code=quote_in.promo_code, cafe_id=quote_in.cafe_id
                    )
                except ValidationException as e:
                    offer_note = e.message if e.error_code == "REWARD_LOCKED" else "That code isn't valid for this café."

            chosen = None
            if resolved_promotion_id:
                chosen = next(((p, d) for p, d in eligible if str(p.id) == str(resolved_promotion_id)), None)
                if chosen is None and offer_note is None and not set_price_deals:
                    offer_note = f"That offer isn't for {(quote_in.game or 'this game').strip()}, which has its own price here."
                elif chosen is None and offer_note is None:
                    offer_note = await self._why_offer_unavailable(
                        resolved_promotion_id, quote_in.cafe_id, quote_in.hardware_tier_id,
                        base_amount, start_datetime, duration, seats_requested, is_coop,
                        room_players=room_players,
                    )
            if chosen is None and eligible:
                chosen = eligible[0]

            if chosen is not None:
                promo, discount_amount = chosen
                applied_offer = (promo, self._offer_label(promo))
            elif hint_promo is not None:
                offer_hint = (hint_promo, hint_message, hint_minutes)

            from app.services.promotion_service import schedule_text
            from app.schemas.booking import OfferOption
            for p, d in eligible:
                available_offers.append(OfferOption(
                    id=p.id,
                    title=p.title,
                    label=self._offer_label(p),
                    discount_amount=float(d),
                    slots_remaining=(p.max_uses - p.current_uses) if p.max_uses is not None else None,
                    when=schedule_text(p),
                ))

        subtotal = base_amount - discount_amount
        platform_settings = await PlatformSettingsRepository(self.booking_repo.db).get_or_create()
        service_fee_percent = Decimal(str(platform_settings.platform_fee_percentage))
        first_offer = await first_booking_offer_for(self.booking_repo.db, gamer_id)
        money = checkout_money(subtotal, service_fee_percent, first_offer)
        platform_fee = money.booking_fee
        total = money.total

        from app.schemas.booking import QuoteResponse, AppliedOffer, OfferHint

        prices_by_minutes = {
            m: float(base_price_for_minutes(priced, m, players=players, is_coop=is_coop, seats=seats_requested))
            for m in allowed
        }

        return QuoteResponse(
            base_amount=float(base_amount),
            discount_amount=float(discount_amount),
            subtotal=float(subtotal),
            platform_fee=float(platform_fee),
            total=float(total),
            applied_offer=AppliedOffer(
                id=applied_offer[0].id,
                title=applied_offer[0].title,
                label=applied_offer[1],
                play_mode=getattr(applied_offer[0], 'play_mode', None) or 'any',
            ) if applied_offer else None,
            offer_hint=OfferHint(id=offer_hint[0].id, title=offer_hint[0].title, message=offer_hint[1], suggested_minutes=offer_hint[2]) if offer_hint else None,
            available_offers=available_offers,
            offer_note=offer_note,
            allowed_minutes=allowed,
            prices_by_minutes=prices_by_minutes,
            khelo_discount=float(money.khelo_discount),
            session_price=float(money.session_price),
            platform_fee_before_offer=float(money.fee_before_offer),
            first_booking_offer=money.first_booking_offer,
        )

    @staticmethod
    def _check_room_is_one_unit(tier, seats_requested: int) -> None:
        """A cabin is booked as ONE room however many PCs are used inside, so a
        request for several "seats" of a room means a client bug, never two cabins."""
        if getattr(tier, 'is_room', False) and seats_requested != 1:
            raise ValidationException(
                message="A cabin is booked as one room. Choose how many PCs you need inside it.",
                error_code="ROOM_ONE_UNIT",
            )

    @staticmethod
    def _length_rule_text(tier) -> str:
        allowed = tier_allowed_minutes(tier)
        return (
            f"This setup can be booked from {length_text(allowed[0])} to {length_text(allowed[-1])}, "
            "in 30-minute steps after 1 hour"
        )

    @staticmethod
    def _offer_label(promo) -> str:
        from app.services.promotion_service import offer_label
        return offer_label(promo)

    async def _why_offer_unavailable(
        self, promotion_id, cafe_id, tier_id, base_amount, start_datetime, duration, seats, is_coop,
        room_players=None,
    ) -> str:
        """One plain sentence for why the offer/code the customer picked can't
        be used on this slot ("This offer just ended." beats a raw error)."""
        promo = await self.promo_service.promo_repo.get_by_id(promotion_id)
        if not promo or str(promo.cafe_id) != str(cafe_id):
            return "That offer isn't available here."
        now = datetime.now(timezone.utc)
        if not self.promo_service._is_promotion_active(promo, now, check_window=False):
            return "This offer just ended."
        try:
            self.promo_service._evaluate_and_price(
                promo, tier_id, base_amount, start_datetime, duration, seats, is_coop, room_players=room_players,
            )
        except ValidationException as e:
            if e.error_code == "PROMOTION_INACTIVE":
                from app.services.promotion_service import schedule_text
                when = schedule_text(promo)
                return f"This offer is valid {when}." if when else "This offer isn't valid for that time."
            return e.message
        return "This offer isn't available for this booking."

    async def get_booking(self, booking_id: UUID, current_user: User) -> BookingResponse:
        booking = await self.booking_repo.get_by_id(booking_id)
        if not booking:
            raise NotFoundException(message="Booking not found", error_code="BOOKING_NOT_FOUND")

        await self._expire_if_past_due(booking)

        is_owner = False
        if current_user.role == UserRole.ADMIN or str(booking.gamer_id) == str(current_user.id):
            is_owner = True
        elif self.cafe_repo:
            cafe = await self.cafe_repo.get_by_id(booking.cafe_id)
            if cafe and str(cafe.owner_id) == str(current_user.id):
                is_owner = True

        if not is_owner:
            raise ForbiddenException(message="You do not have permission to view this booking", error_code="FORBIDDEN")

        # Auto-generate QR code for confirmed bookings if missing
        if booking.status in (BookingStatus.CONFIRMED, BookingStatus.COMPLETED) and not booking.qr_code_url:
            from app.background.qr_generator import generate_and_save_qr_code
            qr_url = generate_and_save_qr_code(
                booking_id=str(booking.id),
                booking_reference=booking.booking_reference,
                cafe_id=str(booking.cafe_id)
            )
            booking = await self.booking_repo.update(booking.id, {"qr_code_url": qr_url})

        resp = BookingResponse.model_validate(booking)
        if booking.status not in (BookingStatus.CONFIRMED, BookingStatus.COMPLETED):
            resp.qr_code_url = None

        if self.cafe_repo:
            cafe_obj = await self.cafe_repo.get_by_id(booking.cafe_id)
            if cafe_obj:
                resp.cafe_name = cafe_obj.name
                resp.cafe_address = cafe_obj.address_line1
        if self.tier_repo:
            tier_obj = await self.tier_repo.get_by_id(booking.hardware_tier_id)
            if tier_obj:
                resp.tier_name = tier_obj.name
                resp.is_room = bool(getattr(tier_obj, 'is_room', False))
                platform = getattr(tier_obj.platform, 'value', tier_obj.platform)
                resp.is_console = platform in ('playstation', 'xbox', 'nintendo') or (
                    platform is None and bool(re.search(r'(ps ?[345]|playstation|xbox)', tier_obj.name or '', re.I)))

        # Compute cancel policy
        from app.schemas.booking import CancelPolicy
        if booking.status in (BookingStatus.CANCELLED, BookingStatus.COMPLETED, BookingStatus.NO_SHOW):
            resp.cancel_policy = CancelPolicy(allowed=False, reason=f"Booking already {booking.status.value}")
        elif booking.status not in (BookingStatus.PENDING_PAYMENT, BookingStatus.CONFIRMED):
            resp.cancel_policy = CancelPolicy(allowed=False, reason=f"Booking status '{booking.status.value}' cannot be cancelled")
        else:
            start_datetime = datetime.combine(booking.session_date, booking.start_time).replace(tzinfo=IST)
            now_ist = datetime.now(IST)
            if start_datetime - now_ist < timedelta(hours=2):
                hours_left = (start_datetime - now_ist).total_seconds() / 3600
                if hours_left <= 0:
                    reason = "Cancellation window has closed — this session has already started or passed."
                else:
                    reason = f"Cancellation window has closed — bookings can only be cancelled 2+ hours before the session ({hours_left:.1f}h remaining)."
                resp.cancel_policy = CancelPolicy(allowed=False, reason=reason)
            else:
                resp.cancel_policy = CancelPolicy(allowed=True, reason="")

        return resp

    async def _expire_if_past_due(self, booking: Booking, grace_minutes: int = 15) -> None:
        """Self-heals stale bookings whenever one is read. There is no
        background scheduler in this service, so this runs lazily on every
        read path (get_booking, list_gamer_bookings).

        Two independent transitions:
        - CONFIRMED -> NO_SHOW once session end (+ grace) has passed without
          a check-in. Mirrors the manual confirmed->no_show transition owners
          can already trigger in owner_service.advance_status.
        - PENDING_PAYMENT -> FAILED once the booking's 15-minute payment TTL
          (from creation, not session time) has lapsed. Without this, a
          booking whose payment window expired keeps showing "Pay Now"
          indefinitely — payment_service already rejects late webhook
          confirmations past this TTL, but nothing previously flipped the
          booking's own status to match, so the stale action stayed visible
          even after the session itself had passed."""
        if booking.status == BookingStatus.PENDING_PAYMENT:
            created_at = booking.created_at
            if created_at.tzinfo is None:
                created_at = created_at.replace(tzinfo=timezone.utc)
            ttl_deadline = created_at + timedelta(minutes=15)
            if datetime.now(timezone.utc) < ttl_deadline:
                return
            updated = await self.booking_repo.update(booking.id, {"status": BookingStatus.FAILED})
            if updated:
                booking.status = BookingStatus.FAILED
            return

        if booking.status != BookingStatus.CONFIRMED:
            return

        # NOTE: session_end_ist internally calls datetime.combine (via
        # session_start_ist in app.core.time) — a real, unpatched datetime,
        # not this module's `datetime` name. Only "now" needs to be frozen in
        # tests, so this is safe and keeps test_booking_time_validation.py's
        # `monkeypatch.setattr(booking_service_module, "datetime", ...)`
        # working exactly as before.
        session_end = session_end_ist(booking.session_date, booking.start_time, booking.end_time)
        if datetime.now(IST) < session_end + timedelta(minutes=grace_minutes):
            return

        updated = await self.booking_repo.update(booking.id, {"status": BookingStatus.NO_SHOW})
        if updated:
            booking.status = BookingStatus.NO_SHOW

    async def list_gamer_bookings(
        self,
        gamer_id: UUID,
        status_filter: Optional[str] = None,
        page: int = 1,
        limit: int = 20
    ) -> Dict[str, Any]:
        limit = min(limit, 50)
        items_tuples, total = await self.booking_repo.get_by_gamer_id(
            gamer_id, status_filter=status_filter, page=page, limit=limit
        )
        total_pages = math.ceil(total / limit) if total > 0 else 0

        room_ids = await self.booking_repo.room_tier_ids([b.hardware_tier_id for b, *_ in items_tuples])
        responses = []
        for b, c_name, c_addr, t_name in items_tuples:
            await self._expire_if_past_due(b)
            res = BookingResponse.model_validate(b)
            res.cafe_name = c_name
            res.cafe_address = c_addr
            res.tier_name = t_name
            res.is_room = b.hardware_tier_id in room_ids
            responses.append(res)

        return {
            "items": responses,
            "total": total,
            "page": page,
            "pageSize": limit,
            "totalPages": total_pages
        }

    async def cancel_booking(self, booking_id: UUID, current_user: User, reason: Optional[str] = None) -> BookingResponse:
        booking = await self.booking_repo.get_by_id(booking_id)
        if not booking:
            raise NotFoundException(message="Booking not found", error_code="BOOKING_NOT_FOUND")

        if str(booking.gamer_id) != str(current_user.id) and current_user.role != UserRole.ADMIN:
            raise ForbiddenException(message="You can only cancel your own booking", error_code="FORBIDDEN")

        if booking.status not in (BookingStatus.PENDING_PAYMENT, BookingStatus.CONFIRMED, BookingStatus.FAILED):
            raise ValidationException(
                message=f"Cannot cancel booking with status '{booking.status.value}'",
                error_code="INVALID_BOOKING_STATUS"
            )

        was_confirmed = booking.status == BookingStatus.CONFIRMED
        
        # Cancellation window restriction ONLY applies to CONFIRMED (paid) bookings
        # PENDING_PAYMENT and FAILED bookings can be cancelled immediately without time restriction
        if was_confirmed:
            now_utc = datetime.now(timezone.utc)
            now_ist = datetime.now(IST)
            start_datetime = datetime.combine(booking.session_date, booking.start_time).replace(tzinfo=IST)

            if start_datetime - now_ist < timedelta(hours=2):
                raise ValidationException(
                    message="Cancellations are only allowed up to 2 hours before the session",
                    error_code="CANCELLATION_WINDOW_EXPIRED"
                )

        now_utc = datetime.now(timezone.utc)
        updated = await self.booking_repo.update(booking_id, {
            "status": BookingStatus.CANCELLED,
            "cancelled_at": now_utc,
            "cancellation_reason": reason
        })

        # Trigger refund for CONFIRMED (paid) bookings
        if was_confirmed:
            try:
                from app.services.payment_service import PaymentService
                from app.repositories.payment_repository import PaymentRepository
                
                payment_repo = PaymentRepository(self.booking_repo.db)
                payment_service = PaymentService(payment_repo, self.booking_repo)
                
                refund_result = await payment_service.process_refund(booking_id, current_user.id)
                if refund_result.get("status") == "refund_api_failed":
                    logger.error(f"Refund FAILED for cancelled booking {booking_id} — needs manual processing: {refund_result}")
                else:
                    logger.info(f"Refund initiated for booking {booking_id}: {refund_result}")
            except Exception as e:
                logger.error(f"Failed to process refund for booking {booking_id}: {e}")
                # Booking is still cancelled, but refund may need manual processing

        await CafeNotifier().notify_cafe(
            self.booking_repo.db,
            cafe_id=booking.cafe_id,
            title="Booking cancelled",
            message=f"Booking {booking.booking_reference} for {booking.session_date} was cancelled by the customer.",
            notification_type="booking_cancelled",
            link=f"/owner/bookings?ref={booking.booking_reference}",
            dedupe_key=f"booking_cancelled:{booking.id}",
        )

        return BookingResponse.model_validate(updated)
