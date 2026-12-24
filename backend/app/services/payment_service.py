import hmac
import hashlib
import json
import logging
from typing import Optional, Dict, Any
from uuid import UUID, uuid4
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import BackgroundTasks
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.config import settings
from app.repositories.payment_repository import PaymentRepository
from app.repositories.booking_repository import BookingRepository
from app.schemas.payment import PaymentCreateResponse, PaymentVerifyRequest, PaymentResponse
from app.models.payment import Payment, PaymentStatus
from app.models.booking import BookingStatus, REDEEMED_STATUSES
from app.models.user import User, UserRole
from app.models.cafe import Cafe
from app.models.owner_payout_account import OwnerPayoutAccount
from app.models.platform_fee import PlatformFee
from app.models.cafe_payout_adjustment import CafePayoutAdjustment
from app.core.exceptions import NotFoundException, ForbiddenException, ValidationException
from app.background.qr_generator import generate_and_save_qr_code
from app.services.notification_service import NotificationService
from app.services.cafe_notifier import CafeNotifier

logger = logging.getLogger(__name__)


async def announce_confirmed_booking(booking_id: UUID) -> None:
    """Runs after the response, when the request's own database session is gone, so it opens one of its own."""
    from app import database
    try:
        async with database.AsyncSessionLocal() as db:
            booking_repo = BookingRepository(db)
            booking = await booking_repo.get_by_id(booking_id)
            if booking is None:
                logger.error(f"Cannot send messages for confirmed booking {booking_id}: not found")
                return
            await PaymentService(PaymentRepository(db), booking_repo, db)._send_confirmed_messages(booking)
    except Exception as exc:  # noqa: BLE001
        logger.error(f"Messages for confirmed booking {booking_id} failed: {exc}")


class PaymentService:
    def __init__(
        self,
        payment_repo: PaymentRepository,
        booking_repo: BookingRepository,
        db_session: Optional[Any] = None,
        background: Optional[BackgroundTasks] = None,
    ):
        self.payment_repo = payment_repo
        self.booking_repo = booking_repo
        self.db = db_session
        # When set, the "booking confirmed" messages go out after the response, so a slow email or push
        # provider never keeps a customer who has already paid waiting. Without it they are sent inline.
        self.background = background

    async def _announce_confirmed(self, booking) -> None:
        """The booking is paid and saved: tell the customer, the café and the admins."""
        if self.background is not None:
            self.background.add_task(announce_confirmed_booking, booking.id)
        else:
            await self._send_confirmed_messages(booking)

    async def _send_confirmed_messages(self, booking) -> None:
        """Each message stands alone: one that fails is logged and the rest still go out."""
        async def customer():
            await self._notify_customer(
                booking,
                title="Booking confirmed",
                message=await self._booking_message(booking),
                notification_type="booking_confirmed",
            )

        for name, send in (
            # The customer's own bell and phone alert first, then the café, the admins and the email.
            ("customer alert", customer),
            ("owner alert", lambda: self._alert_owner_confirmed(booking)),
            ("admin alert", lambda: self._alert_admins_paid(booking)),
            ("confirmation email", lambda: NotificationService().send_booking_confirmation(self.payment_repo.db, booking.id)),
        ):
            try:
                await send()
            except Exception as exc:  # noqa: BLE001
                logger.error(f"{name} failed for booking {booking.id}: {exc}")

    async def _booking_message(self, booking) -> str:
        """"You're all set at AdamsDen on Mon 9 Nov, 11 AM." in words, not database values."""
        try:
            cafe = (await self.payment_repo.db.execute(select(Cafe).where(Cafe.id == booking.cafe_id))).scalars().first()
            day = f"{booking.session_date:%a} {booking.session_date.day} {booking.session_date:%b}"
            t = booking.start_time
            clock = f"{t.hour % 12 or 12}{f':{t.minute:02d}' if t.minute else ''} {'PM' if t.hour >= 12 else 'AM'}"
            where = f" at {cafe.name}" if cafe else ""
            return f"You're all set{where} on {day}, {clock}. Show your QR pass at the café."
        except Exception:
            return "You're all set. Show your QR pass at the café."

    async def _alert_owner_confirmed(self, booking) -> None:
        """Bell + push for the café when a booking is paid. When it came from the café's own pay link, say so
        loudly (who paid, how much, which slot) and also email the owner. Shared by the verify and webhook
        paths: whichever lands first alerts, the other is a no-op. Never raises."""
        try:
            from app.models.counter import CounterSession
            from app.models.hardware_tier import HardwareTier
            db = self.payment_repo.db
            from_link = (await db.execute(select(CounterSession.id).where(CounterSession.linked_booking_id == booking.id))).first() is not None
            gamer = (await db.execute(select(User).where(User.id == booking.gamer_id))).scalars().first()
            who = ((gamer.full_name or "").strip() if gamer else "") or "A customer"
            amount = f"₹{float(booking.total_amount):,.0f}"
            msg = await self._owner_booking_message(booking)
            if from_link:
                tier = (await db.execute(select(HardwareTier).where(HardwareTier.id == booking.hardware_tier_id))).scalars().first()
                end = booking.end_time
                clock = lambda t: f"{t.hour % 12 or 12}{f':{t.minute:02d}' if t.minute else ''} {'PM' if t.hour >= 12 else 'AM'}"
                day = f"{booking.session_date:%a} {booking.session_date.day} {booking.session_date:%b}"
                when = f"{day}, {clock(booking.start_time)} to {clock(end)}"
                title = "Pay link paid"
                msg = f"{who} paid {amount} for {when}" + (f" ({tier.name})." if tier else ".") + " Their slot is confirmed."
            else:
                title = "New booking confirmed"
                msg = f"{msg} {who}, {amount}."
            newly = await CafeNotifier().notify_cafe(
                db, cafe_id=booking.cafe_id, title=title, message=msg, notification_type="booking_confirmed",
                link="/owner/counter" if from_link else f"/owner/bookings?ref={booking.booking_reference}",
                dedupe_key=f"booking_confirmed:{booking.id}",
            )
            if from_link and newly:
                cafe = (await db.execute(select(Cafe).where(Cafe.id == booking.cafe_id))).scalars().first()
                owner = (await db.execute(select(User).where(User.id == cafe.owner_id))).scalars().first() if cafe else None
                if owner and owner.email:
                    await NotificationService().send_owner_pay_link_paid(
                        owner.email, cafe.name, who, getattr(gamer, "phone_number", None), when, amount, booking.booking_reference)
        except Exception as e:
            logger.error(f"Failed to alert the café owner about booking {getattr(booking, 'id', '')}: {e}")

    async def _owner_booking_message(self, booking) -> str:
        """The alert the café owner gets: who is coming and what to get ready, in
        words ("Booking GC-1 confirmed for Sat 14 Nov, 2 PM. Cabin, 5 PCs.")."""
        day = f"{booking.session_date:%a} {booking.session_date.day} {booking.session_date:%b}"
        t = booking.start_time
        clock = f"{t.hour % 12 or 12}{f':{t.minute:02d}' if t.minute else ''} {'PM' if t.hour >= 12 else 'AM'}"
        text = f"Booking {booking.booking_reference} confirmed for {day}, {clock}."
        try:
            from app.models.hardware_tier import HardwareTier
            tier = (await self.payment_repo.db.execute(
                select(HardwareTier).where(HardwareTier.id == booking.hardware_tier_id)
            )).scalars().first()
            seats = booking.seats_count or 1
            players = booking.players_count or seats
            if tier is not None and getattr(tier, "is_room", False):
                text += f" Cabin, {players} PC{'s' if players != 1 else ''}."
            elif players > seats:
                text += f" {players} players sharing {seats} console{'s' if seats != 1 else ''}."
            elif seats > 1:
                text += f" {seats} machines."
        except Exception:
            pass
        return text

    async def _notify_customer(self, booking, title: str, message: str, notification_type: str = "system") -> None:
        """Best-effort in-app notification for the gamer who made the booking.

        Mirrors _notify_owner, and is deliberately just as non-blocking: a
        notification that fails to write must never fail a captured payment.

        Until this existed, every Notification row in the codebase belonged to
        an owner or a staff invitee — the customer bell and /notifications page
        could not show anything, because nothing ever addressed a gamer.
        """
        try:
            from app.models.notification import Notification
            notif = Notification(
                id=uuid4(),
                user_id=booking.gamer_id,
                title=title,
                message=message,
                notification_type=notification_type,
                is_read=False,
                link=f"/bookings/{booking.id}"
            )
            self.booking_repo.db.add(notif)
            await self.booking_repo.db.commit()
            # Same message to the player's phone if they switched notifications on in Profile.
            from app.services.push_service import PushService
            await PushService().send_to_users(
                self.booking_repo.db, [booking.gamer_id],
                {"title": title, "body": message, "url": f"/bookings/{booking.id}", "type": "booking"},
            )
        except Exception as e:
            logger.error(f"Failed to write customer notification for booking {booking.id}: {e}")

    async def _backfill_phone_from_payment(self, gamer_id: UUID, contact: Optional[str]) -> None:
        """Razorpay's own checkout collects a phone number from the customer
        (for its UPI/card verification) and includes it as `contact` on the
        captured payment entity. If our own record has no phone number for
        this user yet, save it here — no OTP, no extra step, just reusing
        data the customer already gave Razorpay during checkout."""
        if not contact:
            return
        try:
            from app.repositories.user_repository import UserRepository
            user_repo = UserRepository(self.payment_repo.db)
            user = await user_repo.get_by_id(gamer_id)
            if user and not user.phone_number:
                await user_repo.update(gamer_id, {"phone_number": contact})
        except Exception as e:
            logger.error(f"Failed to backfill phone number for user {gamer_id} from payment: {e}")

    async def _create_route_transfer(self, booking, razorpay_payment_id: str) -> None:
        """Split a captured payment: transfer the café's share to its Razorpay Route
        linked account, leaving KHEL-O's service fee behind in the main account.

        Called from both verify_payment (frontend-driven confirmation) and the
        payment.captured webhook (server-to-server, the reliable source of truth)
        — both paths can fire for the same payment, so this is idempotent via the
        PlatformFee row's transfer_status/razorpay_transfer_id.
        """
        if not getattr(settings, "RAZORPAY_ROUTE_ENABLED", False):
            return

        from sqlalchemy import select
        from app.repositories.platform_fee_repository import PlatformFeeRepository

        fee_repo = PlatformFeeRepository(self.payment_repo.db)
        fee_row = await fee_repo.get_by_booking_id(booking.id)
        if not fee_row:
            logger.error(f"No PlatformFee row for booking {booking.id}; cannot create Route transfer")
            return

        if fee_row.transfer_status in ("transferred", "processing"):
            return  # already split, or a concurrent call already claimed it

        # Atomically claim this transfer before calling Razorpay. verify_payment
        # (client-driven) and the payment.captured webhook (server-driven) both
        # reach this function for the same payment on every booking — Razorpay
        # fires the webhook independently of the browser, so this is the normal
        # path, not a rare race. A plain read-then-write on transfer_status let
        # both callers see "not yet transferred" and both call the real transfer
        # API, paying the café owner twice. This UPDATE...WHERE only succeeds for
        # whichever caller gets there first; Postgres serializes the two on the
        # row lock and the loser's WHERE re-evaluates to zero rows.
        from sqlalchemy import update as sa_update
        claim_stmt = (
            sa_update(PlatformFee)
            .where(PlatformFee.id == fee_row.id, PlatformFee.transfer_status.notin_(["transferred", "processing"]))
            .values(transfer_status="processing")
        )
        claim_result = await self.payment_repo.db.execute(claim_stmt)
        await self.payment_repo.db.commit()
        if claim_result.rowcount == 0:
            logger.info(f"Route transfer for booking {booking.id} already claimed by a concurrent call; skipping")
            return

        cafe_result = await self.payment_repo.db.execute(select(Cafe).where(Cafe.id == booking.cafe_id))
        cafe = cafe_result.scalars().first()
        if not cafe:
            await fee_repo.update(fee_row, {"transfer_status": "failed", "transfer_error": "Cafe not found"})
            return

        payout_result = await self.payment_repo.db.execute(
            select(OwnerPayoutAccount).where(OwnerPayoutAccount.owner_id == cafe.owner_id)
        )
        payout = payout_result.scalars().first()

        if not payout or payout.kyc_status != "activated" or not payout.razorpay_account_id:
            await fee_repo.update(fee_row, {"transfer_status": "skipped_no_linked_account"})
            logger.info(f"Skipping Route transfer for booking {booking.id}: café owner has no activated linked account yet")
            return

        if not (settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET):
            await fee_repo.update(fee_row, {"transfer_status": "failed", "transfer_error": "Razorpay credentials not configured"})
            return

        try:
            import base64
            import urllib.request

            auth_str = f"{settings.RAZORPAY_KEY_ID}:{settings.RAZORPAY_KEY_SECRET}"
            encoded_auth = base64.b64encode(auth_str.encode('utf-8')).decode('utf-8')
            headers = {
                "Authorization": f"Basic {encoded_auth}",
                "Content-Type": "application/json"
            }

            transfer_url = f"https://api.razorpay.com/v1/payments/{razorpay_payment_id}/transfers"
            payload_data = json.dumps({
                "transfers": [{
                    "account": payout.razorpay_account_id,
                    # Razorpay can't move more than this payment took. With
                    # KHEL-O's ₹1 price drop and no booking fee (first booking),
                    # the café's share can be ₹1 more than the payment; that
                    # ₹1 goes into the café's next manual payout (below).
                    "amount": int(round(min(fee_row.owner_settlement_amount, booking.total_amount) * 100)),
                    "currency": "INR",
                    "on_hold": False,
                    "notes": {
                        "booking_id": str(booking.id),
                        "booking_reference": booking.booking_reference
                    }
                }]
            }).encode('utf-8')

            req = urllib.request.Request(transfer_url, data=payload_data, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=10) as resp:
                res_data = json.loads(resp.read().decode('utf-8'))
                items = res_data.get("items", [])
                transfer_id = items[0]["id"] if items else res_data.get("id")

            await fee_repo.update(fee_row, {
                "razorpay_transfer_id": transfer_id,
                "transfer_status": "transferred",
                "transfer_error": None
            })
            shortfall = Decimal(str(fee_row.owner_settlement_amount)) - Decimal(str(booking.total_amount))
            if shortfall > 0:
                self.payment_repo.db.add(CafePayoutAdjustment(
                    cafe_id=booking.cafe_id,
                    booking_id=booking.id,
                    amount=shortfall,
                    reason=f"KHEL-O price drop on booking {booking.booking_reference} (paid by KHEL-O)",
                ))
                await self.payment_repo.db.commit()
            logger.info(f"Route transfer {transfer_id} created for booking {booking.id}: INR {fee_row.owner_settlement_amount} to {payout.razorpay_account_id}")
        except Exception as e:
            logger.error(f"Route transfer failed for booking {booking.id}: {e}")
            await fee_repo.update(fee_row, {"transfer_status": "failed", "transfer_error": str(e)[:500]})

    async def create_razorpay_order(self, booking_id: UUID, gamer_id: UUID) -> PaymentCreateResponse:
        booking = await self.booking_repo.get_by_id(booking_id)
        if not booking:
            raise NotFoundException(message="Booking not found", error_code="BOOKING_NOT_FOUND")

        if str(booking.gamer_id) != str(gamer_id):
            raise ForbiddenException(message="You can only create payment orders for your own bookings", error_code="FORBIDDEN")

        if booking.status != BookingStatus.PENDING_PAYMENT:
            raise ValidationException(
                message=f"Cannot initiate payment for booking in status '{booking.status.value}'",
                error_code="INVALID_BOOKING_STATUS"
            )

        # Get Café and Payout details
        from sqlalchemy import select
        cafe_stmt = select(Cafe).where(Cafe.id == booking.cafe_id)
        cafe_res = await self.payment_repo.db.execute(cafe_stmt)
        cafe = cafe_res.scalars().first()

        if not cafe:
             raise NotFoundException(message="Café not found", error_code="CAFE_NOT_FOUND")

        payout_stmt = select(OwnerPayoutAccount).where(OwnerPayoutAccount.owner_id == cafe.owner_id)
        payout_res = await self.payment_repo.db.execute(payout_stmt)
        payout = payout_res.scalars().first()

        # Check KYC completion if Route split is active
        if getattr(settings, "RAZORPAY_ROUTE_ENABLED", False):
            if not payout or payout.kyc_status != "activated":
                raise ValidationException(
                    message="Café owner has not completed payout setup or KYC is pending",
                    error_code="OWNER_KYC_INCOMPLETE"
                )

        existing_payment = await self.payment_repo.get_by_booking_id(booking_id)
        if existing_payment:
            return PaymentCreateResponse(
                razorpay_order_id=existing_payment.razorpay_order_id,
                amount=float(existing_payment.amount),
                currency=existing_payment.currency,
                key_id=settings.RAZORPAY_KEY_ID
            )

        # Fetch settlement share from PlatformFee row
        fee_stmt = select(PlatformFee).where(PlatformFee.booking_id == booking_id)
        fee_res = await self.payment_repo.db.execute(fee_stmt)
        fee_row = fee_res.scalars().first()
        owner_share = fee_row.owner_settlement_amount if fee_row else (booking.base_amount - booking.discount_amount)

        # Attempt real Razorpay API order creation if keys are present
        order_id = None
        if settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET:
            try:
                import base64
                import urllib.request
                import json
                
                auth_str = f"{settings.RAZORPAY_KEY_ID}:{settings.RAZORPAY_KEY_SECRET}"
                encoded_auth = base64.b64encode(auth_str.encode('utf-8')).decode('utf-8')
                headers = {
                    "Authorization": f"Basic {encoded_auth}",
                    "Content-Type": "application/json"
                }
                payload_data = json.dumps({
                    "amount": int(round(booking.total_amount * 100)),
                    "currency": "INR",
                    "receipt": booking.booking_reference
                }).encode('utf-8')

                req = urllib.request.Request("https://api.razorpay.com/v1/orders", data=payload_data, headers=headers, method="POST")
                with urllib.request.urlopen(req, timeout=5) as resp:
                    res_data = json.loads(resp.read().decode('utf-8'))
                    order_id = res_data.get("id")
            except Exception as e:
                logger.warning(f"Razorpay API order creation failed, falling back to local order ID: {e}")

        if not order_id:
            order_id = f"order_{booking.booking_reference}_{uuid4().hex[:6]}"

        # Log split for transparency
        logger.info(f"Creating order {order_id} with Route split: Cafe Owner Share = INR {owner_share}, Platform Share = INR {booking.total_amount - owner_share}")

        payment_dict = {
            "id": uuid4(),
            "booking_id": booking_id,
            "razorpay_order_id": order_id,
            "amount": float(booking.total_amount),
            "currency": "INR",
            "status": PaymentStatus.CREATED
        }
        try:
            created = await self.payment_repo.create(payment_dict)
        except IntegrityError:
            # UNIQUE(payments.booking_id) fired: a concurrent request created the
            # payment between our duplicate check above and this insert. Return
            # that payment instead of charging the booking twice.
            await self.payment_repo.db.rollback()
            existing_payment = await self.payment_repo.get_by_booking_id(booking_id)
            if not existing_payment:
                raise
            logger.warning(
                f"Concurrent payment creation for booking {booking_id}; "
                f"returning existing order {existing_payment.razorpay_order_id}"
            )
            return PaymentCreateResponse(
                razorpay_order_id=existing_payment.razorpay_order_id,
                amount=float(existing_payment.amount),
                currency=existing_payment.currency,
                key_id=settings.RAZORPAY_KEY_ID
            )

        await self._alert_admins_paying(booking)
        return PaymentCreateResponse(
            razorpay_order_id=created.razorpay_order_id,
            amount=float(created.amount),
            currency=created.currency,
            key_id=settings.RAZORPAY_KEY_ID
        )

    create_payment_order = create_razorpay_order

    async def _alert_admins_paid(self, booking) -> None:
        """Buzz the admin phones: money came in. Best effort, never blocks the booking."""
        try:
            from app.models.cafe import Cafe
            from app.services.admin_alerts import alert_admins
            cafe = await self.payment_repo.db.get(Cafe, booking.cafe_id)
            from app.core.game_platforms import INSTANT_CAFE_SLUGS, tier_runs_gta6
            from app.models.hardware_tier import HardwareTier
            tier = await self.payment_repo.db.get(HardwareTier, booking.hardware_tier_id)
            if cafe is not None and cafe.slug in INSTANT_CAFE_SLUGS and tier is not None and tier_runs_gta6(tier):
                # A PS5/Xbox slot sold at a Counter café: the founder must tell the owner to keep it and mark it on the Counter.
                await alert_admins(
                    self.payment_repo.db, "PS5 booked: tell the owner",
                    f"{cafe.name} · {tier.name} · {booking.session_date:%a %d %b} {booking.start_time:%H:%M}-{booking.end_time:%H:%M} "
                    f"· Rs {int(booking.total_amount)} paid ({booking.booking_reference})",
                    "/admin/gta6-requests?tab=booked", dedupe=f"tellowner:{booking.id}")
            await alert_admins(
                self.payment_repo.db, "Payment received",
                f"Rs {int(booking.total_amount)} paid for {cafe.name if cafe else 'a café'} ({booking.booking_reference}).",
                "/admin/bookings")
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"admin paid alert failed: {exc}")

    async def _alert_admins_paying(self, booking) -> None:
        """Buzz the admin phones the moment someone opens the payment screen, so a stuck payer can be called. Once per booking."""
        try:
            from app.models.cafe import Cafe
            from app.models.user import User
            from app.services.admin_alerts import alert_admins
            db = self.payment_repo.db
            cafe = await db.get(Cafe, booking.cafe_id)
            gamer = await db.get(User, booking.gamer_id)
            if gamer is not None and (gamer.email or "").startswith("khelo.demo."):
                return
            who = ((gamer.full_name if gamer else "") or "A player").split(" (")[0].split()[0]
            phone = f" · {gamer.phone_number}" if gamer and gamer.phone_number else ""
            await alert_admins(
                db, "Someone is paying",
                f"{who} · {cafe.name if cafe else 'a café'} · Rs {int(booking.total_amount)}{phone}",
                "/admin/whatsapp", dedupe=f"paying:{booking.id}")
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"admin paying alert failed: {exc}")

    async def verify_payment(self, payload: PaymentVerifyRequest, gamer_id: UUID) -> PaymentResponse:
        payment = await self.payment_repo.get_by_razorpay_order_id(payload.razorpay_order_id)
        if not payment:
            raise NotFoundException(message="Payment order not found", error_code="PAYMENT_NOT_FOUND")

        # Row-locked: an owner's "Release Slot" action (see owner.py's
        # _release_pending_booking) locks this exact same row, so whichever
        # of the two transactions commits first wins and this one observes
        # the fresh status once it acquires the lock — no interleaving where
        # both sides think they succeeded.
        booking = await self.booking_repo.get_by_id_with_lock(payment.booking_id)
        if not booking:
            raise NotFoundException(message="Associated booking not found", error_code="BOOKING_NOT_FOUND")

        if str(booking.gamer_id) != str(gamer_id):
            raise ForbiddenException(message="You can only verify payments for your own bookings", error_code="FORBIDDEN")

        # The payment.captured webhook and this browser call race to confirm
        # the same payment; whichever lands second used to be rejected with
        # "Cannot verify payment for booking in status 'confirmed'" even though
        # the customer had paid. A booking already paid for, with a genuine
        # signature for this order, is simply success — nothing is changed.
        if booking.status in REDEEMED_STATUSES and payment.status == PaymentStatus.CAPTURED:
            expected = hmac.new(
                settings.RAZORPAY_KEY_SECRET.encode('utf-8'),
                f"{payload.razorpay_order_id}|{payload.razorpay_payment_id}".encode('utf-8'),
                hashlib.sha256
            ).hexdigest()
            if hmac.compare_digest(payload.razorpay_signature or "", expected):
                return PaymentResponse.model_validate(payment)

        # RELEASED_BY_OWNER falls through the same amount/signature checks
        # below as a normal PENDING_PAYMENT booking would — only once the
        # signature genuinely proves Razorpay captured this payment do we
        # act on it (refund), just past the signature block below.
        if booking.status not in (BookingStatus.PENDING_PAYMENT, BookingStatus.RELEASED_BY_OWNER):
            raise ValidationException(
                message=f"Cannot verify payment for booking in status '{booking.status.value}'",
                error_code="INVALID_BOOKING_STATUS"
            )

        if abs(payment.amount - booking.total_amount) > 0.01:
            logger.error(f"Payment amount mismatch: payment.amount={payment.amount}, booking.total_amount={booking.total_amount}")
            raise ValidationException(
                message="Payment amount does not match booking total",
                error_code="AMOUNT_MISMATCH"
            )

        # Verify HMAC signature
        message = f"{payload.razorpay_order_id}|{payload.razorpay_payment_id}"
        expected_signature = hmac.new(
            settings.RAZORPAY_KEY_SECRET.encode('utf-8'),
            message.encode('utf-8'),
            hashlib.sha256
        ).hexdigest()

        if payload.razorpay_signature != expected_signature:
            # P0-A6: signature verification must fail closed in EVERY environment.
            # ENVIRONMENT alone must never decide whether a payment is trusted —
            # a misconfigured staging box pointed at the production DB must still
            # reject forged signatures. The only bypass is this explicit,
            # dedicated flag (never implied by "not production").
            if payload.razorpay_signature == 'mock_signature_valid' and settings.ENABLE_SANDBOX_MOCK_PAYMENTS:
                logger.info("Mock signature accepted: ENABLE_SANDBOX_MOCK_PAYMENTS is on")
            elif payload.razorpay_signature.startswith('mock_signature_INVALID'):
                await self.payment_repo.update_status(
                    payment_id=payment.id,
                    status=PaymentStatus.FAILED,
                    razorpay_payment_id=payload.razorpay_payment_id,
                    signature=payload.razorpay_signature
                )
                await self.booking_repo.update(booking.id, {
                    "status": BookingStatus.FAILED,
                    "cancellation_reason": "Payment failed: Invalid signature"
                })
                await CafeNotifier().notify_cafe(
                    self.payment_repo.db,
                    cafe_id=booking.cafe_id,
                    title="Payment issue on a booking",
                    message=f"Booking {booking.booking_reference} failed payment verification (invalid signature).",
                    notification_type="payment_failed",
                    link=f"/owner/bookings?ref={booking.booking_reference}",
                    dedupe_key=f"payment_failed:{booking.id}",
                )
                raise ValidationException(message="Payment verification failed: Invalid signature", error_code="PAYMENT_FAILED")
            else:
                raise ValidationException(message="Invalid payment signature", error_code="INVALID_SIGNATURE")

        if booking.status == BookingStatus.RELEASED_BY_OWNER:
            # The signature above just proved Razorpay genuinely captured this
            # payment, but the owner released this slot before the confirmation
            # arrived — someone else may already hold it. Never confirm; refund
            # via the same path used for TTL-expired late payments, preserving
            # released_by/released_at/release_reason on the booking.
            await self.payment_repo.update_status(
                payment_id=payment.id,
                status=PaymentStatus.CAPTURED,
                razorpay_payment_id=payload.razorpay_payment_id,
                signature=payload.razorpay_signature
            )
            await self._refund_and_close_expired_booking(
                booking.id, reason="Payment captured after the café owner released this slot; auto-refunded"
            )
            raise ValidationException(
                message="This slot was released before your payment completed. A refund has been issued.",
                error_code="SLOT_RELEASED_REFUNDED"
            )

        # Verify 15-minute TTL window has not expired
        now_utc = datetime.now(timezone.utc)
        if booking.created_at:
            created_dt = booking.created_at.replace(tzinfo=timezone.utc) if booking.created_at.tzinfo is None else booking.created_at
            if (now_utc - created_dt).total_seconds() > 900:
                # P0-B4: the signature above already proved Razorpay actually
                # captured this payment — "expiring" the booking without
                # refunding it left the customer's money captured with
                # nothing to show for it. Record the capture, then run the
                # same refund path admin/owner cancellations use, so the
                # customer's money doesn't just sit there.
                await self.payment_repo.update_status(
                    payment_id=payment.id,
                    status=PaymentStatus.CAPTURED,
                    razorpay_payment_id=payload.razorpay_payment_id,
                    signature=payload.razorpay_signature
                )
                await self._refund_and_close_expired_booking(booking.id)
                raise ValidationException(message="Payment session expired after 15 minutes. A refund has been issued.", error_code="PAYMENT_TTL_EXPIRED")

        # Update Payment
        updated_payment = await self.payment_repo.update_status(
            payment_id=payment.id,
            status=PaymentStatus.CAPTURED,
            razorpay_payment_id=payload.razorpay_payment_id,
            signature=payload.razorpay_signature
        )

        # Generate & save QR code file, update booking status
        qr_url = generate_and_save_qr_code(
            booking_id=str(booking.id),
            booking_reference=booking.booking_reference,
            cafe_id=str(booking.cafe_id)
        )
        await self.booking_repo.update(booking.id, {
            "status": BookingStatus.CONFIRMED,
            "qr_code_url": qr_url
        })

        await self._announce_confirmed(booking)

        await self._create_route_transfer(booking, payload.razorpay_payment_id)

        return PaymentResponse.model_validate(updated_payment)

    async def handle_webhook(self, raw_body_bytes: bytes, signature: Optional[str] = None) -> Dict[str, str]:
        webhook_secret = settings.RAZORPAY_WEBHOOK_SECRET

        if not webhook_secret:
            if settings.ENVIRONMENT == "production":
                logger.error("RAZORPAY_WEBHOOK_SECRET is empty in production mode; rejecting webhook")
                return {"status": "ok"}
            else:
                logger.warning("RAZORPAY_WEBHOOK_SECRET is empty in development mode; proceeding without signature check")
        else:
            if not signature:
                logger.warning("invalid_webhook_signature: Missing signature header")
                return {"status": "ok"}
            expected = hmac.new(
                webhook_secret.encode('utf-8'),
                raw_body_bytes,
                hashlib.sha256
            ).hexdigest()
            if not hmac.compare_digest(expected, signature):
                logger.warning("invalid_webhook_signature: Webhook signature mismatch")
                return {"status": "ok"}

        try:
            payload = json.loads(raw_body_bytes.decode('utf-8'))
        except Exception:
            logger.warning("Invalid JSON payload in webhook")
            return {"status": "ok"}

        event = payload.get("event")
        payload_data = payload.get("payload", {})
        notifier = NotificationService()

        if event == "payment.captured":
            entity = payload_data.get("payment", {}).get("entity", {})
            order_id = entity.get("order_id")
            payment_id = entity.get("id")
            if order_id:
                payment = await self.payment_repo.get_by_razorpay_order_id(order_id)
                if payment is None:
                    # Not a normal booking: a drop deposit uses its own order.
                    from app.services import drop_service
                    outcome = await drop_service.handle_webhook_capture(self.payment_repo.db, order_id, payment_id)
                    if outcome is not None:
                        return {"status": f"drop_{outcome}"}
                    # ...or a team challenge entry (Valorant 3v3 and later).
                    from app.services import challenge_teams
                    done = await challenge_teams.confirm(self.payment_repo.db, order_id, payment_id)
                    if done is not None:
                        return {"status": f"challenge_{done.outcome}"}
                if payment:
                    # Row-locked for the same reason as verify_payment: this must
                    # not interleave with a concurrent owner "Release Slot" action.
                    booking = await self.booking_repo.get_by_id_with_lock(payment.booking_id)
                    if booking:
                        # Razorpay retries payment.captured on any non-2xx/timeout response, and
                        # this webhook fires independently of (and often alongside) the client's
                        # own verify_payment call for the same payment — so a booking that's
                        # already confirmed reaching here is the normal case, not an anomaly.
                        # Without this guard every retry/overlap re-sent the confirmation email
                        # and rewrote the QR file for every booking, not just occasionally.
                        already_confirmed = payment.status == PaymentStatus.CAPTURED or booking.status == BookingStatus.CONFIRMED
                        if already_confirmed:
                            logger.info(f"Webhook payment.captured for already-processed booking {booking.id}; skipping re-confirmation, still checking Route transfer")
                            # _create_route_transfer has its own atomic claim, so it's safe to
                            # call again here — this keeps the webhook as the reliable fallback
                            # for the Route split even when verify_payment already confirmed
                            # the booking but didn't get to run the transfer itself.
                            await self._create_route_transfer(booking, payment_id)
                            return {"status": "already_processed"}

                        if booking.status == BookingStatus.RELEASED_BY_OWNER:
                            logger.warning(f"Late webhook confirmation for owner-released booking {booking.id}; refunding the captured payment")
                            await self.payment_repo.update_status(payment.id, PaymentStatus.CAPTURED, razorpay_payment_id=payment_id)
                            await self._refund_and_close_expired_booking(
                                booking.id, reason="Payment captured after the café owner released this slot; auto-refunded"
                            )
                            return {"status": "released_refunded"}

                        # Anything not still awaiting payment is finished —
                        # cancelled by the customer, failed, already played out,
                        # or refunded after a release. payment.captured is
                        # delivered at-least-once and retried on any non-2xx, so
                        # the same event genuinely arrives again after the
                        # booking reached one of those states; without this guard
                        # it fell straight through to the confirmation block
                        # below and moved the booking back to CONFIRMED. That is
                        # the "late webhook resurrects a released slot" failure:
                        # the customer has been refunded and the slot put back on
                        # sale, so re-confirming can leave two valid bookings on
                        # one slot. verify_payment already rejects these states
                        # (see its PENDING_PAYMENT/RELEASED_BY_OWNER check); this
                        # brings the webhook path in line with it.
                        if booking.status != BookingStatus.PENDING_PAYMENT:
                            logger.warning(
                                f"Webhook payment.captured for booking {booking.id} in "
                                f"non-confirmable state {booking.status}; refusing to confirm"
                            )
                            if payment.status == PaymentStatus.REFUNDED:
                                # Already refunded — process_refund would no-op,
                                # but marking the payment CAPTURED again first
                                # would make it look refundable a second time.
                                return {"status": "already_refunded"}
                            await self.payment_repo.update_status(
                                payment.id, PaymentStatus.CAPTURED, razorpay_payment_id=payment_id
                            )
                            await self._refund_and_close_expired_booking(
                                booking.id,
                                reason=(
                                    f"Payment captured after the booking was already "
                                    f"{booking.status.value}; auto-refunded"
                                ),
                            )
                            return {"status": "not_confirmable_refunded"}

                        now_utc = datetime.now(timezone.utc)
                        created_dt = booking.created_at.replace(tzinfo=timezone.utc) if (booking.created_at and booking.created_at.tzinfo is None) else (booking.created_at or now_utc)

                        # Check TTL expiry before confirmation (> 900 seconds = 15 mins)
                        if booking.status == BookingStatus.PENDING_PAYMENT and (now_utc - created_dt).total_seconds() > 900:
                            logger.warning(f"Late webhook confirmation for expired booking {booking.id}; refunding the captured payment")
                            # P0-B4: Razorpay just told us this payment was actually
                            # captured — record that fact, then run the real refund
                            # path instead of just labeling the booking FAILED.
                            await self.payment_repo.update_status(payment.id, PaymentStatus.CAPTURED, razorpay_payment_id=payment_id)
                            await self._refund_and_close_expired_booking(booking.id)
                            return {"status": "ttl_expired_refunded"}

                        await self.payment_repo.update_status(payment.id, PaymentStatus.CAPTURED, razorpay_payment_id=payment_id)
                        qr_url = generate_and_save_qr_code(
                            booking_id=str(booking.id),
                            booking_reference=booking.booking_reference,
                            cafe_id=str(booking.cafe_id)
                        )
                        await self.booking_repo.update(booking.id, {
                            "status": BookingStatus.CONFIRMED,
                            "qr_code_url": qr_url
                        })
                        # A customer who closes the tab before verify returns is confirmed here,
                        # so this path sends the same messages verify_payment does.
                        await self._announce_confirmed(booking)
                        await self._create_route_transfer(booking, payment_id)
                        await self._backfill_phone_from_payment(booking.gamer_id, entity.get("contact"))

        elif event == "payment.failed":
            entity = payload_data.get("payment", {}).get("entity", {})
            order_id = entity.get("order_id")
            error_reason = entity.get("error_description", "Payment failed")
            if order_id:
                payment = await self.payment_repo.get_by_razorpay_order_id(order_id)
                if payment:
                    await self.payment_repo.update(payment.id, {
                        "status": PaymentStatus.FAILED,
                        "failure_reason": error_reason
                    })
                    await notifier.send_payment_failure(self.payment_repo.db, payment.booking_id)

        elif event == "settlement.processed":
            # The webhook carries only the settlement total (id/amount/utr),
            # never individual payment IDs — the actual payment-level mapping
            # only exists in the recon API, so this webhook is purely a
            # trigger to poll it for "today" (the settlement's created_at
            # date). The daily reconciliation cron is the fallback if this
            # webhook is ever missed.
            entity = payload_data.get("settlement", {}).get("entity", {})
            created_ts = entity.get("created_at")
            target_date = (
                datetime.fromtimestamp(created_ts, tz=timezone.utc).date()
                if created_ts else datetime.now(timezone.utc).date()
            )
            from app.services.settlement_service import SettlementService
            result = await SettlementService(self.payment_repo.db).reconcile_date(target_date)
            logger.info("Settlement webhook triggered recon: %s", result)

        elif event in ("account.activated", "account.suspended", "account.rejected"):
            entity = payload_data.get("account", {}).get("entity", {})
            account_id = entity.get("id")
            if account_id:
                from app.services.owner_payout_service import OwnerPayoutService
                from app.repositories.owner_payout_repository import OwnerPayoutRepository
                payout_repo = OwnerPayoutRepository(self.payment_repo.db)
                payout_service = OwnerPayoutService(payout_repo)
                await payout_service.handle_kyc_webhook(account_id, event)

        return {"status": "ok"}

    async def _refund_and_close_expired_booking(self, booking_id: UUID, reason: Optional[str] = None) -> None:
        """Shared by verify_payment/handle_webhook's TTL-expiry paths (P0-B4)
        and the "released before payment confirmed" race (see RELEASED_BY_OWNER
        handling above). The payment row must already be marked CAPTURED with
        a real razorpay_payment_id before calling this.

        On a successful refund, process_refund itself sets the booking to
        CANCELLED — this does not overwrite released_by/released_at/
        release_reason, which stay on the row as the permanent record of why
        it was released, independent of this final status/cancellation_reason.
        If the Razorpay API call fails, process_refund leaves the booking
        untouched — this must not be silently left in PENDING_PAYMENT (a
        customer's booking looking "still awaiting payment" while their money
        is actually captured and stuck), so on failure this puts it in FAILED
        with a reason flagging it needs a manual refund.
        """
        success_reason = reason or "Payment captured after 15-minute TTL window; auto-refunded"
        refund_result = await self.process_refund(booking_id)
        if refund_result["status"] in ("processed", "already_refunded"):
            final_reason = success_reason
        else:
            await self.booking_repo.update(booking_id, {"status": BookingStatus.FAILED})
            final_reason = (
                f"{success_reason} — automatic refund did NOT complete "
                f"({refund_result['status']}) — needs manual refund"
            )
        await self.booking_repo.update(booking_id, {"cancellation_reason": final_reason})

    async def process_refund(self, booking_id: UUID, admin_id: Optional[UUID] = None) -> Dict[str, Any]:
        payment = await self.payment_repo.get_by_booking_id(booking_id)
        if not payment:
            raise NotFoundException(message="Payment not found for booking", error_code="PAYMENT_NOT_FOUND")

        # P0-B4: idempotent — a retried call (duplicate cron tick, a webhook
        # retry, a double-click) must not fire a second real refund against
        # Razorpay for a payment this service already refunded.
        if payment.status == PaymentStatus.REFUNDED:
            logger.info(f"Payment for booking {booking_id} already refunded (refund_id={payment.refund_id}); skipping duplicate refund")
            return {
                "refundId": payment.refund_id,
                "status": "already_refunded",
                "amount": float(payment.amount)
            }

        # NOTE (Route, deliberately not auto-handled yet — needs live testing first):
        # if this booking's payment was already split to the café's linked account
        # (transfer_status == "transferred"), a plain refund on the original payment
        # can leave the books mismatched — the café's share already left the main
        # account. Razorpay can reverse a linked-account transfer, but that's a
        # separate API call this doesn't make. Flagging loudly rather than silently
        # under- or over-refunding until this is verified against a real transfer.
        from app.repositories.platform_fee_repository import PlatformFeeRepository
        fee_repo = PlatformFeeRepository(self.payment_repo.db)
        fee_row = await fee_repo.get_by_booking_id(booking_id)
        if fee_row and fee_row.transfer_status == "transferred":
            logger.warning(
                f"Refunding booking {booking_id} whose payment was already split via Route "
                f"(transfer {fee_row.razorpay_transfer_id}, café share INR {fee_row.owner_settlement_amount}) — "
                f"the café's share is NOT automatically clawed back by this refund. Reverse the "
                f"transfer manually in the Razorpay dashboard, or via the Route reversal API, until "
                f"automatic reversal is built and tested."
            )

        # Phase 1 manual café payouts cannot claw back money that already left
        # the bank: if this booking's platform fee was already covered by a
        # manual CafePayout, refunding it now is invisible to KHEL-O staff
        # unless we log it. This is purely an additive warning — no refund
        # behavior changes, no schema change (spec Edge Cases: "Phase 1 logs a
        # warning for manual follow-up at refund time when platform_fee_id
        # already has a CafePayoutItem").
        # Deferred until the refund actually succeeds below (see the
        # mark_refunded call) — writing this clawback before the refund is
        # attempted would durably reduce the café's payable for a refund that
        # might never happen (e.g. no razorpay_payment_id, or the Razorpay
        # API call fails and the payment is deliberately left CAPTURED).
        pending_clawback_adjustment = None
        if fee_row:
            from app.models.cafe_payout_item import CafePayoutItem
            from sqlalchemy import select as _select
            payout_item = (await self.payment_repo.db.execute(
                _select(CafePayoutItem).where(CafePayoutItem.platform_fee_id == fee_row.id)
            )).scalars().first()
            if payout_item:
                booking_for_log = await self.booking_repo.get_by_id(booking_id)
                booking_ref = booking_for_log.booking_reference if booking_for_log else str(booking_id)
                logger.warning(
                    f"Refunding booking {booking_ref} ({booking_id}) whose platform fee {fee_row.id} was "
                    f"already manually paid out via CafePayout {payout_item.payout_id} "
                    f"(amount INR {payout_item.amount_allocated}) — the café has already been paid for "
                    f"this booking's settlement. This refund WILL write a clawback adjustment against "
                    f"the café's future payable once the refund itself succeeds."
                )
                pending_clawback_adjustment = CafePayoutAdjustment(
                    cafe_id=booking_for_log.cafe_id,
                    booking_id=booking_id,
                    amount=-Decimal(str(fee_row.owner_settlement_amount)),
                    reason=f"Refunded after payout: booking {booking_ref}",
                    created_by_admin_id=admin_id,
                )

        if not payment.razorpay_payment_id:
            logger.warning(f"Payment for booking {booking_id} has no razorpay_payment_id; cannot refund via Razorpay")
            return {
                "refundId": None,
                "status": "no_payment_id",
                "amount": float(payment.amount),
                "message": "No Razorpay payment ID found; manual refund required"
            }

        if settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET:
            try:
                import base64
                import urllib.request

                auth_str = f"{settings.RAZORPAY_KEY_ID}:{settings.RAZORPAY_KEY_SECRET}"
                encoded_auth = base64.b64encode(auth_str.encode('utf-8')).decode('utf-8')

                refund_url = f"https://api.razorpay.com/v1/payments/{payment.razorpay_payment_id}/refund"
                payload_data = json.dumps({
                    "amount": int(round(payment.amount * 100)),
                    "notes": {
                        "booking_id": str(booking_id),
                        "refunded_by": str(admin_id)
                    }
                }).encode('utf-8')

                headers = {
                    "Authorization": f"Basic {encoded_auth}",
                    "Content-Type": "application/json"
                }

                req = urllib.request.Request(refund_url, data=payload_data, headers=headers, method="POST")
                with urllib.request.urlopen(req, timeout=10) as resp:
                    res_data = json.loads(resp.read().decode('utf-8'))
                    real_refund_id = res_data.get("id")
                    logger.info(f"Razorpay refund initiated: {real_refund_id} for booking {booking_id}")
            except Exception as e:
                # Previously this fell through to mark_refunded + send_refund_confirmation
                # regardless of whether the API call actually succeeded — meaning a failed
                # refund still told the customer their money was on its way, and the
                # fabricated "local_rfnd_..." ID made it look processed with nothing left
                # to retry. Stop here instead: leave the payment CAPTURED (not falsely
                # REFUNDED), record why on the payment row, and surface a status the caller
                # can act on rather than a lie.
                logger.error(f"Razorpay refund API failed for booking {booking_id}: {e}")
                await self.payment_repo.update(payment.id, {
                    "failure_reason": f"Refund API call failed: {str(e)[:400]} — needs manual refund"
                })
                return {
                    "refundId": None,
                    "status": "refund_api_failed",
                    "amount": float(payment.amount),
                    "message": "Automatic refund failed. The booking is cancelled but the customer has NOT been refunded or notified of a refund — process this manually in the Razorpay dashboard."
                }
        else:
            logger.warning("Razorpay credentials not configured; recording as pending manual refund")
            real_refund_id = None

        refund_id = real_refund_id or f"local_rfnd_{uuid4().hex[:8]}"
        refund_status = "processed" if real_refund_id else "pending_manual_refund"
        updated = await self.payment_repo.mark_refunded(payment.id, refund_id)

        if pending_clawback_adjustment is not None:
            self.payment_repo.db.add(pending_clawback_adjustment)
            await self.payment_repo.db.commit()
        elif fee_row:
            # Not yet paid out to the café — whether it's pending settlement
            # or already settled, a refunded booking must never become (or
            # remain) payable. Excluded permanently rather than deleted, so
            # the fee row stays visible for reconciliation/audit.
            fee_row.excluded_reason = "Booking refunded before payout"
            await self.payment_repo.db.commit()

        await self.booking_repo.update(booking_id, {"status": BookingStatus.CANCELLED})

        notifier = NotificationService()
        await notifier.send_refund_confirmation(self.payment_repo.db, booking_id)
        # Same reasoning as the confirmation path: the email above no-ops
        # without SES, and a customer whose booking was cancelled and refunded
        # is exactly who must not be left guessing. process_refund only loads
        # the payment, so fetch the booking for the gamer_id and reference.
        refunded_booking = await self.booking_repo.get_by_id(booking_id)
        if refunded_booking:
            await self._notify_customer(
                refunded_booking,
                title="Booking cancelled and refunded",
                message=f"Booking {refunded_booking.booking_reference} was cancelled. ₹{float(payment.amount):.2f} has been refunded to your original payment method.",
                notification_type="booking_cancelled"
            )

        return {
            "refundId": refund_id,
            "status": refund_status,
            "amount": float(payment.amount)
        }
