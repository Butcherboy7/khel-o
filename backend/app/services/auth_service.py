from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any, Tuple
from uuid import UUID, uuid4
from jose import jwt, JWTError, ExpiredSignatureError
import httpx

from app.config import settings
from app.repositories.user_repository import UserRepository
from app.schemas.user import UserCreateRequest, UserResponse
from app.models.user import User, UserRole
from app.core.security import get_password_hash, verify_password
from app.core.exceptions import AuthException, ConflictException, ForbiddenException, BadRequestException
from app.core.logging import logger

ALGORITHM = "HS256"

class AuthService:
    def __init__(self, user_repo: UserRepository):
        self.user_repo = user_repo

    async def _user_response_with_roles(self, user: User) -> Dict[str, Any]:
        """UserResponse plus the real roles list from user_roles — the sole
        source of truth for authorization. Every auth endpoint that returns a
        user (register/login/google) must include this, or the frontend has
        no way to know about roles beyond the single legacy `role` column
        until it separately calls /auth/me — which login flows don't do."""
        from app.api.deps import get_user_roles
        roles = await get_user_roles(user.id, self.user_repo.db)
        user_dict = UserResponse.model_validate(user).model_dump(by_alias=True)
        user_dict["roles"] = roles
        user_dict["hasPassword"] = user.password_hash is not None
        return user_dict

    @staticmethod
    def _issued_before_cutoff(user: User, payload: Dict[str, Any]) -> bool:
        """True when this login predates the account being claimed (sessions_valid_from)."""
        cutoff = getattr(user, "sessions_valid_from", None)
        if cutoff is None:
            return False
        if cutoff.tzinfo is None:
            cutoff = cutoff.replace(tzinfo=timezone.utc)
        iat = payload.get("iat")
        return iat is None or int(iat) < int(cutoff.timestamp())

    async def _cut_off_earlier_logins(self, user_id) -> None:
        await self.user_repo.update(user_id, {"sessions_valid_from": datetime.now(timezone.utc)})

    def create_tokens(self, user: User) -> Tuple[str, str]:
        now = datetime.now(timezone.utc)
        
        role_str = user.role.value if hasattr(user.role, "value") else str(user.role)

        # Access Token
        access_exp = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
        access_payload = {
            "sub": str(user.id),
            "email": user.email,
            "role": role_str,
            "type": "access",
            "iat": int(now.timestamp()),
            "exp": access_exp
        }
        access_token = jwt.encode(access_payload, settings.SECRET_KEY, algorithm=ALGORITHM)

        # Refresh Token
        refresh_exp = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
        refresh_payload = {
            "sub": str(user.id),
            "type": "refresh",
            "iat": int(now.timestamp()),
            "exp": refresh_exp
        }
        refresh_token = jwt.encode(refresh_payload, settings.SECRET_KEY, algorithm=ALGORITHM)

        return access_token, refresh_token

    async def _claim_pending_staff_invitations(self, user: User) -> None:
        from app.repositories.staff_invitation_repository import StaffInvitationRepository
        inv_repo = StaffInvitationRepository(self.user_repo.db)
        pending_invites = await inv_repo.get_pending_by_email(user.email)
        for inv in pending_invites:
            await self.user_repo.update_role(user.id, UserRole.STAFF, cafe_id=inv.venue_id)
            await inv_repo.update_status(inv.id, "accepted")

    async def _record_signup_consent(self, user: User) -> None:
        """The notice under the sign-up button ("We use your activity on KHEL-O
        to suggest cafes you'll love") was on screen; tapping Continue is the
        consent. Logged with the notice version, for the record."""
        from app.services import tracking_consent_service
        await tracking_consent_service.record(self.user_repo.db, user.id, "accepted", "signup")

    async def register_with_email(self, user_data: UserCreateRequest) -> Dict[str, Any]:
        clean_email = user_data.email.strip().lower()
        existing = await self.user_repo.get_by_email(clean_email)
        if existing:
            raise ConflictException(
                message="An account with this email already exists",
                error_code="EMAIL_ALREADY_EXISTS"
            )

        hashed_password = get_password_hash(user_data.password)
        
        user_dict = {
            "id": uuid4(),
            "email": clean_email,
            "password_hash": hashed_password,
            "full_name": user_data.full_name.strip(),
            "phone_number": user_data.phone_number,
            "role": UserRole.GAMER,
            "is_active": True,
            "google_id": None,
            "avatar_url": None,
            "city": user_data.city,
            "acquisition_source": user_data.acquisition_source,
            "acquisition_medium": user_data.acquisition_medium,
            "acquisition_campaign": user_data.acquisition_campaign,
        }

        created_user = await self.user_repo.create(user_dict)
        await self._claim_pending_staff_invitations(created_user)
        await self._record_signup_consent(created_user)

        if user_data.session_id:
            from app.repositories.analytics_event_repository import AnalyticsEventRepository
            await AnalyticsEventRepository(self.user_repo.db).backfill_session(
                user_data.session_id, created_user.id
            )

        access_token, refresh_token = self.create_tokens(created_user)

        return {
            "accessToken": access_token,
            "refreshToken": refresh_token,
            "user": await self._user_response_with_roles(created_user)
        }

    async def login_with_email(self, email: str, password: str) -> Dict[str, Any]:
        clean_email = email.strip().lower()
        user = await self.user_repo.get_by_email(clean_email)
        
        if not user:
            raise AuthException(message="Invalid email or password", error_code="UNAUTHORIZED")

        if not user.password_hash:
            raise AuthException(
                message="This account uses Google Sign In. Please login with Google.",
                error_code="UNAUTHORIZED"
            )

        if not verify_password(password, user.password_hash):
            raise AuthException(message="Invalid email or password", error_code="UNAUTHORIZED")

        if not user.is_active:
            raise ForbiddenException(message="Your account has been deactivated", error_code="ACCOUNT_DEACTIVATED")

        access_token, refresh_token = self.create_tokens(user)

        return {
            "accessToken": access_token,
            "refreshToken": refresh_token,
            "user": await self._user_response_with_roles(user)
        }

    async def verify_google_id_token(self, id_token: str) -> Dict[str, Any]:
        """Verify a Google id_token against Google and return its claims.

        Shared by login (any Google claims are enough to log in or link an
        account) and by the Google-only re-authentication path for account
        settings (which additionally checks `sub` against the stored
        google_id -- see auth.update_me).
        """
        url = f"https://oauth2.googleapis.com/tokeninfo?id_token={id_token}"
        async with httpx.AsyncClient() as client:
            res = await client.get(url)

        if res.status_code != 200:
            raise AuthException(message="Invalid Google token", error_code="UNAUTHORIZED")

        token_info = res.json()

        if settings.GOOGLE_CLIENT_ID and token_info.get("aud") != settings.GOOGLE_CLIENT_ID:
            raise AuthException(message="Token audience mismatch", error_code="UNAUTHORIZED")

        if not token_info.get("sub"):
            raise AuthException(message="Invalid Google payload", error_code="UNAUTHORIZED")

        return token_info

    async def login_with_google(self, id_token: str) -> Dict[str, Any]:
        token_info = await self.verify_google_id_token(id_token)

        google_id = token_info.get("sub")
        email = token_info.get("email", "").strip().lower()
        full_name = token_info.get("name", "Google User")
        avatar_url = token_info.get("picture")

        if not email:
            raise AuthException(message="Invalid Google payload", error_code="UNAUTHORIZED")

        # 1. Check if user exists by google_id
        user = await self.user_repo.get_by_google_id(google_id)
        if user:
            if not user.is_active:
                raise ForbiddenException(message="Your account has been deactivated", error_code="ACCOUNT_DEACTIVATED")
            access_token, refresh_token = self.create_tokens(user)
            return {
                "accessToken": access_token,
                "refreshToken": refresh_token,
                "user": await self._user_response_with_roles(user)
            }

        # 2. Check if user exists by email
        user_by_email = await self.user_repo.get_by_email(email)
        if user_by_email:
            if not user_by_email.is_active:
                raise ForbiddenException(message="Your account has been deactivated", error_code="ACCOUNT_DEACTIVATED")
            # An account made from just a name, number and email (no password, no Google
            # link) is being claimed by the real owner of that email: every login issued
            # before now stops working.
            unclaimed = not user_by_email.password_hash and not user_by_email.google_id
            # Link Google ID and avatar
            updated_data = {"google_id": google_id}
            if unclaimed:
                updated_data["sessions_valid_from"] = datetime.now(timezone.utc)
            if avatar_url and not user_by_email.avatar_url:
                updated_data["avatar_url"] = avatar_url
            user = await self.user_repo.update(user_by_email.id, updated_data)
        else:
            # 3. Create new user
            user_dict = {
                "id": uuid4(),
                "email": email,
                "password_hash": None,
                "google_id": google_id,
                "full_name": full_name,
                "avatar_url": avatar_url,
                "role": UserRole.GAMER,
                "is_active": True
            }
            user = await self.user_repo.create(user_dict)
            await self._claim_pending_staff_invitations(user)
            await self._record_signup_consent(user)

        access_token, refresh_token = self.create_tokens(user)
        return {
            "accessToken": access_token,
            "refreshToken": refresh_token,
            "user": await self._user_response_with_roles(user)
        }

    async def refresh_access_token(self, refresh_token: str) -> Dict[str, Any]:
        try:
            payload = jwt.decode(refresh_token, settings.SECRET_KEY, algorithms=[ALGORITHM])
        except ExpiredSignatureError:
            raise AuthException(message="Invalid or expired refresh token", error_code="UNAUTHORIZED")
        except JWTError:
            raise AuthException(message="Invalid or expired refresh token", error_code="UNAUTHORIZED")

        if payload.get("type") != "refresh":
            raise AuthException(message="Invalid or expired refresh token", error_code="UNAUTHORIZED")

        sub = payload.get("sub")
        if not sub:
            raise AuthException(message="Invalid or expired refresh token", error_code="UNAUTHORIZED")

        try:
            user_id = UUID(sub)
        except ValueError:
            raise AuthException(message="Invalid or expired refresh token", error_code="UNAUTHORIZED")

        user = await self.user_repo.get_by_id(user_id)
        if not user or not user.is_active:
            raise AuthException(message="Invalid or expired refresh token", error_code="UNAUTHORIZED")
        if self._issued_before_cutoff(user, payload):
            raise AuthException(message="Invalid or expired refresh token", error_code="UNAUTHORIZED")

        now = datetime.now(timezone.utc)
        access_exp = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
        role_str = user.role.value if hasattr(user.role, "value") else str(user.role)
        access_payload = {
            "sub": str(user.id),
            "email": user.email,
            "role": role_str,
            "type": "access",
            "iat": int(now.timestamp()),
            "exp": access_exp
        }
        new_access_token = jwt.encode(access_payload, settings.SECRET_KEY, algorithm=ALGORITHM)

        # Sliding refresh token: reissue with a fresh REFRESH_TOKEN_EXPIRE_DAYS
        # expiry on every use, so an actively-used session never hits the
        # original 30-day ceiling. The frontend interceptor overwrites its
        # stored refresh token with whatever this endpoint returns, so this
        # response MUST include one — omitting it previously left the
        # frontend storing "undefined" as the refresh token (see client.ts).
        refresh_exp = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
        new_refresh_token = jwt.encode(
            {"sub": str(user.id), "type": "refresh", "iat": int(now.timestamp()), "exp": refresh_exp},
            settings.SECRET_KEY,
            algorithm=ALGORITHM
        )

        return {
            "accessToken": new_access_token,
            "refreshToken": new_refresh_token
        }

    async def get_current_user(self, token: str) -> User:
        try:
            payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
        except ExpiredSignatureError:
            raise AuthException(message="Session expired. Please login again.", error_code="UNAUTHORIZED")
        except JWTError:
            raise AuthException(message="Invalid authentication token", error_code="UNAUTHORIZED")

        if payload.get("type") != "access":
            raise AuthException(message="Invalid authentication token", error_code="UNAUTHORIZED")

        sub = payload.get("sub")
        if not sub:
            raise AuthException(message="Invalid authentication token", error_code="UNAUTHORIZED")

        try:
            user_id = UUID(sub)
        except ValueError:
            raise AuthException(message="Invalid authentication token", error_code="UNAUTHORIZED")

        user = await self.user_repo.get_by_id(user_id)
        if not user:
            raise AuthException(message="Invalid authentication token", error_code="UNAUTHORIZED")

        if not user.is_active:
            raise ForbiddenException(message="Your account has been deactivated", error_code="ACCOUNT_DEACTIVATED")

        if self._issued_before_cutoff(user, payload):
            raise AuthException(message="Session expired. Please login again.", error_code="UNAUTHORIZED")

        return user

    async def switch_active_role(self, user: User, target_role: str, db_session) -> Dict[str, Any]:
        target_role = target_role.strip().lower()
        if target_role not in ["gamer", "cafe_owner", "staff", "admin", "intern"]:
            raise ForbiddenException("Invalid target role", error_code="INVALID_ROLE")

        from sqlalchemy import select
        from app.models.user_role import UserRoleMapping
        from app.models.cafe import Cafe, VerificationStatus

        stmt = select(UserRoleMapping).where(UserRoleMapping.user_id == user.id)
        res = await db_session.execute(stmt)
        user_roles = res.scalars().all()
        roles_list = list(set([r.role.value if hasattr(r.role, "value") else str(r.role) for r in user_roles] + ["gamer"]))

        if target_role not in roles_list:
            if target_role == "cafe_owner":
                stmt_cafe = select(Cafe).where(Cafe.owner_id == user.id, Cafe.verification_status == VerificationStatus.VERIFIED)
                res_cafe = await db_session.execute(stmt_cafe)
                cafe = res_cafe.scalars().first()
                if not cafe:
                    raise ForbiddenException("Only verified café owners can switch to Owner mode", error_code="ROLE_NOT_GRANTED")
                roles_list.append("cafe_owner")
            elif target_role not in ["gamer"]:
                raise ForbiddenException(f"Account does not have {target_role} entitlement", error_code="ROLE_NOT_GRANTED")

        now = datetime.now(timezone.utc)
        access_exp = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
        access_payload = {
            "sub": str(user.id),
            "email": user.email,
            "role": target_role,
            "roles": roles_list,
            "active_role": target_role,
            "type": "access",
            "iat": int(now.timestamp()),
            "exp": access_exp
        }
        access_token = jwt.encode(access_payload, settings.SECRET_KEY, algorithm=ALGORITHM)
        refresh_exp = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
        refresh_token = jwt.encode({"sub": str(user.id), "type": "refresh", "iat": int(now.timestamp()), "exp": refresh_exp}, settings.SECRET_KEY, algorithm=ALGORITHM)

        user_dict = UserResponse.model_validate(user).model_dump(by_alias=True)
        user_dict["roles"] = roles_list

        return {
            "accessToken": access_token,
            "refreshToken": refresh_token,
            "activeRole": target_role,
            "availableRoles": roles_list,
            "user": user_dict
        }

    async def request_password_reset(self, email: str) -> None:
        """Generate a reset token and email it, if the address belongs to an account.

        Always succeeds from the caller's point of view — never reveals whether the
        email is registered, so this endpoint can't be used to enumerate accounts.
        """
        import secrets
        from app.repositories.password_reset_repository import PasswordResetRepository
        from app.models.password_reset_token import PasswordResetToken
        from app.services.notification_service import NotificationService

        clean_email = email.strip().lower()
        user = await self.user_repo.get_by_email(clean_email)
        if not user or not user.is_active:
            return

        reset_repo = PasswordResetRepository(self.user_repo.db)
        await reset_repo.invalidate_all_for_user(user.id)

        token = secrets.token_urlsafe(32)
        reset_token = PasswordResetToken(
            user_id=user.id,
            token=token,
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
        )
        await reset_repo.create(reset_token)

        reset_url = f"{settings.FRONTEND_URL}/reset-password?token={token}"
        notifier = NotificationService()
        sent = await notifier.send_password_reset(user.email, user.full_name, reset_url)
        if not sent:
            logger.warning("password_reset_email_not_sent", user_id=str(user.id))

    async def reset_password(self, token: str, new_password: str) -> None:
        from app.repositories.password_reset_repository import PasswordResetRepository

        reset_repo = PasswordResetRepository(self.user_repo.db)
        reset_token = await reset_repo.get_by_token(token)
        if not reset_token:
            raise BadRequestException(message="This reset link is invalid.", error_code="INVALID_RESET_TOKEN")

        if reset_token.used_at is not None:
            raise BadRequestException(message="This reset link has already been used.", error_code="RESET_TOKEN_USED")

        expires_at = reset_token.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at < datetime.now(timezone.utc):
            raise BadRequestException(message="This reset link has expired. Please request a new one.", error_code="RESET_TOKEN_EXPIRED")

        claimed = await self.user_repo.get_by_id(reset_token.user_id)
        changes = {"password_hash": get_password_hash(new_password)}
        if claimed is not None and not claimed.password_hash:
            # First password on an account that had none: earlier logins stop working.
            changes["sessions_valid_from"] = datetime.now(timezone.utc)
        await self.user_repo.update(reset_token.user_id, changes)
        await reset_repo.mark_used(reset_token.id)
