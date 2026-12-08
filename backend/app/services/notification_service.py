import html
from uuid import UUID
from typing import Any, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.config import settings
from app.core.logging import logger
from app.models.booking import Booking
from app.models.user import User
from app.models.cafe import Cafe
from app.models.hardware_tier import HardwareTier

# Mirrors frontend/src/globals.css's brand tokens (--primary, --secondary,
# --surface, --text-primary/-secondary) so transactional email matches the
# site instead of the generic purple-on-black these templates started with.
_BRAND_PRIMARY = "#E54D42"
_BRAND_PRIMARY_DARK = "#C83B31"
_BRAND_SECONDARY = "#18191E"
_BRAND_SURFACE = "#F1EFEA"
_BRAND_CARD = "#FFFFFF"
_BRAND_TEXT_PRIMARY = "#111318"
_BRAND_TEXT_SECONDARY = "#5A5E6B"
_BRAND_BORDER = "#E8E6E2"


def format_session_time(t) -> str:
    """18:30:00 -> "6:30 PM" (the way players read times)."""
    hour = t.hour % 12 or 12
    return f"{hour}:{t.minute:02d} {'AM' if t.hour < 12 else 'PM'}"


def _email_button(url: str, label: str) -> str:
    return (
        f'<a href="{url}" style="background-color: {_BRAND_PRIMARY}; color: #ffffff; '
        f'padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: 700; '
        f'display: inline-block; font-family: Arial, sans-serif;">{label}</a>'
    )


def _email_wrapper(body_html: str) -> str:
    """Shared card layout for every transactional email — wordmark header,
    white card on the site's warm cream background, muted footer."""
    return f"""
    <div style="background: {_BRAND_SURFACE}; padding: 32px 16px; font-family: Arial, sans-serif;">
        <div style="max-width: 480px; margin: 0 auto;">
            <div style="text-align: center; padding-bottom: 20px;">
                <span style="font-size: 22px; font-weight: 800; color: {_BRAND_SECONDARY}; letter-spacing: -0.5px;">
                    KHEL<span style="color: {_BRAND_PRIMARY};">-O</span>
                </span>
            </div>
            <div style="background: {_BRAND_CARD}; border: 1px solid {_BRAND_BORDER}; border-radius: 12px; padding: 32px; color: {_BRAND_TEXT_PRIMARY};">
                {body_html}
            </div>
            <p style="text-align: center; color: {_BRAND_TEXT_SECONDARY}; font-size: 12px; margin-top: 20px;">
                KHEL-O — Next Gen Gaming Cafe Platform
            </p>
        </div>
    </div>
    """


_ses_client: Any = None


def _get_ses_client() -> Any:
    global _ses_client
    if _ses_client is None:
        import boto3
        _ses_client = boto3.client(
            "ses",
            region_name=settings.AWS_REGION,
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
        )
    return _ses_client


def email_allowed(to_email: str) -> bool:
    """Production emails everyone; any other box only EMAIL_ALLOWLIST."""
    if settings.ENVIRONMENT == "production":
        return True
    address = (to_email or "").strip().lower()
    for entry in (e.strip().lower() for e in settings.EMAIL_ALLOWLIST.split(",")):
        if entry and (address == entry or (entry.startswith("@") and address.endswith(entry))):
            return True
    return False


class NotificationService:
    async def _send_resend_email(self, to_email: str, subject: str, html_body: str, booking_ref: str) -> bool:
        """SES is primary now that production access (50k/day, 14/s) is approved.
        Resend is the fallback for when SES creds are missing or a send fails.
        Name kept as-is since auth_service and the booking flows already call
        this method."""
        if not email_allowed(to_email):
            # Reported as sent so the flow carries on exactly as it would on prod.
            logger.info("email_held_outside_production", subject=subject, booking_ref=booking_ref)
            return True
        sent = await self._send_via_ses(to_email, subject, html_body, booking_ref)
        if sent:
            return True

        if settings.RESEND_API_KEY:
            logger.warning("ses_send_failed_falling_back_to_resend", to_email=to_email, booking_ref=booking_ref)
            return await self._send_via_resend(to_email, subject, html_body, booking_ref)

        return False

    async def _send_via_resend(self, to_email: str, subject: str, html_body: str, booking_ref: str) -> bool:
        import httpx

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.post(
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {settings.RESEND_API_KEY}"},
                    json={
                        "from": settings.RESEND_SENDER_EMAIL,
                        "to": [to_email],
                        "subject": subject,
                        "html": html_body,
                    },
                )
            if response.status_code >= 400:
                logger.error("resend_email_send_failed", status_code=response.status_code, body=response.text, to_email=to_email, booking_ref=booking_ref)
                return False
            logger.info("resend_email_sent_success", to_email=to_email, subject=subject, booking_ref=booking_ref)
            return True
        except Exception as e:
            logger.error("resend_email_send_failed", error=str(e), to_email=to_email, booking_ref=booking_ref)
            return False

    async def _send_via_ses(self, to_email: str, subject: str, html_body: str, booking_ref: str) -> bool:
        if not settings.AWS_ACCESS_KEY_ID or not settings.AWS_SECRET_ACCESS_KEY:
            logger.warning("ses_credentials_missing", message="AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY missing. Email notification skipped.", booking_ref=booking_ref)
            return False

        try:
            client = _get_ses_client()
            client.send_email(
                Source=settings.SES_SENDER_EMAIL,
                Destination={"ToAddresses": [to_email]},
                Message={
                    "Subject": {"Data": subject, "Charset": "UTF-8"},
                    "Body": {"Html": {"Data": html_body, "Charset": "UTF-8"}},
                },
            )
            logger.info("ses_email_sent_success", to_email=to_email, subject=subject, booking_ref=booking_ref)
            return True
        except Exception as e:
            logger.error("ses_email_send_failed", error=str(e), to_email=to_email, booking_ref=booking_ref)
            return False

    async def send_rich_email(self, to_email: str, subject: str, html_body: str, text_body: str, *, from_email: str,
                              reply_to: str | None, unsubscribe_url: str, ref: str) -> bool:
        """HTML + plain text, a real From name, Reply-To and the one-click unsubscribe headers
        Gmail looks for. SES first, Resend as the fallback. Held outside production."""
        if not email_allowed(to_email):
            logger.info("email_held_outside_production", subject=subject, booking_ref=ref)
            return True
        # Empty url = a personal-style letter: the unsubscribe link stays in the body, but the
        # bulk-mail header is left off because Gmail uses it to file mail under Promotions.
        headers = [
            {"Name": "List-Unsubscribe", "Value": f"<{unsubscribe_url}>"},
            {"Name": "List-Unsubscribe-Post", "Value": "List-Unsubscribe=One-Click"},
        ] if unsubscribe_url else []
        if settings.AWS_ACCESS_KEY_ID and settings.AWS_SECRET_ACCESS_KEY:
            try:
                import asyncio
                import boto3

                def _go() -> None:
                    client = boto3.client(
                        "sesv2", region_name=settings.AWS_REGION,
                        aws_access_key_id=settings.AWS_ACCESS_KEY_ID, aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
                    )
                    kwargs: dict = {
                        "FromEmailAddress": from_email,
                        "Destination": {"ToAddresses": [to_email]},
                        "Content": {"Simple": {
                            "Subject": {"Data": subject, "Charset": "UTF-8"},
                            "Body": ({"Html": {"Data": html_body, "Charset": "UTF-8"}, "Text": {"Data": text_body, "Charset": "UTF-8"}} if html_body else {"Text": {"Data": text_body, "Charset": "UTF-8"}}),
                            "Headers": headers,
                        }},
                    }
                    if not headers:
                        del kwargs["Content"]["Simple"]["Headers"]
                    if reply_to:
                        kwargs["ReplyToAddresses"] = [a.strip() for a in reply_to.split(",") if a.strip()]
                    client.send_email(**kwargs)

                await asyncio.to_thread(_go)
                logger.info("ses_rich_email_sent", subject=subject, booking_ref=ref)
                return True
            except Exception as e:
                logger.error("ses_rich_email_failed", error=str(e), booking_ref=ref)
        if settings.RESEND_API_KEY:
            try:
                import httpx

                async with httpx.AsyncClient(timeout=10.0) as client:
                    response = await client.post(
                        "https://api.resend.com/emails",
                        headers={"Authorization": f"Bearer {settings.RESEND_API_KEY}"},
                        json={"from": from_email, "to": [to_email], "subject": subject, **({"html": html_body} if html_body else {}), "text": text_body,
                              "reply_to": [a.strip() for a in reply_to.split(",") if a.strip()] if reply_to else None, "headers": {h["Name"]: h["Value"] for h in headers}},
                    )
                return response.status_code in (200, 201)
            except Exception as e:
                logger.error("resend_rich_email_failed", error=str(e), booking_ref=ref)
        return False

    async def send_booking_confirmation(self, db: AsyncSession, booking_id: UUID):
        try:
            stmt = select(Booking, User, Cafe, HardwareTier).join(
                User, Booking.gamer_id == User.id
            ).join(
                Cafe, Booking.cafe_id == Cafe.id
            ).join(
                HardwareTier, Booking.hardware_tier_id == HardwareTier.id
            ).where(Booking.id == booking_id)

            res = await db.execute(stmt)
            row = res.first()
            if not row:
                return

            booking, gamer, cafe, tier = row[0], row[1], row[2], row[3]
            gamer_first_name = (gamer.full_name or "Gamer").split()[0]
            qr_url = f"{settings.FRONTEND_URL}{booking.qr_code_url}" if booking.qr_code_url else ""

            subject = f"Your gaming session is confirmed! 🎮 [{booking.booking_reference}]"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">Hello {gamer_first_name}, your session is confirmed!</h2>
                <p style="font-size: 20px; font-weight: 700; color: {_BRAND_PRIMARY}; margin: 4px 0 20px;">{booking.booking_reference}</p>
                <p><strong>Café:</strong> {cafe.name} ({cafe.city})</p>
                <p><strong>Date & Time:</strong> {booking.session_date} at {booking.start_time}</p>
                <p><strong>Tier:</strong> {tier.name}</p>
                <p><strong>Total Paid:</strong> ₹{booking.total_amount}</p>
                {f'<div style="text-align:center; margin: 20px 0;"><img src="{qr_url}" alt="QR Code" style="width:200px;height:200px; border-radius: 8px; border: 1px solid {_BRAND_BORDER};"/></div>' if qr_url else ''}
                <p style="color: {_BRAND_TEXT_SECONDARY}; font-size: 14px;">Show this QR code when you arrive at the café.</p>
            """)
            await self._send_resend_email(gamer.email, subject, html_body, booking.booking_reference)
        except Exception as e:
            logger.error("send_booking_confirmation_error", error=str(e), booking_id=str(booking_id))

    async def send_payment_failure(self, db: AsyncSession, booking_id: UUID):
        try:
            stmt = select(Booking, User).join(User, Booking.gamer_id == User.id).where(Booking.id == booking_id)
            res = await db.execute(stmt)
            row = res.first()
            if not row:
                return
            booking, gamer = row[0], row[1]
            subject = f"Payment unsuccessful for booking [{booking.booking_reference}]"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">Payment unsuccessful</h2>
                <p>Your payment for booking <strong>{booking.booking_reference}</strong> (₹{booking.total_amount}) failed.</p>
                <p style="color: {_BRAND_TEXT_SECONDARY};">Please retry payment from your bookings tab.</p>
            """)
            await self._send_resend_email(gamer.email, subject, html_body, booking.booking_reference)
        except Exception as e:
            logger.error("send_payment_failure_error", error=str(e), booking_id=str(booking_id))

    async def send_session_reminder(self, db: AsyncSession, booking_id: UUID, minutes: int = 30):
        try:
            stmt = select(Booking, User, Cafe, HardwareTier).join(
                User, Booking.gamer_id == User.id
            ).join(
                Cafe, Booking.cafe_id == Cafe.id
            ).join(
                HardwareTier, Booking.hardware_tier_id == HardwareTier.id
            ).where(Booking.id == booking_id)
            res = await db.execute(stmt)
            row = res.first()
            if not row:
                return
            booking, gamer, cafe, tier = row[0], row[1], row[2], row[3]
            first_name = html.escape((gamer.full_name or "there").split()[0])
            cafe_name = html.escape(cafe.name)
            start_label = format_session_time(booking.start_time)
            address = html.escape(", ".join(p for p in (cafe.address_line1, cafe.city) if p))
            directions = (
                f' · <a href="{html.escape(cafe.google_maps_url)}" style="color: {_BRAND_PRIMARY};">Directions</a>'
                if cafe.google_maps_url else ""
            )
            pass_url = f"{settings.FRONTEND_URL}/bookings/{booking.id}"

            subject = f"{cafe.name} at {start_label}: your session starts in {minutes} min [{booking.booking_reference}]"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">Hi {first_name}, see you at {start_label}</h2>
                <p>Your <strong>{html.escape(tier.name)}</strong> session at <strong>{cafe_name}</strong> starts in about {minutes} minutes.</p>
                <p style="color: {_BRAND_TEXT_SECONDARY};">{address}{directions}</p>
                <div style="text-align: center; margin: 24px 0;">{_email_button(pass_url, "Open my booking pass")}</div>
                <p style="color: {_BRAND_TEXT_SECONDARY}; font-size: 14px;">Show the QR code on your pass at the counter to check in.</p>
            """)
            await self._send_resend_email(gamer.email, subject, html_body, booking.booking_reference)
        except Exception as e:
            logger.error("send_session_reminder_error", error=str(e), booking_id=str(booking_id))

    async def send_session_started(self, db: AsyncSession, booking_id: UUID):
        """The customer has been checked in: their session is on. Warm, short, and a way back to Khelo."""
        try:
            row = (await db.execute(select(Booking, User, Cafe).join(User, Booking.gamer_id == User.id)
                                    .join(Cafe, Booking.cafe_id == Cafe.id).where(Booking.id == booking_id))).first()
            if not row:
                return
            booking, gamer, cafe = row[0], row[1], row[2]
            first_name = html.escape((gamer.full_name or "there").split()[0])
            end_label = format_session_time(booking.end_time)
            subject = f"Your session at {cafe.name} has started 🎮 [{booking.booking_reference}]"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">Game on, {first_name}!</h2>
                <p>You are checked in at <strong>{html.escape(cafe.name)}</strong>. Your session runs until <strong>{end_label}</strong>. Have a great time.</p>
                <div style="text-align: center; margin: 24px 0;">{_email_button(f"{settings.FRONTEND_URL}/cafe/{cafe.id}", "Book your next game")}</div>
                <p style="color: {_BRAND_TEXT_SECONDARY}; font-size: 14px;">Need more time? Ask at the counter.</p>
            """)
            await self._send_resend_email(gamer.email, subject, html_body, booking.booking_reference)
        except Exception as e:
            logger.error("send_session_started_error", error=str(e), booking_id=str(booking_id))

    async def send_refund_confirmation(self, db: AsyncSession, booking_id: UUID):
        try:
            stmt = select(Booking, User).join(User, Booking.gamer_id == User.id).where(Booking.id == booking_id)
            res = await db.execute(stmt)
            row = res.first()
            if not row:
                return
            booking, gamer = row[0], row[1]
            subject = f"Refund processed — [{booking.booking_reference}]"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">Refund processed</h2>
                <p>Your refund of <strong>₹{booking.total_amount}</strong> for booking <strong>{booking.booking_reference}</strong> has been processed.</p>
                <p style="color: {_BRAND_TEXT_SECONDARY};">Expect it in your account within 3-5 business days.</p>
            """)
            await self._send_resend_email(gamer.email, subject, html_body, booking.booking_reference)
        except Exception as e:
            logger.error("send_refund_confirmation_error", error=str(e), booking_id=str(booking_id))

    async def send_owner_pay_link_paid(self, to_email: str, cafe_name: str, customer: str, phone: Optional[str],
                                       when: str, amount: str, reference: str) -> bool:
        """The café owner is told a customer paid through the café's own pay link."""
        try:
            call = f"<p><strong>Phone:</strong> {html.escape(phone)}</p>" if phone else ""
            subject = f"{customer} paid {amount} for {when} [{reference}]"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">Your pay link was paid</h2>
                <p><strong>{html.escape(customer)}</strong> paid <strong>{html.escape(amount)}</strong> for <strong>{html.escape(when)}</strong> at {html.escape(cafe_name)}.</p>
                {call}
                <p style="color: {_BRAND_TEXT_SECONDARY};">Their slot is confirmed and the machine is kept for them. You can see them in the Later tab of your Counter.</p>
            """)
            return await self._send_resend_email(to_email, subject, html_body, reference)
        except Exception as e:
            logger.error("send_owner_pay_link_paid_error", error=str(e), booking_ref=reference)
            return False

    async def send_cafe_suspended(self, db: AsyncSession, cafe_id: UUID, reason: str) -> bool:
        try:
            stmt = select(Cafe, User).join(User, Cafe.owner_id == User.id).where(Cafe.id == cafe_id)
            res = await db.execute(stmt)
            row = res.first()
            if not row:
                return False
            cafe, owner = row[0], row[1]
            subject = f"Your café has been suspended on KHEL-O — {cafe.name}"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">Your café has been suspended</h2>
                <p><strong>{cafe.name}</strong> has been suspended from KHEL-O and is no longer visible to gamers.</p>
                <p><strong>Reason:</strong> {reason}</p>
                <p style="color: {_BRAND_TEXT_SECONDARY};">If you believe this was done in error, please contact KHEL-O support.</p>
            """)
            return await self._send_resend_email(owner.email, subject, html_body, f"SUSPEND-{cafe.name}")
        except Exception as e:
            logger.error("send_cafe_suspended_error", error=str(e), cafe_id=str(cafe_id))
            return False

    async def send_staff_invitation(self, email: str, full_name: str, venue_name: str, invite_url: str) -> bool:
        try:
            subject = f"You've been invited to join {venue_name} on KHEL-O! 🎮"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">Staff Invitation</h2>
                <p>Hello <strong>{full_name}</strong>,</p>
                <p>You have been invited to join <strong>{venue_name}</strong> as a staff member on KHEL-O's café management platform.</p>
                <p>Click below to accept your invitation and set up your account password:</p>
                <div style="margin: 24px 0; text-align: center;">
                    {_email_button(invite_url, "Accept Invitation & Set Password")}
                </div>
                <p style="color: {_BRAND_TEXT_SECONDARY}; font-size: 13px;">Or copy and paste this link into your browser:<br/><a href="{invite_url}" style="color: {_BRAND_PRIMARY_DARK}; word-break: break-all;">{invite_url}</a></p>
                <p style="color: {_BRAND_TEXT_SECONDARY}; font-size: 12px; margin-top: 20px; margin-bottom: 0;">This invitation link will expire in 7 days.</p>
            """)
            return await self._send_resend_email(email, subject, html_body, f"INVITE-{venue_name}")
        except Exception as e:
            logger.error("send_staff_invitation_error", error=str(e), email=email)
            return False

    async def send_password_reset(self, email: str, full_name: str, reset_url: str) -> bool:
        try:
            subject = "Reset your KHEL-O password"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">Password Reset</h2>
                <p>Hello <strong>{full_name or 'there'}</strong>,</p>
                <p>We received a request to reset the password on your KHEL-O account. Click below to choose a new one:</p>
                <div style="margin: 24px 0; text-align: center;">
                    {_email_button(reset_url, "Reset Password")}
                </div>
                <p style="color: {_BRAND_TEXT_SECONDARY}; font-size: 13px;">Or copy and paste this link into your browser:<br/><a href="{reset_url}" style="color: {_BRAND_PRIMARY_DARK}; word-break: break-all;">{reset_url}</a></p>
                <p style="color: {_BRAND_TEXT_SECONDARY}; font-size: 12px; margin-top: 20px; margin-bottom: 0;">This link will expire in 30 minutes. If you didn't request this, you can safely ignore this email — your password won't change.</p>
            """)
            return await self._send_resend_email(email, subject, html_body, "PASSWORD-RESET")
        except Exception as e:
            logger.error("send_password_reset_error", error=str(e), email=email)
            return False

    async def send_payout_details_changed(self, email: str, full_name: str) -> bool:
        try:
            subject = "Your KHEL-O payout details were changed"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">Payout details updated</h2>
                <p>Hello <strong>{full_name or 'there'}</strong>,</p>
                <p>The payout destination on your KHEL-O café account was just changed. This is where
                your future weekly payouts will be sent.</p>
                <p style="color: {_BRAND_TEXT_SECONDARY};">If you made this change, no action is needed.
                If you didn't, please contact KHEL-O support immediately and change your account
                password.</p>
            """)
            return await self._send_resend_email(email, subject, html_body, "PAYOUT-DETAILS-CHANGED")
        except Exception as e:
            logger.error("send_payout_details_changed_error", error=str(e), email=email)
            return False

    async def send_contact_message(self, to_email: str, name: str, from_email: str, category: str, message: str) -> bool:
        try:
            safe_name = html.escape(name)
            safe_message = html.escape(message).replace("\n", "<br/>")
            subject = f"KHEL-O contact form: {category}"
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">New contact form submission</h2>
                <p><strong>From:</strong> {safe_name} &lt;{html.escape(from_email)}&gt;</p>
                <p><strong>Category:</strong> {html.escape(category)}</p>
                <p style="color: {_BRAND_TEXT_SECONDARY}; margin-top: 16px;">{safe_message}</p>
            """)
            return await self._send_resend_email(to_email, subject, html_body, "CONTACT-FORM")
        except Exception as e:
            logger.error("send_contact_message_error", error=str(e), from_email=from_email)
            return False

    async def send_career_application(self, to_email: str, role: str, name: str, email: str, phone: str, admin_url: str) -> bool:
        """Tell the founder a new job application arrived. The résumé is opened in the admin, never emailed."""
        try:
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">New application: {html.escape(role)}</h2>
                <p><strong>{html.escape(name)}</strong></p>
                <p>{html.escape(email)} &middot; {html.escape(phone)}</p>
                <p style="margin-top: 16px;"><a href="{html.escape(admin_url)}">Open the application and résumé in the admin</a></p>
            """)
            return await self._send_resend_email(to_email, f"New application: {role} ({name})", html_body, "CAREERS")
        except Exception as e:
            logger.error("send_career_application_error", error=str(e))
            return False

    async def send_career_dropoff(self, to_email: str, role: str, name: str, phone: str, email: str, filled: str, where: str) -> bool:
        """Someone started the application, typed how to reach them, and left without sending it."""
        try:
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">{html.escape(name)} started applying but didn't finish</h2>
                <p>{html.escape(role)}</p>
                <p>{html.escape(phone)}{' &middot; ' if phone and email else ''}{html.escape(email)}</p>
                <p>Filled in: {html.escape(filled)}<br>{html.escape(where)}</p>
                <p style="margin-top: 16px;">A quick message often gets them to finish.</p>
            """)
            return await self._send_resend_email(to_email, f"Didn't finish applying: {name} ({role})", html_body, "CAREERS")
        except Exception as e:
            logger.error("send_career_dropoff_error", error=str(e))
            return False

    async def send_support_ticket(self, to_email: str, rows: list[tuple[str, str]], admin_url: str) -> bool:
        """Tell the support inbox a new ticket was raised. `rows` are (label, value) pairs."""
        try:
            subject = next((v for k, v in rows if k == "Subject"), "New ticket")
            body = "".join(
                f'<p style="margin: 4px 0;"><strong>{html.escape(k)}:</strong> {html.escape(v)}</p>' for k, v in rows
            )
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">New support ticket</h2>
                {body}
                <p style="margin-top: 20px;">{_email_button(admin_url, "Open Support")}</p>
            """)
            return await self._send_resend_email(to_email, f"Support ticket: {subject}", html_body, "SUPPORT-TICKET")
        except Exception as e:
            logger.error("send_support_ticket_error", error=str(e))
            return False

    async def send_gta6_mail(self, to_email: str, subject: str, heading: str, rows: list[tuple[str, str]],
                             url: str, button_label: str) -> bool:
        """One small email for a GTA 6 slot request: to the founder when a request comes in, to the player
        when it is answered. `rows` are (label, value) pairs."""
        try:
            body = "".join(
                f'<p style="margin: 4px 0;"><strong>{html.escape(k)}:</strong> {html.escape(v)}</p>' for k, v in rows
            )
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">{html.escape(heading)}</h2>
                {body}
                <p style="margin-top: 20px;">{_email_button(url, button_label)}</p>
            """)
            return await self._send_resend_email(to_email, subject, html_body, "GTA6-REQUEST")
        except Exception as e:
            logger.error("send_gta6_mail_error", error=str(e))
            return False

    async def send_owner_intro(self, to_email: str, rows: list[tuple[str, str]], admin_url: str) -> bool:
        """Tell the outreach inbox a player introduced a café owner. `rows`
        are (label, value) pairs already chosen by the caller."""
        try:
            cafe = next((v for k, v in rows if k == "Café"), "a café")
            body = "".join(
                f'<p style="margin: 4px 0;"><strong>{html.escape(k)}:</strong> {html.escape(v)}</p>' for k, v in rows
            )
            html_body = _email_wrapper(f"""
                <h2 style="margin-top: 0; color: {_BRAND_TEXT_PRIMARY};">New owner intro 👀</h2>
                <p style="color: {_BRAND_TEXT_SECONDARY};">A player knows the owner of {html.escape(cafe)}.</p>
                {body}
                <p style="margin-top: 20px;">{_email_button(admin_url, "Open Leads")}</p>
            """)
            return await self._send_resend_email(to_email, f"Owner intro: {cafe}", html_body, "OWNER-INTRO")
        except Exception as e:
            logger.error("send_owner_intro_error", error=str(e))
            return False

