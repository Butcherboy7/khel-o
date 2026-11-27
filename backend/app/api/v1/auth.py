from typing import Optional
from datetime import datetime, timezone
from uuid import uuid4
from fastapi import APIRouter, Depends, Request, status, Query
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel, Field, ConfigDict

from app.database import get_db
from app.schemas.user import (
    UserCreateRequest,
    LoginRequest,
    GoogleAuthRequest,
    RefreshTokenRequest,
    SwitchRoleRequest,
    UserResponse,
    UserUpdateRequest
)
from app.repositories.user_repository import UserRepository
from app.repositories.cafe_repository import CafeRepository
from app.repositories.staff_invitation_repository import StaffInvitationRepository
from app.services.auth_service import AuthService
from app.services.account_deletion_service import delete_account as run_deletion
from app.api.deps import get_current_user, get_current_active_user
from app.models.user import User, UserRole
from app.core.security import get_password_hash, verify_password
from app.core.exceptions import BadRequestException, NotFoundException, AuthException
from app.core import bot_guard

def to_camel(string: str) -> str:
    components = string.split('_')
    return components[0] + ''.join(x.title() for x in components[1:])

class AcceptInvitationRequest(BaseModel):
    token: str = Field(..., min_length=1)
    password: str = Field(..., min_length=6)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3)
    form_ticket: Optional[str] = Field(None, max_length=120)
    website: Optional[str] = Field(None, max_length=200)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=6)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    # Matches UserCreateRequest.password (registration) — reset-password and
    # accept-invitation use min_length=6, a pre-existing inconsistency this
    # doesn't fix; using registration's actual rule here since that's the
    # primary account-creation path.
    new_password: str = Field(..., min_length=8)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

class DeleteAccountRequest(BaseModel):
    # Same proof of identity as an email change (see _reauthenticate).
    current_password: Optional[str] = Field(None, max_length=128)
    google_id_token: Optional[str] = Field(None, max_length=4096)

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

router = APIRouter()


async def _reauthenticate(
    user: User,
    current_password: Optional[str],
    google_id_token: Optional[str],
    repo: UserRepository,
    action: str,
) -> None:
    """Re-prove identity before an account-changing action, via the account's
    own sign-in method: a password for password accounts, a fresh Google
    sign-in for accounts that only ever authenticated with Google
    (password_hash is None, so there is no KHEL-O password to ask for)."""
    if user.password_hash:
        if not current_password:
            raise BadRequestException(
                message=f"Enter your current password to {action}",
                error_code="CURRENT_PASSWORD_REQUIRED",
            )
        if not verify_password(current_password, user.password_hash):
            raise BadRequestException(
                message="That password is incorrect",
                error_code="INVALID_CURRENT_PASSWORD",
            )
        return
    if not google_id_token:
        raise BadRequestException(
            message=f"Verify with Google to {action}",
            error_code="GOOGLE_REAUTH_REQUIRED",
        )
    token_info = await AuthService(repo).verify_google_id_token(google_id_token)
    if token_info.get("sub") != user.google_id:
        raise BadRequestException(
            message="Google verification failed. Please try again.",
            error_code="INVALID_GOOGLE_REAUTH",
        )

@router.get("/form-ticket", status_code=status.HTTP_200_OK)
async def form_ticket():
    """Fetched when a sign-up / login / reset form appears; see bot_guard."""
    return {"success": True, "data": {"ticket": bot_guard.issue_form_ticket()}}


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register_user(payload: UserCreateRequest, request: Request, db: AsyncSession = Depends(get_db)):
    try:
        await bot_guard.check(db, request, "register", payload.email, payload.form_ticket, payload.website)
    except bot_guard.Blocked as blocked:
        raise bot_guard.refusal(blocked.reason)
    repo = UserRepository(db)
    service = AuthService(repo)
    result = await service.register_with_email(payload)
    try:
        # A new sign-up: first name only, no email or number on a lock screen.
        from app.services.admin_alerts import alert_admins
        await alert_admins(db, "New sign-up", f"{payload.full_name.split(' ')[0]} just created an account.", "/admin/users")
    except Exception:  # noqa: BLE001 - the account already exists; an alert never blocks it
        pass
    return {
        "success": True,
        "data": result
    }

@router.post("/login", status_code=status.HTTP_200_OK)
async def login_user(payload: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)):
    try:
        await bot_guard.check(db, request, "login", payload.email, payload.form_ticket, payload.website)
    except bot_guard.Blocked as blocked:
        raise bot_guard.refusal(blocked.reason)
    repo = UserRepository(db)
    service = AuthService(repo)
    result = await service.login_with_email(payload.email, payload.password)
    return {
        "success": True,
        "data": result
    }

@router.post("/google", status_code=status.HTTP_200_OK)
async def google_auth(payload: GoogleAuthRequest, db: AsyncSession = Depends(get_db)):
    repo = UserRepository(db)
    service = AuthService(repo)
    result = await service.login_with_google(payload.id_token)
    return {
        "success": True,
        "data": result
    }

@router.post("/refresh", status_code=status.HTTP_200_OK)
async def refresh_token(payload: RefreshTokenRequest, db: AsyncSession = Depends(get_db)):
    repo = UserRepository(db)
    service = AuthService(repo)
    result = await service.refresh_access_token(payload.refresh_token)
    return {
        "success": True,
        "data": result
    }

@router.post("/forgot-password", status_code=status.HTTP_200_OK)
async def forgot_password(payload: ForgotPasswordRequest, request: Request, db: AsyncSession = Depends(get_db)):
    try:
        await bot_guard.check(db, request, "forgot", payload.email, payload.form_ticket, payload.website)
        repo = UserRepository(db)
        service = AuthService(repo)
        await service.request_password_reset(payload.email)
    except bot_guard.Blocked as blocked:
        # A filled trap never clears, so a person there must hear why. The
        # speed check stays quiet: same answer as a real request, no email.
        if blocked.reason == "trap":
            raise bot_guard.refusal(blocked.reason)
    return {
        "success": True,
        "data": {"message": "If that email is registered, a reset link has been sent."}
    }

@router.post("/reset-password", status_code=status.HTTP_200_OK)
async def reset_password(payload: ResetPasswordRequest, db: AsyncSession = Depends(get_db)):
    repo = UserRepository(db)
    service = AuthService(repo)
    await service.reset_password(payload.token, payload.new_password)
    return {
        "success": True,
        "data": {"message": "Password has been reset. You can now log in."}
    }

@router.post("/change-password", status_code=status.HTTP_200_OK)
async def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Change password for a logged-in user. Previously the only path to a new
    password was the logged-out forgot-password email flow — there was no way
    to change it from within Profile/Settings while authenticated."""
    if not current_user.password_hash:
        raise BadRequestException(
            "This account signs in with Google — there's no KHEL-O password to change."
        )

    if not verify_password(payload.current_password, current_user.password_hash):
        raise AuthException("Current password is incorrect")

    repo = UserRepository(db)
    await repo.update(current_user.id, {"password_hash": get_password_hash(payload.new_password)})

    return {
        "success": True,
        "data": {"message": "Password changed successfully."}
    }

async def _build_user_dict(current_user: User, db: AsyncSession) -> dict:
    """Shared response shape for /me endpoints. `UserResponse` itself has no
    `roles`/`pendingInvitations` fields -- both are computed here and must be
    injected by every endpoint that returns a user, or the frontend auth
    store silently loses them on the next `setUser(res.user)` (this is what
    made the owner-portal banner flip to the partner banner after any
    profile save -- update_me used to build its own response without this).
    """
    from app.api.deps import get_user_roles

    roles = await get_user_roles(current_user.id, db)

    inv_repo = StaffInvitationRepository(db)
    pending_invs = await inv_repo.get_pending_by_email(current_user.email)
    cafe_repo = CafeRepository(db)
    pending_invitations_list = []
    for inv in pending_invs:
        c = await cafe_repo.get_by_id(inv.venue_id)
        pending_invitations_list.append({
            "id": str(inv.id),
            "venueName": c.name if c else "Gaming Cafe",
            "token": inv.token,
            "role": inv.role,
            "createdAt": inv.created_at.isoformat()
        })

    user_dict = UserResponse.model_validate(current_user).model_dump(by_alias=True)
    user_dict["roles"] = roles
    user_dict["pendingInvitations"] = pending_invitations_list
    user_dict["hasPassword"] = current_user.password_hash is not None
    return user_dict

@router.get("/me", status_code=status.HTTP_200_OK)
async def get_me(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    user_dict = await _build_user_dict(current_user, db)
    return {
        "success": True,
        "data": {
            "user": user_dict
        }
    }

@router.patch("/me", status_code=status.HTTP_200_OK)
async def update_me(
    payload: UserUpdateRequest,
    # get_current_active_user, not get_current_user: this endpoint can now
    # reassign `email`, which is the login identity. Without the DB-backed
    # is_active re-check, a deactivated or revoked owner whose JWT has not yet
    # expired could move their account to an address they control and keep a
    # payout-bearing café past the revocation.
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    repo = UserRepository(db)
    update_data = payload.model_dump(exclude_unset=True, exclude_none=True)

    # current_password / google_id_token authenticate the change; neither is
    # ever a stored field. Popped before anything reaches repo.update
    # regardless of which branch runs below, so they can't leak into the
    # User model.
    current_password = update_data.pop("current_password", None)
    google_id_token = update_data.pop("google_id_token", None)

    new_email = update_data.get("email")
    if new_email is not None:
        new_email = new_email.strip().lower()
        if new_email == current_user.email:
            update_data.pop("email", None)
        else:
            # No verification mail is sent: the placeholder @khel-o.com
            # addresses these café-owner accounts ship with do not exist, so a
            # confirmation link would go nowhere. Re-proving identity via the
            # account's existing sign-in method stands in instead: a password
            # for password accounts, a fresh Google sign-in for accounts that
            # only ever authenticated with Google (password_hash is None, so
            # there is no KHEL-O password to ask for).
            await _reauthenticate(
                current_user, current_password, google_id_token, repo,
                action="change your email address",
            )
            existing = await repo.get_by_email(new_email)
            if existing and existing.id != current_user.id:
                raise BadRequestException(
                    message="That email address is already in use",
                    error_code="EMAIL_ALREADY_IN_USE",
                )
            update_data["email"] = new_email

    updated = await repo.update(current_user.id, update_data) if update_data else current_user
    user_dict = await _build_user_dict(updated, db)
    return {
        "success": True,
        "data": {
            "user": user_dict
        }
    }

@router.post("/delete-account", status_code=status.HTTP_200_OK)
async def delete_account(
    payload: DeleteAccountRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db)
):
    """Google Play requires apps with sign-up to let people delete their
    account from inside the app. Players are anonymised at once; café owners
    get a support ticket instead (see services/account_deletion_service.py)."""
    await _reauthenticate(
        current_user, payload.current_password, payload.google_id_token,
        UserRepository(db), action="delete your account",
    )
    result = await run_deletion(db, current_user)
    return {"success": True, "data": result}

@router.post("/switch-role", status_code=status.HTTP_200_OK)
async def switch_role(
    payload: SwitchRoleRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    repo = UserRepository(db)
    service = AuthService(repo)
    result = await service.switch_active_role(current_user, payload.target_role, db)
    return {
        "success": True,
        "data": result
    }

@router.get("/invitation", status_code=status.HTTP_200_OK)
async def get_invitation_details(
    token: str = Query(...),
    db: AsyncSession = Depends(get_db)
):
    inv_repo = StaffInvitationRepository(db)
    invitation = await inv_repo.get_by_token(token)
    if not invitation:
        raise NotFoundException("Invitation not found")

    if invitation.status != "pending":
        raise BadRequestException(f"Invitation has already been {invitation.status}")

    now = datetime.now(timezone.utc)
    expires_at = invitation.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if expires_at < now:
        await inv_repo.update_status(invitation.id, "expired")
        raise BadRequestException("Invitation has expired")

    cafe_repo = CafeRepository(db)
    cafe = await cafe_repo.get_by_id(invitation.venue_id)
    venue_name = cafe.name if cafe else "Gaming Cafe"

    return {
        "success": True,
        "data": {
            "invitation": {
                "id": str(invitation.id),
                "email": invitation.email,
                "fullName": invitation.full_name,
                "role": invitation.role,
                "venueId": str(invitation.venue_id),
                "venueName": venue_name,
                "expiresAt": invitation.expires_at.isoformat()
            }
        }
    }

@router.post("/accept-invitation", status_code=status.HTTP_200_OK)
async def accept_invitation(
    payload: AcceptInvitationRequest,
    db: AsyncSession = Depends(get_db)
):
    inv_repo = StaffInvitationRepository(db)
    invitation = await inv_repo.get_by_token(payload.token)
    if not invitation:
        raise NotFoundException("Invitation not found")

    if invitation.status != "pending":
        raise BadRequestException(f"Invitation has already been {invitation.status}")

    now = datetime.now(timezone.utc)
    expires_at = invitation.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if expires_at < now:
        await inv_repo.update_status(invitation.id, "expired")
        raise BadRequestException("Invitation has expired")

    user_repo = UserRepository(db)
    user = await user_repo.get_by_email(invitation.email)

    if user:
        # P0-A5: possessing the invitation token is not proof of owning this
        # account — the café owner only supplied an email address, which may
        # already belong to someone else on the platform. Require the caller
        # to prove they know the account's real password (i.e. they ARE that
        # user) before granting the staff role; never let the token holder
        # set/reset a password on an account that isn't theirs.
        if not user.password_hash or not verify_password(payload.password, user.password_hash):
            raise AuthException(
                message="An account already exists for this email. Log in with your existing password to accept this invitation.",
                error_code="EXISTING_ACCOUNT_AUTH_REQUIRED"
            )
        await user_repo.update_role(user.id, UserRole.STAFF, cafe_id=invitation.venue_id)
    else:
        new_user_dict = {
            "id": uuid4(),
            "email": invitation.email,
            "password_hash": get_password_hash(payload.password),
            "full_name": invitation.full_name,
            "phone_number": invitation.phone_number,
            "role": UserRole.STAFF,
            "is_active": True
        }
        user = await user_repo.create(new_user_dict)
        await user_repo.update_role(user.id, UserRole.STAFF, cafe_id=invitation.venue_id)

    await inv_repo.update_status(invitation.id, "accepted")
    await db.commit()

    auth_svc = AuthService(user_repo)
    access_token, refresh_token = auth_svc.create_tokens(user)

    return {
        "success": True,
        "data": {
            "accessToken": access_token,
            "refreshToken": refresh_token,
            "user": await auth_svc._user_response_with_roles(user)
        }
    }

