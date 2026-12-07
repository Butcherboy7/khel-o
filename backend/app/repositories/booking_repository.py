from typing import List, Optional, Tuple, Any
from uuid import UUID
from decimal import Decimal
from datetime import date, time, datetime, timezone, timedelta
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, and_, or_

from app.models.booking import Booking, BookingStatus, SEAT_HOLDING_STATUSES
from app.models.user import User
from app.models.cafe import Cafe
from app.models.hardware_tier import HardwareTier
from app.models.hardware_tier_unit import HardwareTierUnit, UnitStatus
from app.models.platform_fee import PlatformFee
from app.models.payment import Payment, PaymentStatus
from app.repositories.base import BaseRepository
from app.core.time import now_ist, session_end_ist

class BookingRepository(BaseRepository[Booking]):
    def __init__(self, db: AsyncSession):
        super().__init__(Booking, db)

    async def get_by_id(self, booking_id: UUID) -> Optional[Booking]:
        result = await self.db.execute(select(Booking).where(Booking.id == booking_id))
        return result.scalars().first()

    async def get_by_id_with_lock(self, booking_id: UUID) -> Optional[Booking]:
        """Row-locked fetch — used for check-in, where two staff scanning the
        same pass at the same instant must be serialized rather than one
        silently overwriting the other's checked_in_by/checked_in_at."""
        result = await self.db.execute(
            select(Booking).where(Booking.id == booking_id).with_for_update()
        )
        return result.scalars().first()

    async def get_by_reference(self, reference: str) -> Optional[Booking]:
        result = await self.db.execute(select(Booking).where(Booking.booking_reference == reference))
        return result.scalars().first()

    async def search_checkin_candidates(
        self, cafe_id: UUID, query: str, session_date: date, limit: int = 10
    ) -> List[Tuple[Booking, str, Optional[str]]]:
        """Manual check-in lookup fallback: match today's bookings at this
        café by gamer name, phone, or reference — scoped to one café and one
        day, never a global user search, so a staff member can't browse
        customer data outside their own venue's shift."""
        like = f"%{query.strip()}%"
        stmt = (
            select(Booking, User.full_name, User.phone_number)
            .join(User, Booking.gamer_id == User.id)
            .where(
                Booking.cafe_id == cafe_id,
                Booking.session_date == session_date,
                Booking.status.in_([BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN]),
                or_(
                    User.full_name.ilike(like),
                    User.phone_number.ilike(like),
                    Booking.booking_reference.ilike(like),
                ),
            )
            .order_by(Booking.start_time)
            .limit(limit)
        )
        result = await self.db.execute(stmt)
        return [(row[0], row[1], row[2]) for row in result.all()]

    async def get_by_gamer_id(
        self,
        gamer_id: UUID,
        status_filter: Optional[str] = None,
        page: int = 1,
        limit: int = 20
    ) -> Tuple[List[Tuple[Booking, str, str, str]], int]:
        stmt = select(
            Booking,
            Cafe.name.label("cafe_name"),
            Cafe.address_line1.label("cafe_address"),
            HardwareTier.name.label("tier_name")
        ).outerjoin(
            Cafe, Booking.cafe_id == Cafe.id
        ).outerjoin(
            HardwareTier, Booking.hardware_tier_id == HardwareTier.id
        ).where(Booking.gamer_id == gamer_id)

        if status_filter:
            stmt = stmt.where(Booking.status == status_filter)

        stmt = stmt.order_by(Booking.created_at.desc())

        count_stmt = select(func.count()).select_from(stmt.subquery())
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar() or 0

        offset = (page - 1) * limit
        paginated_stmt = stmt.offset(offset).limit(limit)
        result = await self.db.execute(paginated_stmt)
        rows = result.all()

        items = []
        for row in rows:
            b, c_name, c_addr, t_name = row[0], row[1] or "Gaming Cafe", row[2] or "", row[3] or "Hardware Tier"
            items.append((b, c_name, c_addr, t_name))

        return items, total

    get_by_gamer = get_by_gamer_id

    async def get_by_cafe_id(self, cafe_id: UUID, page: int = 1, limit: int = 20) -> Tuple[List[Booking], int]:
        stmt = select(Booking).where(Booking.cafe_id == cafe_id).order_by(Booking.created_at.desc())
        
        count_stmt = select(func.count()).select_from(stmt.subquery())
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar() or 0

        offset = (page - 1) * limit
        paginated_stmt = stmt.offset(offset).limit(limit)
        result = await self.db.execute(paginated_stmt)
        items = list(result.scalars().all())

        return items, total

    get_by_cafe = get_by_cafe_id

    async def get_overlapping_bookings_count(
        self,
        tier_id: UUID,
        session_date: date,
        start_time: time,
        end_time: time
    ) -> int:
        now_utc = datetime.now(timezone.utc)
        ttl_threshold = now_utc - timedelta(minutes=15)
        
        stmt = select(func.coalesce(func.sum(Booking.seats_count), 0)).select_from(Booking).where(
            Booking.hardware_tier_id == tier_id,
            Booking.session_date == session_date,
            or_(
                Booking.status.in_(SEAT_HOLDING_STATUSES),
                and_(
                    Booking.status == BookingStatus.PENDING_PAYMENT,
                    Booking.created_at >= ttl_threshold
                )
            ),
            and_(
                Booking.start_time < end_time,
                Booking.end_time > start_time
            )
        )
        from app.services import counter_service as _cs
        replaced = _cs.BOOKING_EXCLUDE.get()
        if replaced:
            stmt = stmt.where(Booking.id != replaced)  # the same customer's earlier attempt at this very slot
        result = await self.db.execute(stmt)
        count = int(result.scalar() or 0)
        # Seats a live launch drop keeps on this rig are taken for normal booking too.
        from app.services import drop_service as dsvc
        s, e = dsvc.span(start_time, end_time)
        windows = list(await dsvc.dedicated_windows(self.db, tier_id, session_date))
        if e > dsvc.DAY_MIN:  # a booking that runs past midnight meets the next day's kept seats too
            windows += [(ds + dsvc.DAY_MIN, de + dsvc.DAY_MIN, n, t)
                        for ds, de, n, t in await dsvc.dedicated_windows(self.db, tier_id, session_date + timedelta(days=1))]
        for ds, de, n, _title in windows:
            if ds < e and de > s:
                count += n
        # Walk-ins logged on the Counter take seats from the same pool (only what goes past the café's walk-in machines).
        from app.services import counter_service as csvc
        count += await csvc.online_pressure(self.db, tier_id, session_date, start_time, end_time)
        return count

    async def get_overlapping_bookings_count_with_lock(
        self,
        tier_id: UUID,
        session_date: date,
        start_time: time,
        end_time: time,
        use_cafe_capacity: bool = False,
        cafe_id: Optional[UUID] = None
    ) -> Tuple[int, int]:
        """Returns (overlapping_count, capacity) with row lock. Uses cafe.bookable_stations if use_cafe_capacity=True."""
        if use_cafe_capacity and cafe_id:
            cafe_stmt = select(Cafe).where(Cafe.id == cafe_id).with_for_update()
            cafe_result = await self.db.execute(cafe_stmt)
            cafe = cafe_result.scalars().first()
            capacity = cafe.bookable_stations if cafe else 0
        else:
            tier_stmt = select(HardwareTier).where(HardwareTier.id == tier_id).with_for_update()
            tier_result = await self.db.execute(tier_stmt)
            tier = tier_result.scalars().first()
            capacity = tier.app_bookable_seats if tier else 0
            # A unit in maintenance (owner-set — e.g. a broken snooker table)
            # takes one seat out of the bookable pool without touching
            # app_bookable_seats itself, so re-enabling the unit later
            # restores capacity without the owner re-entering a number.
            maintenance_stmt = select(func.count()).select_from(HardwareTierUnit).where(
                HardwareTierUnit.tier_id == tier_id,
                HardwareTierUnit.status == UnitStatus.MAINTENANCE,
            )
            maintenance_result = await self.db.execute(maintenance_stmt)
            capacity = max(0, capacity - int(maintenance_result.scalar() or 0))

        count = await self.get_overlapping_bookings_count(
            tier_id=tier_id,
            session_date=session_date,
            start_time=start_time,
            end_time=end_time
        )
        return count, capacity

    async def find_first_capacity_conflict(self, tier_id: UUID, new_capacity: int) -> Optional[Booking]:
        """Would reducing this tier's effective capacity to `new_capacity`
        oversell any already-committed future booking? Checked before both
        a maintenance toggle and a quantity reduction (requirements 3–4) —
        neither may ever silently make a confirmed booking's slot exceed
        capacity.

        Correctness note: peak concurrent demand across a set of time
        intervals is always achieved at one of the intervals' own start
        times (a standard interval-scheduling fact), so checking the
        overlap count at each future booking's own window — via the
        existing get_overlapping_bookings_count, unchanged — is sufficient
        to find the true worst case without a separate sweep-line pass.
        Returns the first conflicting Booking found, or None if the
        reduction is safe."""
        now_utc = datetime.now(timezone.utc)
        today = now_utc.date()
        stmt = select(Booking).where(
            Booking.hardware_tier_id == tier_id,
            Booking.session_date >= today,
            or_(
                Booking.status.in_(SEAT_HOLDING_STATUSES),
                and_(
                    Booking.status == BookingStatus.PENDING_PAYMENT,
                    Booking.created_at >= now_utc - timedelta(minutes=15)
                )
            ),
        )
        result = await self.db.execute(stmt)
        candidate_bookings = result.scalars().all()

        # A booking still stuck in CONFIRMED status doesn't necessarily mean
        # it's still occupying a seat — the CONFIRMED->COMPLETED/NO_SHOW
        # transition is lazy (see owner_service.auto_transition_booking,
        # which only runs when something reads the booking), so a session
        # that ended earlier today can sit as CONFIRMED indefinitely. Without
        # this filter, that stale row would count toward "capacity in use"
        # and could spuriously block a legitimate maintenance toggle or
        # quantity reduction for a slot that's actually long over.
        now = now_ist()
        live_bookings = [
            b for b in candidate_bookings
            if session_end_ist(b.session_date, b.start_time, b.end_time) > now
        ]

        # Every booking that could overlap one of live_bookings' windows is
        # itself in live_bookings (same tier, same status filter, same
        # session_date >= today) — so the peak-overlap check can run
        # entirely against this one already-fetched list instead of issuing
        # a separate get_overlapping_bookings_count query per candidate.
        # Mirrors that method's own filtering exactly: same tier (implicit,
        # this whole list is already scoped to tier_id), same session_date,
        # and the same start_time/end_time overlap test.
        for booking in live_bookings:
            overlap = sum(
                b.seats_count for b in live_bookings
                if b.session_date == booking.session_date
                and b.start_time < booking.end_time
                and b.end_time > booking.start_time
            )
            if overlap > new_capacity:
                return booking
        return None

    async def get_gamer_daily_seats_count(
        self,
        gamer_id: UUID,
        cafe_id: UUID,
        session_date: date
    ) -> int:
        now_utc = datetime.now(timezone.utc)
        ttl_threshold = now_utc - timedelta(minutes=15)
        
        stmt = select(func.coalesce(func.sum(Booking.seats_count), 0)).select_from(Booking).where(
            Booking.gamer_id == gamer_id,
            Booking.cafe_id == cafe_id,
            Booking.session_date == session_date,
            or_(
                Booking.status.in_(SEAT_HOLDING_STATUSES),
                and_(
                    Booking.status == BookingStatus.PENDING_PAYMENT,
                    Booking.created_at >= ttl_threshold
                )
            )
        )
        result = await self.db.execute(stmt)
        return int(result.scalar() or 0)

    async def room_tier_ids(self, tier_ids) -> set:
        """Which of these setups are private cabins (so a booking's group size
        reads as PCs in a cabin, not as co-op players)."""
        ids = {i for i in tier_ids if i is not None}
        if not ids:
            return set()
        res = await self.db.execute(
            select(HardwareTier.id).where(HardwareTier.id.in_(ids), HardwareTier.is_room.is_(True))
        )
        return set(res.scalars().all())

    async def get_owner_bookings_joined(
        self,
        cafe_ids: List[UUID],
        cafe_id_filter: Optional[UUID] = None,
        status_filter: Optional[str] = None,
        date_filter: Optional[date] = None,
        page: int = 1,
        limit: int = 20
    ) -> Tuple[List[Tuple[Booking, str, str, str]], int]:
        if not cafe_ids:
            return [], 0

        stmt = select(
            Booking,
            User.full_name.label("gamer_full_name"),
            HardwareTier.name.label("tier_name"),
            Cafe.name.label("cafe_name")
        ).join(
            User, Booking.gamer_id == User.id
        ).join(
            HardwareTier, Booking.hardware_tier_id == HardwareTier.id
        ).join(
            Cafe, Booking.cafe_id == Cafe.id
        )

        filters = [Booking.cafe_id.in_(cafe_ids)]
        if cafe_id_filter:
            filters.append(Booking.cafe_id == cafe_id_filter)
        if status_filter:
            filters.append(Booking.status == status_filter)
        if date_filter:
            filters.append(Booking.session_date == date_filter)

        stmt = stmt.where(and_(*filters)).order_by(Booking.session_date.desc(), Booking.start_time.desc())

        count_stmt = select(func.count()).select_from(stmt.subquery())
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar() or 0

        offset = (page - 1) * limit
        paginated_stmt = stmt.offset(offset).limit(limit)
        result = await self.db.execute(paginated_stmt)
        rows = result.all()

        items = []
        for row in rows:
            booking_obj = row[0]
            full_name = row[1] or "Gamer"
            first_name = full_name.split()[0]
            tier_name = row[2] or "Hardware Tier"
            cafe_name = row[3] or "Café"
            items.append((booking_obj, first_name, tier_name, cafe_name))

        return items, total

    # The statuses a booking can hold once its payment was actually captured.
    # Booking.status only reaches CONFIRMED via payment_service's
    # verify_payment/handle_webhook, and CHECKED_IN/ACTIVE/COMPLETED are the
    # later states that same paid booking moves through — so this is exactly
    # "money the café really earned". PENDING_PAYMENT, FAILED, CANCELLED,
    # NO_SHOW and RELEASED_BY_OWNER are never earnings.
    #
    # Shared by every owner-facing earnings figure. Previously the monthly
    # queries omitted CHECKED_IN/ACTIVE while the daily one included them, so
    # a session that had been checked in counted toward "today" but vanished
    # from "this month".
    _EARNED_STATUSES = [
        BookingStatus.CONFIRMED,
        BookingStatus.CHECKED_IN,
        BookingStatus.ACTIVE,
        BookingStatus.COMPLETED,
    ]

    @staticmethod
    def _not_refunded_clause():
        """Exclude bookings whose payment was refunded.

        Booking.status alone is not sufficient. process_refund does set the
        booking to CANCELLED on success, but a refund issued straight from the
        Razorpay dashboard (the normal route for a disputed session) leaves the
        booking on a paid status while the money is demonstrably back with the
        customer. /owner/payouts/summary and /owner/analytics both already skip
        refunded payments, so without this the dashboard reports a *higher*
        figure than either of them for the same café.

        Payment.booking_id is unique, so the outerjoin this pairs with cannot
        fan rows out; NULL means no payment row exists yet, which is not a
        refund.
        """
        return or_(Payment.status.is_(None), Payment.status != PaymentStatus.REFUNDED)

    @staticmethod
    def _owner_settlement_expr():
        """What the café is actually paid for a booking.

        PlatformFee.owner_settlement_amount is the authoritative figure, set at
        booking creation to the subtotal. Booking.total_amount must NOT be used
        here: it is subtotal + gateway_fee, and `gateway_fee` holds KHELO's
        platform revenue (the column name is historical, it is not a Razorpay
        processing cost). Summing total_amount showed owners money they will
        never be paid — a ₹100 booking at 4% displayed as ₹104.

        Falls back to base_amount - discount_amount (identical by construction)
        so bookings predating the PlatformFee row still report correctly.
        """
        return func.coalesce(
            PlatformFee.owner_settlement_amount,
            Booking.base_amount - Booking.discount_amount,
        )

    async def count_bookings_this_month(self, cafe_ids: List[UUID]) -> int:
        if not cafe_ids:
            return 0
        now = datetime.now(timezone.utc)
        first_day = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

        stmt = select(func.count()).select_from(Booking).where(
            Booking.cafe_id.in_(cafe_ids),
            Booking.status.in_(self._EARNED_STATUSES),
            Booking.created_at >= first_day
        )
        res = await self.db.execute(stmt)
        return res.scalar() or 0

    async def sum_revenue_this_month(self, cafe_ids: List[UUID]) -> float:
        if not cafe_ids:
            return 0.0
        now = datetime.now(timezone.utc)
        first_day = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

        stmt = (
            select(func.sum(self._owner_settlement_expr()))
            .select_from(Booking)
            .outerjoin(PlatformFee, PlatformFee.booking_id == Booking.id)
            .outerjoin(Payment, Payment.booking_id == Booking.id)
            .where(
                Booking.cafe_id.in_(cafe_ids),
                Booking.status.in_(self._EARNED_STATUSES),
                self._not_refunded_clause(),
                Booking.created_at >= first_day,
            )
        )
        res = await self.db.execute(stmt)
        return float(res.scalar() or 0.0)

    async def sum_revenue_today(self, cafe_ids: List[UUID]) -> float:
        """What the café actually earns from today's (IST) paid sessions.

        Booking.status only ever reaches CONFIRMED (and the later
        CHECKED_IN/ACTIVE/COMPLETED states it transitions through) after the
        Razorpay payment for it was CAPTURED — see payment_service.py's
        verify_payment/handle_webhook, the only two places that set
        BookingStatus.CONFIRMED — so PENDING_PAYMENT, FAILED, CANCELLED,
        NO_SHOW, and RELEASED_BY_OWNER bookings never contribute here.

        Sums the café's settlement, not the customer's total — see
        _owner_settlement_expr for why total_amount would overstate earnings.
        """
        if not cafe_ids:
            return 0.0
        today = now_ist().date()

        stmt = (
            select(func.sum(self._owner_settlement_expr()))
            .select_from(Booking)
            .outerjoin(PlatformFee, PlatformFee.booking_id == Booking.id)
            .outerjoin(Payment, Payment.booking_id == Booking.id)
            .where(
                Booking.cafe_id.in_(cafe_ids),
                Booking.status.in_(self._EARNED_STATUSES),
                self._not_refunded_clause(),
                Booking.session_date == today,
            )
        )
        res = await self.db.execute(stmt)
        return float(res.scalar() or 0.0)

    async def count_upcoming_today(self, cafe_ids: List[UUID]) -> int:
        if not cafe_ids:
            return 0
        # IST, like session_date/start_time: in UTC, "today" was still
        # yesterday until 05:30 and every start time was 5.5 hours off.
        now = now_ist()
        today = now.date()
        current_time = now.time()

        stmt = select(func.count()).select_from(Booking).where(
            Booking.cafe_id.in_(cafe_ids),
            Booking.status == BookingStatus.CONFIRMED,
            Booking.session_date == today,
            Booking.start_time > current_time
        )
        res = await self.db.execute(stmt)
        return res.scalar() or 0

    async def get_booked_hours_this_week(self, cafe_ids: List[UUID]) -> float:
        if not cafe_ids:
            return 0.0
        now = datetime.now(timezone.utc)
        start_of_week = (now - timedelta(days=now.weekday())).date()
        end_of_week = start_of_week + timedelta(days=6)

        stmt = select(func.sum(Booking.duration_hours)).select_from(Booking).where(
            Booking.cafe_id.in_(cafe_ids),
            Booking.status.in_([BookingStatus.CONFIRMED, BookingStatus.COMPLETED]),
            Booking.session_date >= start_of_week,
            Booking.session_date <= end_of_week
        )
        res = await self.db.execute(stmt)
        return float(res.scalar() or 0.0)

    async def get_total_possible_hours_this_week(self, cafe_ids: List[UUID]) -> float:
        if not cafe_ids:
            return 0.0
        stmt = select(func.sum(HardwareTier.total_seats)).where(
            HardwareTier.cafe_id.in_(cafe_ids),
            HardwareTier.is_active == True
        )
        res = await self.db.execute(stmt)
        total_seats = res.scalar() or 0
        # 12 operating hours per day * 7 days * total seats
        return float(total_seats * 12 * 7)

    async def get_most_popular_tier_this_month(self, cafe_ids: List[UUID]) -> Optional[str]:
        if not cafe_ids:
            return None
        now = datetime.now(timezone.utc)
        first_day = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

        stmt = select(
            HardwareTier.name,
            func.count(Booking.id).label("booking_count")
        ).join(
            Booking, Booking.hardware_tier_id == HardwareTier.id
        ).where(
            Booking.cafe_id.in_(cafe_ids),
            Booking.created_at >= first_day
        ).group_by(
            HardwareTier.name
        ).order_by(
            func.count(Booking.id).desc()
        )

        res = await self.db.execute(stmt)
        row = res.first()
        return row[0] if row else None

    async def create(self, booking_data: dict[str, Any] | Booking) -> Booking:
        if isinstance(booking_data, Booking):
            booking_obj = booking_data
        else:
            booking_obj = Booking(**booking_data)
        self.db.add(booking_obj)
        await self.db.commit()
        await self.db.refresh(booking_obj)
        return booking_obj

    async def update(self, booking_id: UUID, update_data: dict[str, Any]) -> Optional[Booking]:
        booking = await self.get_by_id(booking_id)
        if not booking:
            return None
        for field, value in update_data.items():
            if hasattr(booking, field) and value is not None:
                setattr(booking, field, value)
        await self.db.commit()
        # Every status change (payment confirmed, failed, expired, cancelled,
        # refunded, released) passes through here, so an offer's redeemed
        # count follows the money: it counts only paid bookings.
        if "status" in update_data and booking.promotion_id:
            from app.repositories.promotion_repository import PromotionRepository

            await PromotionRepository(self.db).recount_uses(booking.promotion_id)
            await self.db.commit()
        await self.db.refresh(booking)
        return booking
