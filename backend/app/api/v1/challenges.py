"""Challenges: free in-person gaming challenges at partner cafés.

Public (no account): the challenge itself, with the real number of spots left.
Signed in: sign up (name + phone + consents), see your own entry, answer
"Coming on the day?", or drop out. Admin: create and edit challenges, the
entry list with phones, actions, and a CSV.

Public wording is "challenge", "free sign-up", "spots" and "waitlist". Phone
numbers only ever go to their owner and to admins.
"""
import csv
import io
import re
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_active_user, get_optional_user, get_user_roles, require_admin
from app.api.v1.owner_intros import normalise_phone
from app.config import settings
from app.core import bot_guard
from app.core.exceptions import BadRequestException, ConflictException, ForbiddenException, NotFoundException, ValidationException
from app.core.logging import logger
from app.database import get_db
from app.models.analytics_event import AnalyticsEvent
from app.models.cafe import Cafe
from app.models.challenge import Challenge, ChallengeEntry
from app.models.promotion import OfferCampaign
from app.models.user import User, UserRole
from app.repositories.user_repository import UserRepository
from app.services.auth_service import AuthService
from app.services import challenge_bracket as bracket
from app.services import challenge_day as day
from app.services import challenge_practice as practice
from app.services import challenge_rehearsal as rehearsal
from app.services import challenge_results as results
from app.services import challenge_rewards as rewards
from app.services import challenge_service as svc
from app.services import challenge_teams as teams

public_router = APIRouter(prefix="/challenges", tags=["Challenges"])
admin_router = APIRouter(prefix="/admin/challenges", tags=["Admin Challenges"])

STATUSES = ("draft", "open", "closed", "live", "finished")
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$")
# Words a payment partner (Razorpay) can read as gambling, betting or paid
# entry. Public challenge pages never use them; the admin form refuses them.
RISKY_WORDS = re.compile(
    r"\b(tournaments?|tickets?|entry[ -]fees?|registration[ -]fees?|buy|buying|prizes?|prize[ -]money|cash|"
    r"bets?|betting|wagers?|jackpots?|gambl\w*|lotter\w*|lucky[ -]draw|stakes?|win[ -]money|winnings)\b",
    re.IGNORECASE,
)


CHECKIN_EARLIEST = timedelta(hours=6)


def risky_word(text: str) -> Optional[str]:
    m = RISKY_WORDS.search(text)
    return m.group(0) if m else None


class _Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() if dt else None


def _maps_url(cafe: Cafe) -> Optional[str]:
    if cafe.google_maps_url:
        return cafe.google_maps_url
    if cafe.latitude is not None and cafe.longitude is not None:
        return f"https://www.google.com/maps/search/?api=1&query={cafe.latitude},{cafe.longitude}"
    return None


def _challenge_out(ch: Challenge, cafe: Cafe, counts: dict[str, int]) -> dict:
    return {
        "id": str(ch.id),
        "slug": ch.slug,
        "title": ch.title,
        "game": ch.game,
        "setupLine": ch.setup_line,
        "format": ch.format,
        "bestOf": ch.best_of,
        "finalBestOf": ch.final_best_of,
        "resultType": results.result_type(ch),
        "startsAt": _iso(ch.starts_at),
        "endsAt": _iso(ch.ends_at),
        "checkinOpensAt": _iso(ch.checkin_opens_at),
        "checkinClosesAt": _iso(ch.checkin_closes_at),
        "capacity": ch.capacity,
        "minAge": ch.min_age,
        "status": ch.status,
        "rulesMd": ch.rules_md,
        "prizesMd": ch.prizes_md,
        "coverImageUrl": ch.cover_image_url,
        "communityUrl": ch.community_url,
        "instagramHandle": ch.instagram_handle,
        "checkinClosedAt": _iso(ch.checkin_closed_at),
        "drawnAt": _iso(ch.drawn_at),
        "championPhotoUrl": ch.champion_photo_url,
        # The café's own offer for anyone who comes on the day (players or not).
        # Set by KHEL-O per challenge; nothing to do with checkout or rewards.
        "visitorOffer": (ch.plan_config or {}).get("visitorOffer") if isinstance(ch.plan_config, dict) else None,
        # Optional first-screen lines in the audience's own language (e.g. Tenglish
        # for a Telugu reel). Set by KHEL-O per challenge; the page has English defaults.
        "heroLine": (ch.plan_config or {}).get("heroLine") if isinstance(ch.plan_config, dict) else None,
        "heroSub": (ch.plan_config or {}).get("heroSub") if isinstance(ch.plan_config, dict) else None,
        "prizeLine": (ch.plan_config or {}).get("prizeLine") if isinstance(ch.plan_config, dict) else None,
        "prizeNote": (ch.plan_config or {}).get("prizeNote") if isinstance(ch.plan_config, dict) else None,
        "videoId": (ch.plan_config or {}).get("videoId") if isinstance(ch.plan_config, dict) else None,
        "cafe": {
            "id": str(cafe.id),
            "name": cafe.name,
            "slug": cafe.slug,
            "address": ", ".join(p for p in (cafe.address_line1, cafe.address_line2) if p),
            "city": cafe.city,
            "mapsUrl": _maps_url(cafe),
        },
        "confirmed": counts["confirmed"],
        "spotsLeft": max(ch.capacity - counts["confirmed"], 0),
        "waitlist": counts["waitlist"],
    }


def _my_entry_out(e: ChallengeEntry, all_entries: list[ChallengeEntry]) -> dict:
    return {
        "id": str(e.id),
        "status": e.status,
        "rank": svc.rank(e, all_entries),
        "name": e.name,
        "displayName": e.display_name,
        "publicName": svc.public_name(e),
        "phone": e.phone,
        "mainCharacter": e.main_character,
        "coming": e.coming,
        "promotedAt": _iso(e.promoted_at),
        "consentFilming": e.consent_filming,
        "consentUpdates": e.consent_updates,
        "joinedAt": _iso(e.created_at),
    }


async def _is_admin(db: AsyncSession, user: Optional[User]) -> bool:
    return user is not None and "admin" in await get_user_roles(user.id, db)


async def _load(db: AsyncSession, slug: str, user: Optional[User]) -> tuple[Challenge, Cafe]:
    ch = (await db.execute(select(Challenge).where(Challenge.slug == slug))).scalar_one_or_none()
    # A draft is invisible to everyone but admins (they preview it).
    if ch is None or (ch.status == "draft" and not await _is_admin(db, user)):
        raise NotFoundException(message="No challenge here", error_code="CHALLENGE_NOT_FOUND")
    cafe = await db.get(Cafe, ch.cafe_id)
    return ch, cafe


async def _me_payload(db: AsyncSession, slug: str, user_id) -> dict:
    """Read fresh after a change (a retried change can leave loaded rows stale)."""
    ch = (await db.execute(select(Challenge).where(Challenge.slug == slug))).scalar_one()
    cafe = await db.get(Cafe, ch.cafe_id)
    mine = await svc.entry_for(db, ch.id, user_id=user_id)
    all_entries = await svc.entries(db, ch.id)
    entry = _my_entry_out(mine, all_entries) if mine else None
    if mine is not None:
        entry["present"] = mine.present
        if mine.status in svc.ACTIVE and ch.status not in ("finished",):
            url = f"{settings.FRONTEND_URL.rstrip('/')}/challenge/{ch.slug}/checkin/{day.checkin_token(mine.id)}"
            entry["checkinQr"] = day.qr_data_url(url)
        ms = await day.matches(db, ch.id)
        placing = {v: k for k, v in day.standings(ms).items()}.get(mine.id)
        entry["place"] = placing
        mine_ms = [m for m in ms if mine.id in (m.entry_a_id, m.entry_b_id)]
        lost = any(m.completed_at and not m.bye and m.winner_entry_id not in (None, mine.id) for m in mine_ms)
        for_third = any(m.is_third_place and not m.completed_at for m in mine_ms)
        entry["inBracket"] = bool(mine_ms)
        # Knocked out and not on the podium: the page points them at today's reward.
        entry["out"] = bool(lost and not for_third and placing is None)
    return {
        "challenge": _challenge_out(ch, cafe, await svc.counts(db, ch.id)),
        "entry": entry,
        "rewards": await rewards.mine(db, ch, user_id),
    }


# ── Public ────────────────────────────────────────────────────────────────


async def _team_needs(db: AsyncSession, ch: Challenge, e: ChallengeEntry, user: User):
    """For a team captain whose team isn't full: how many are in, and the link to send."""
    from app.services import challenge_teams as teams
    cfg = teams.config(ch)
    if cfg is None or e.kind != "team" or e.status != "confirmed" or not e.invite_code:
        return None
    me = await teams.player_for(db, ch.id, user.id)
    if me is None or me.role != "captain" or me.entry_id != e.id:
        return None
    mates = [p for p in await teams.players(db, ch.id) if p.entry_id == e.id]
    main, _ = teams._team_counts(cfg, mates)
    if main >= cfg["size"]:
        return None
    base = settings.FRONTEND_URL.rstrip("/")
    return {"players": main, "size": cfg["size"], "inviteUrl": f"{base}/challenge/{ch.slug}/invite/{e.invite_code}"}


async def _team_player_cards(db: AsyncSession, user: User, seen: set) -> list[dict]:
    """Teammates and solo players have no entry of their own (the captain does), so the entry
    query below misses them. They still get the Home card: their team, or 'finding your team'."""
    from app.models.challenge import ChallengePlayer
    from app.services import challenge_teams as teams
    rows = (await db.execute(
        select(Challenge, Cafe, ChallengePlayer)
        .join(Cafe, Cafe.id == Challenge.cafe_id)
        .join(ChallengePlayer, ChallengePlayer.challenge_id == Challenge.id)
        .where(ChallengePlayer.user_id == user.id, ChallengePlayer.status.in_(("active", "waitlist")),
               Challenge.status.in_(("open", "closed", "live")), Challenge.ends_at > svc.now())
        .order_by(Challenge.starts_at)
    )).all()
    out = []
    for ch, cafe, pl in rows:
        if ch.id in seen or not teams.is_team(ch):
            continue
        entry = await svc.entry_for(db, ch.id, entry_id=pl.entry_id) if pl.entry_id else None
        out.append({
            "slug": ch.slug, "title": ch.title, "game": ch.game, "status": ch.status,
            "startsAt": _iso(ch.starts_at), "cafeName": cafe.name,
            "entryStatus": "waitlist" if pl.status == "waitlist" else "confirmed",
            "rank": None, "coming": "yes",  # no RSVP prompt: the check-in QR is their answer
            "teamName": entry.name if entry else None, "soloWaiting": entry is None,
        })
    return out


@public_router.get("/mine/active")
async def my_active_challenges(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    """Challenges this player is in that haven't ended: for the home screen card."""
    rows = (await db.execute(
        select(Challenge, Cafe, ChallengeEntry)
        .join(Cafe, Cafe.id == Challenge.cafe_id)
        .join(ChallengeEntry, ChallengeEntry.challenge_id == Challenge.id)
        .where(
            ChallengeEntry.user_id == user.id,
            ChallengeEntry.status.in_(("confirmed", "waitlist")),
            Challenge.status.in_(("open", "closed", "live")),
            Challenge.ends_at > svc.now(),
        )
        .order_by(Challenge.starts_at)
    )).all()
    out = []
    seen = {ch.id for ch, _, _ in rows}
    out += await _team_player_cards(db, user, seen)
    for ch, cafe, e in rows:
        everyone = await svc.entries(db, ch.id)
        item = {
            "slug": ch.slug, "title": ch.title, "game": ch.game, "status": ch.status,
            "startsAt": _iso(ch.starts_at), "cafeName": cafe.name,
            "entryStatus": e.status, "rank": svc.rank(e, everyone), "coming": e.coming,
        }
        needs = await _team_needs(db, ch, e, user)
        if needs:
            item["teamNeeds"] = needs
        out.append(item)
    return {"success": True, "data": out}


@public_router.get("/mine")
async def my_challenges(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    """Every challenge this player has signed up for, coming up and past, so
    they can always find their registration. Their own entries only; never
    drafts or practice runs; no phone numbers."""
    rows = (await db.execute(
        select(Challenge, Cafe, ChallengeEntry)
        .join(Cafe, Cafe.id == Challenge.cafe_id)
        .join(ChallengeEntry, ChallengeEntry.challenge_id == Challenge.id)
        .where(ChallengeEntry.user_id == user.id, ChallengeEntry.is_test.is_(False), Challenge.status != "draft")
        .order_by(Challenge.starts_at.desc())
    )).all()
    out = []
    for ch, cafe, e in rows:
        everyone = await svc.entries(db, ch.id)
        place = None
        if ch.status == "finished":
            place = {v: k for k, v in day.standings(await day.matches(db, ch.id)).items()}.get(e.id)
        out.append({
            "slug": ch.slug, "title": ch.title, "game": ch.game, "status": ch.status,
            "startsAt": _iso(ch.starts_at), "cafeName": cafe.name,
            "entryStatus": e.status, "rank": svc.rank(e, everyone) if e.status in svc.ACTIVE else None,
            "coming": e.coming, "place": place,
            "upcoming": ch.status in ("open", "closed", "live")
            and (ch.ends_at if ch.ends_at.tzinfo else ch.ends_at.replace(tzinfo=timezone.utc)) > svc.now(),
        })
    return {"success": True, "data": out}


@public_router.get("/hosting")
async def hosting(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    """For a café owner: the challenges at their cafés (not drafts), newest
    first, with live numbers and who's playing. Names as the public pages show
    them; never phone numbers. Read-only: KHEL-O runs results and check-in."""
    rows = (await db.execute(
        select(Challenge, Cafe)
        .join(Cafe, Cafe.id == Challenge.cafe_id)
        .where(Cafe.owner_id == user.id, Challenge.status != "draft")
        .order_by(Challenge.starts_at.desc())
    )).all()
    out = []
    for ch, cafe in rows:
        everyone = [e for e in await svc.entries(db, ch.id) if not e.is_test]
        item = _challenge_out(ch, cafe, await svc.counts(db, ch.id))
        item["players"] = [
            {"name": svc.public_name(e), "status": e.status, "rank": svc.rank(e, everyone), "present": e.present}
            for e in everyone if e.status in svc.ACTIVE
        ]
        out.append(item)
    return {"success": True, "data": out}


@public_router.get("/{slug}")
async def get_challenge(slug: str, db: AsyncSession = Depends(get_db), user: Optional[User] = Depends(get_optional_user)):
    ch, cafe = await _load(db, slug, user)
    data = _challenge_out(ch, cafe, await svc.counts(db, ch.id))
    if teams.is_team(ch):
        data["team"] = await team_public(db, ch)
    return {"success": True, "data": data}


class JoinRequest(_Camel):
    name: str = Field(..., min_length=1, max_length=80)
    display_name: Optional[str] = Field(None, max_length=40)
    phone: str = Field(..., min_length=10, max_length=20)
    main_character: Optional[str] = Field(None, max_length=60)
    consent_rules: bool
    # No longer asked on the form (ages are checked by the team). Old clients may still send it.
    consent_age: bool = False
    consent_filming: bool = False
    consent_updates: bool = False
    utm_source: Optional[str] = Field(None, max_length=80)
    utm_campaign: Optional[str] = Field(None, max_length=80)
    utm_content: Optional[str] = Field(None, max_length=80)
    form_ticket: Optional[str] = None
    website: Optional[str] = None
    # The code in the door QR (walk-ins on the day); anything else is ignored.
    door: Optional[str] = Field(None, max_length=64)

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str) -> str:
        phone = normalise_phone(v)
        if not (phone.startswith("+91") and len(phone) == 13):
            raise ValueError("Enter your 10-digit Indian mobile number")
        return phone

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("Tell us your name")
        return v

    @field_validator("display_name", "main_character", "utm_source", "utm_campaign", "utm_content")
    @classmethod
    def _strip(cls, v: Optional[str]) -> Optional[str]:
        v = " ".join((v or "").split())
        return v or None


@public_router.post("/{slug}/entries", status_code=status.HTTP_201_CREATED)
async def join_challenge(
    slug: str,
    payload: JoinRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    user_id = user.id
    ch, _ = await _load(db, slug, user)
    ch_id = ch.id
    door = day.door_valid(ch, payload.door)
    if not door and (ch.status != "open" or ch.checkin_closed_at is not None):
        raise BadRequestException(message="Sign-ups for this challenge are closed", error_code="CHALLENGE_CLOSED")
    if not payload.consent_rules:
        raise BadRequestException(message="Tick the box to agree to the rules", error_code="RULES_REQUIRED")
    try:
        await bot_guard.check(db, request, "challenge", payload.phone, payload.form_ticket, payload.website)
    except bot_guard.Blocked as blocked:
        raise bot_guard.refusal(blocked.reason)

    fields = payload.model_dump(exclude={"form_ticket", "website", "door"})
    try:
        entry, created = await svc.join(db, ch.id, user_id, fields, door=door)
    except svc.AlreadySignedUp:
        raise ConflictException(
            message="This number is already signed up for this challenge on another account",
            error_code="PHONE_ALREADY_SIGNED_UP",
        )
    except svc.SignUpsClosed:
        raise BadRequestException(message="Sign-ups for this challenge are closed", error_code="CHALLENGE_CLOSED")
    if created:
        logger.info("challenge_signup", challenge=slug, status=entry.status, door=door)
    if door:
        await day.mark_here(db, ch_id, entry.id)
    data = await _me_payload(db, slug, user_id)
    data["created"] = created
    return {"success": True, "data": data}


class QuickJoinRequest(JoinRequest):
    """Sign up without an account first: name, WhatsApp number and email. The
    account is made as part of the sign-up (no password; Google or the reset
    link can claim it later)."""
    email: str = Field(..., min_length=5, max_length=255)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        email = v.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]{2,}", email):
            raise ValueError("Enter a valid email")
        return email


@public_router.post("/{slug}/quick-join", status_code=status.HTTP_201_CREATED)
async def quick_join_challenge(
    slug: str,
    payload: QuickJoinRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """One-step sign-up for someone with no KHEL-O account yet. An email that
    already has an account is refused (never merged, so typing a stranger's
    email can't reach their account); they sign in instead."""
    ch, _ = await _load(db, slug, None)
    ch_id = ch.id
    door = day.door_valid(ch, payload.door)
    if not door and (ch.status != "open" or ch.checkin_closed_at is not None):
        raise BadRequestException(message="Sign-ups for this challenge are closed", error_code="CHALLENGE_CLOSED")
    if not payload.consent_rules:
        raise BadRequestException(message="Tick the box to agree to the rules", error_code="RULES_REQUIRED")
    try:
        await bot_guard.check(db, request, "challenge", payload.phone, payload.form_ticket, payload.website)
    except bot_guard.Blocked as blocked:
        raise bot_guard.refusal(blocked.reason)

    users = UserRepository(db)
    if door:
        # At the door, someone already on the list (or with an account) is
        # checked in on what they have. No tokens: it only marks them here.
        owner = (await db.execute(
            select(ChallengeEntry.user_id).where(ChallengeEntry.challenge_id == ch.id, ChallengeEntry.phone == payload.phone)
        )).scalars().first()
        if owner is None:
            known = await users.get_by_email(payload.email)
            owner = known.id if known else None
        if owner is not None:
            fields = payload.model_dump(exclude={"form_ticket", "website", "email", "door"})
            try:
                entry, created = await svc.join(db, ch_id, owner, fields, door=True)
            except svc.AlreadySignedUp:
                raise ConflictException(
                    message="This number is already signed up on another account. Show your name at the counter.",
                    error_code="PHONE_ALREADY_SIGNED_UP",
                )
            except svc.SignUpsClosed:
                raise BadRequestException(message="Sign-ups for this challenge are closed", error_code="CHALLENGE_CLOSED")
            entry_id, entry_name = entry.id, entry.name
            await day.mark_here(db, ch_id, entry_id)
            logger.info("challenge_door_checkin_existing", challenge=slug, created=created)
            return {"success": True, "data": {"checkedIn": True, "signInNeeded": True, "name": entry_name, "created": created}}
    if await users.get_by_email(payload.email):
        raise ConflictException(
            message="You already have a KHEL-O account with this email. Sign in to lock your spot.",
            error_code="EMAIL_ALREADY_EXISTS",
        )
    # Checked before the account exists, so a refused sign-up leaves nothing behind.
    taken = (await db.execute(
        select(ChallengeEntry.id).where(ChallengeEntry.challenge_id == ch.id, ChallengeEntry.phone == payload.phone)
    )).first()
    if taken is not None:
        raise ConflictException(
            message="This number is already signed up for this challenge on another account",
            error_code="PHONE_ALREADY_SIGNED_UP",
        )

    user = await users.create({
        "email": payload.email,
        "password_hash": None,
        "google_id": None,
        "full_name": payload.name.strip(),
        "phone_number": payload.phone,
        "role": UserRole.GAMER,
        "is_active": True,
        "acquisition_source": payload.utm_source,
        "acquisition_campaign": payload.utm_campaign,
    })
    auth = AuthService(users)
    await auth._claim_pending_staff_invitations(user)

    fields = payload.model_dump(exclude={"form_ticket", "website", "email", "door"})
    try:
        entry, created = await svc.join(db, ch.id, user.id, fields, door=door)
    except svc.AlreadySignedUp:
        raise ConflictException(
            message="This number is already signed up for this challenge on another account",
            error_code="PHONE_ALREADY_SIGNED_UP",
        )
    except svc.SignUpsClosed:
        raise BadRequestException(message="Sign-ups for this challenge are closed", error_code="CHALLENGE_CLOSED")
    if created:
        logger.info("challenge_quick_signup", challenge=slug, status=entry.status, door=door)
    if door:
        await day.mark_here(db, ch_id, entry.id)

    access_token, refresh_token = auth.create_tokens(user)
    data = await _me_payload(db, slug, user.id)
    data["created"] = created
    data["accessToken"] = access_token
    data["refreshToken"] = refresh_token
    data["user"] = await auth._user_response_with_roles(user)
    return {"success": True, "data": data}


@public_router.get("/{slug}/me")
async def my_challenge(slug: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    await _load(db, slug, user)
    return {"success": True, "data": await _me_payload(db, slug, user.id)}


class ComingRequest(_Camel):
    coming: Literal["yes", "no"]


@public_router.post("/{slug}/me/coming")
async def answer_coming(
    slug: str, payload: ComingRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user),
):
    user_id = user.id
    ch, _ = await _load(db, slug, user)
    mine = await svc.entry_for(db, ch.id, user_id=user_id)
    if mine is None or mine.status not in svc.ACTIVE:
        raise NotFoundException(message="You're not signed up for this challenge", error_code="NOT_SIGNED_UP")
    if ch.status in ("live", "finished"):
        raise BadRequestException(message="The challenge has already started", error_code="CHALLENGE_STARTED")
    await svc.answer_coming(db, ch.id, mine.id, payload.coming)
    return {"success": True, "data": await _me_payload(db, slug, user_id)}


class ComingYesRequest(_Camel):
    phone: str = Field(..., min_length=10, max_length=20)
    form_ticket: Optional[str] = None
    website: Optional[str] = None

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str) -> str:
        phone = normalise_phone(v)
        if not (phone.startswith("+91") and len(phone) == 13):
            raise ValueError("Enter your 10-digit Indian mobile number")
        return phone


@public_router.post("/{slug}/coming-yes")
async def coming_yes_by_phone(slug: str, payload: ComingYesRequest, request: Request, db: AsyncSession = Depends(get_db)):
    """One tap from a WhatsApp message, no login: "Yes, I'm coming", found by the number they signed up with.
    Only ever a "yes": a "no" changes a spot, so it needs their own signed-in page."""
    ch, _ = await _load(db, slug, None)
    ch_id = ch.id
    if ch.status not in ("open", "closed"):
        raise BadRequestException(message="This challenge has already started", error_code="CHALLENGE_STARTED")
    try:
        await bot_guard.check(db, request, "challenge", payload.phone, payload.form_ticket, payload.website)
    except bot_guard.Blocked as blocked:
        raise bot_guard.refusal(blocked.reason)
    entry = (await db.execute(
        select(ChallengeEntry).where(
            ChallengeEntry.challenge_id == ch_id, ChallengeEntry.phone == payload.phone,
            ChallengeEntry.status.in_(svc.ACTIVE),
        )
    )).scalar_one_or_none()
    if entry is None:
        raise NotFoundException(
            message="We can't find that number. Use the WhatsApp number you signed up with, or sign up first.",
            error_code="NOT_SIGNED_UP",
        )
    entry_id, name, status_, already = entry.id, entry.name, entry.status, entry.coming == "yes"
    if not already:
        await svc.answer_coming(db, ch_id, entry_id, "yes")
    logger.info("challenge_coming_yes_link", challenge=slug, already=already)
    return {"success": True, "data": {"firstName": name.split()[0], "status": status_, "alreadyYes": already}}


@public_router.post("/{slug}/me/withdraw")
async def withdraw_me(slug: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    user_id = user.id
    ch, _ = await _load(db, slug, user)
    mine = await svc.entry_for(db, ch.id, user_id=user_id)
    if mine is None or mine.status not in svc.ACTIVE:
        raise NotFoundException(message="You're not signed up for this challenge", error_code="NOT_SIGNED_UP")
    await svc.withdraw(db, ch.id, mine.id, by="player")
    return {"success": True, "data": await _me_payload(db, slug, user_id)}


# ── Admin ─────────────────────────────────────────────────────────────────


class ChallengeIn(_Camel):
    slug: str
    title: str = Field(..., min_length=3, max_length=120)
    cafe_id: UUID
    game: str = Field(..., min_length=1, max_length=80)
    setup_line: Optional[str] = Field(None, max_length=160)
    format: str = Field("Single elimination + 3rd-place match", max_length=120)
    best_of: int = Field(3, ge=1, le=9)
    final_best_of: int = Field(5, ge=1, le=9)
    starts_at: datetime
    ends_at: datetime
    checkin_opens_at: datetime
    checkin_closes_at: datetime
    capacity: int = Field(..., ge=1, le=1000)
    min_age: int = Field(18, ge=0, le=99)
    status: Literal["draft", "open", "closed", "live", "finished", "cancelled"] = "draft"
    # How results are scored: games won (Tekken) or goals with penalties (EA SPORTS FC).
    result_type: Literal["games", "goals"] = "games"
    rules_md: str = Field("", max_length=8000)
    prizes_md: str = Field("", max_length=4000)
    cover_image_url: Optional[str] = Field(None, max_length=1000)
    community_url: Optional[str] = Field(None, max_length=500)
    instagram_handle: Optional[str] = Field(None, max_length=60)

    @field_validator("slug")
    @classmethod
    def _slug(cls, v: str) -> str:
        v = v.strip().lower()
        if not SLUG_RE.match(v):
            raise ValueError("Use 3–60 lowercase letters, numbers and dashes")
        return v

    @field_validator("setup_line", "cover_image_url", "community_url", "instagram_handle")
    @classmethod
    def _blank(cls, v: Optional[str]) -> Optional[str]:
        v = (v or "").strip()
        return v or None

    @field_validator("starts_at", "ends_at", "checkin_opens_at", "checkin_closes_at")
    @classmethod
    def _aware(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            raise ValueError("Send times with their time zone")
        return v

    # Field validators (not one model validator) so each error names its own
    # box: the admin form shows the message under the field that caused it.
    # Fields validate in order, so info.data already holds the earlier times.
    @field_validator("ends_at")
    @classmethod
    def _ends_after_start(cls, v: datetime, info) -> datetime:
        start = info.data.get("starts_at")
        if start and v <= start:
            raise ValueError("The end has to be after the start")
        return v

    @field_validator("checkin_opens_at")
    @classmethod
    def _checkin_opens_on_the_day(cls, v: datetime, info) -> datetime:
        # Players only ever see check-in as a clock time ("from 14:30"), on the day.
        start = info.data.get("starts_at")
        if start and not (start - CHECKIN_EARLIEST <= v <= start):
            raise ValueError(
                "Check-in opens on the day: no earlier than 6 hours before the start, and no later than the start"
            )
        return v

    @field_validator("checkin_closes_at")
    @classmethod
    def _checkin_closes_in_time(cls, v: datetime, info) -> datetime:
        opens, ends = info.data.get("checkin_opens_at"), info.data.get("ends_at")
        if opens and v <= opens:
            raise ValueError("Check-in has to close after it opens")
        if ends and v > ends:
            raise ValueError("Check-in has to close before the challenge ends")
        return v

    @model_validator(mode="after")
    def _goals_are_one_game(self) -> "ChallengeIn":
        if self.result_type == "goals" and (self.best_of != 1 or self.final_best_of != 1):
            raise ValueError("EA SPORTS FC style (goals) is one game per match: set Best of and Final best of to 1")
        return self

    @field_validator("title", "game", "setup_line", "format", "rules_md", "prizes_md")
    @classmethod
    def _payment_safe_words(cls, v: Optional[str]) -> Optional[str]:
        word = risky_word(v or "")
        if word:
            raise ValueError(
                f"Please don't use “{word}” on a public challenge page: payment partners can read it as "
                "gambling or paid entry. Try “reward”, “free sign-up”, “spots” or “bracket”"
            )
        return v


def _admin_entry_out(e: ChallengeEntry, all_entries: list[ChallengeEntry]) -> dict:
    return {
        **_my_entry_out(e, all_entries),
        "position": e.position,
        "userId": str(e.user_id),
        "consentRules": e.consent_rules,
        "consentAge": e.consent_age,
        "toldAt": _iso(e.told_at),
        "comingAt": _iso(e.coming_at),
        "withdrawnAt": _iso(e.withdrawn_at),
        "withdrawnBy": e.withdrawn_by,
        "present": e.present,
        "checkedInAt": _iso(e.checked_in_at),
        "utmSource": e.utm_source,
        "utmCampaign": e.utm_campaign,
        "utmContent": e.utm_content,
        "isTest": e.is_test,
    }


async def _admin_get(db: AsyncSession, challenge_id: UUID) -> tuple[Challenge, Cafe]:
    ch = await db.get(Challenge, challenge_id)
    if ch is None:
        raise NotFoundException(message="No such challenge", error_code="CHALLENGE_NOT_FOUND")
    return ch, await db.get(Cafe, ch.cafe_id)


async def _check_cafe_and_slug(db: AsyncSession, payload: ChallengeIn, exclude_id: Optional[UUID] = None) -> None:
    if await db.get(Cafe, payload.cafe_id) is None:
        raise BadRequestException(message="Café not found", error_code="CAFE_NOT_FOUND")
    clash = (await db.execute(select(Challenge.id).where(Challenge.slug == payload.slug))).scalar_one_or_none()
    if clash is not None and clash != exclude_id:
        raise ConflictException(message="Another challenge already uses that link name", error_code="SLUG_TAKEN")


async def _stats(db: AsyncSession, ch: Challenge, rows: list[ChallengeEntry]) -> dict:
    real = [e for e in rows if not e.is_test]
    confirmed = [e for e in real if e.status == "confirmed"]
    sources: dict[str, int] = {}
    for e in real:
        key = e.utm_source or "direct"
        sources[key] = sources.get(key, 0) + 1

    # Page views and taps, counted from the site's own event log (our own test
    # devices and staff accounts are marked internal and left out).
    # Counted here, not in SQL: one challenge has a few thousand rows at most.
    events = (await db.execute(
        select(AnalyticsEvent.event_metadata, AnalyticsEvent.session_id)
        .where(
            AnalyticsEvent.event_type == "ui_action",
            AnalyticsEvent.event_metadata["challenge"].as_string() == ch.slug,
            AnalyticsEvent.created_at >= ch.created_at,
        )
    )).all()
    counted: dict[str, tuple[int, set]] = {}
    for meta, session_id in events:
        action = (meta or {}).get("action")
        if not action or (meta or {}).get("internal"):
            continue
        n, people = counted.get(action, (0, set()))
        people.add(session_id)
        counted[action] = (n + 1, people)
    taps = {action: {"count": n, "people": len(people)} for action, (n, people) in counted.items()}
    return {
        "signedUp": len(real),
        "confirmed": len(confirmed),
        "waitlist": sum(1 for e in real if e.status == "waitlist"),
        "withdrawn": sum(1 for e in real if e.status == "withdrawn"),
        "noShow": sum(1 for e in real if e.status == "no_show"),
        "comingYes": sum(1 for e in confirmed if e.coming == "yes"),
        "comingNoAnswer": sum(1 for e in confirmed if e.coming is None),
        "movedUpNotTold": sum(1 for e in confirmed if e.promoted_at and not e.told_at),
        "checkedIn": sum(1 for e in real if e.present),
        "filmingOk": sum(1 for e in real if e.consent_filming and e.status == "confirmed"),
        "updatesOk": sum(1 for e in real if e.consent_updates),
        "tests": len(rows) - len(real),
        "sources": sources,
        "events": taps,
    }


@admin_router.get("")
async def admin_list(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    rows = (await db.execute(select(Challenge).order_by(Challenge.starts_at.desc()))).scalars().all()
    out = []
    for ch in rows:
        cafe = await db.get(Cafe, ch.cafe_id)
        out.append(_challenge_out(ch, cafe, await svc.counts(db, ch.id)))
    return {"success": True, "data": out}


@admin_router.get("/cafe-options")
async def admin_cafe_options(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    cafes = (await db.execute(
        select(Cafe).where(Cafe.is_active.is_(True), Cafe.is_lead_listing.is_(False)).order_by(Cafe.name)
    )).scalars().all()
    return {"success": True, "data": [{"id": str(c.id), "name": c.name, "city": c.city} for c in cafes]}


@admin_router.post("", status_code=status.HTTP_201_CREATED)
async def admin_create(payload: ChallengeIn, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    await _check_cafe_and_slug(db, payload)
    if payload.status not in svc.CREATE_STATUSES:
        raise ConflictException(message="A new challenge starts as draft, open or closed.", error_code="USE_ACTION")
    ch = Challenge(**payload.model_dump())
    db.add(ch)
    await db.commit()
    cafe = await db.get(Cafe, ch.cafe_id)
    return {"success": True, "data": _challenge_out(ch, cafe, await svc.counts(db, ch.id))}


def _door_out_admin(ch: Challenge) -> dict:
    """The walk-in link and its QR, for the counter poster."""
    url = f"{settings.FRONTEND_URL.rstrip('/')}/challenge/{ch.slug}?join=1&door={day.door_token(ch.slug)}"
    return {"url": url, "qr": day.qr_data_url(url)}


@admin_router.get("/{challenge_id}")
async def admin_detail(challenge_id: UUID, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    ch, cafe = await _admin_get(db, challenge_id)
    rows = await svc.entries(db, ch.id)
    ms = await day.matches(db, ch.id)
    inside = day.in_bracket(ms)
    return {"success": True, "data": {
        "challenge": _challenge_out(ch, cafe, await svc.counts(db, ch.id)),
        "entries": [{**_admin_entry_out(e, rows), "inBracket": e.id in inside} for e in rows],
        "stats": await _stats(db, ch, rows),
        "practiceAllowed": _practice_allowed(),
        "practicePlayers": await practice.count(db, ch.id) if _practice_allowed() else 0,
        "door": _door_out_admin(ch),
        # A late arrival can still be added (into a bye) only while this is true.
        "bracketHasRoom": bool(ms) and day._free_bye(ms) is not None,
        "rehearsal": await rehearsal.state(db, ch) if _practice_allowed() else None,
    }}


# Practice players only where the server says, explicitly, that it's a dev box.
# Anything else is refused: production, an unknown name, or no ENVIRONMENT set
# at all (the settings default is "development", so a missing variable must not
# count as dev).
PRACTICE_ENVIRONMENTS = {"development", "dev", "staging", "test", "local"}


def _practice_allowed() -> bool:
    explicitly_set = "ENVIRONMENT" in settings.model_fields_set
    return explicitly_set and (settings.ENVIRONMENT or "").strip().lower() in PRACTICE_ENVIRONMENTS


def _refuse_practice_on_prod() -> None:
    if not _practice_allowed():
        raise ForbiddenException(message="Practice players are only for rehearsals on dev", error_code="PRACTICE_DEV_ONLY")


@admin_router.post("/{challenge_id}/practice-players")
async def admin_fill_practice(challenge_id: UUID, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)):
    _refuse_practice_on_prod()
    ch, _ = await _admin_get(db, challenge_id)
    if ch.drawn_at is not None:
        raise BadRequestException(message="The draw is done. Clear the practice players first to start again.", error_code="ALREADY_DRAWN")
    if ch.status != "open" or ch.checkin_closed_at is not None:
        raise BadRequestException(message="Practice players sign up like anyone: open sign-ups first.", error_code="CHALLENGE_CLOSED")
    added = await practice.fill(db, ch)
    logger.info("challenge_practice_fill", challenge=str(challenge_id), added=added)
    data = (await admin_detail(challenge_id, db, admin))["data"]
    data["added"] = added
    return {"success": True, "data": data}


@admin_router.delete("/{challenge_id}/practice-players")
async def admin_clear_practice(challenge_id: UUID, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)):
    _refuse_practice_on_prod()
    ch, _ = await _admin_get(db, challenge_id)
    removed = await practice.clear(db, ch)
    logger.info("challenge_practice_clear", challenge=str(challenge_id), removed=removed)
    data = (await admin_detail(challenge_id, db, admin))["data"]
    data["removed"] = removed
    return {"success": True, "data": data}


class RehearsalIn(_Camel):
    action: Literal["start", "arrive", "walk_in", "play", "play_to_final"]
    n: int = Field(1, ge=0, le=40)
    leave: int = Field(0, ge=0, le=8)


@admin_router.post("/{challenge_id}/rehearsal")
async def admin_rehearsal(
    challenge_id: UUID, payload: RehearsalIn, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin),
):
    """Dev only: make the next thing of the worst-case day happen."""
    _refuse_practice_on_prod()
    ch, _ = await _admin_get(db, challenge_id)
    try:
        if payload.action == "start":
            out = await rehearsal.start(db, ch, payload.n)
        elif payload.action == "arrive":
            out = await rehearsal.arrive(db, ch, payload.n)
        elif payload.action == "walk_in":
            out = await rehearsal.walk_in(db, ch, payload.n)
        elif payload.action == "play":
            out = await rehearsal.play(db, ch, leave=payload.leave)
        else:
            out = await rehearsal.play(db, ch, until_final=True)
    except day.DayError as e:
        raise _day_error(e)
    except svc.SignUpsClosed:
        raise BadRequestException(message="Sign-ups are closed for this challenge.", error_code="SIGNUPS_CLOSED")
    logger.info("challenge_rehearsal", challenge=str(challenge_id), action=payload.action, n=payload.n)
    data = (await admin_detail(challenge_id, db, admin))["data"]
    data["did"] = out
    return {"success": True, "data": data}


@admin_router.post("/{challenge_id}/entries/{entry_id}/add-to-bracket")
async def admin_add_to_bracket(
    challenge_id: UUID, entry_id: UUID, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin),
):
    """A late arrival after the draw: into a round-1 bye, no reshuffle."""
    await _admin_get(db, challenge_id)
    try:
        await day.add_late(db, challenge_id, entry_id)
    except day.DayError as e:
        raise _day_error(e)
    logger.info("challenge_add_late", challenge=str(challenge_id), entry=str(entry_id))
    ch, cafe = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _bracket_payload(db, ch, cafe)}


@admin_router.patch("/{challenge_id}")
async def admin_update(challenge_id: UUID, payload: ChallengeIn, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    ch, _ = await _admin_get(db, challenge_id)
    await _check_cafe_and_slug(db, payload, exclude_id=ch.id)
    fields = payload.model_dump()
    real_players = await svc.has_real_players(db, challenge_id)

    def apply(locked: Challenge) -> None:
        # Checked against the locked row, so two admins can't race past it.
        svc.check_status_change(locked.status, fields["status"], real_players)
        if locked.drawn_at is not None and results.result_type(locked) != fields["result_type"]:
            raise svc.StatusChangeError("The draw is made, so how results are scored can't change now.", "RESULT_TYPE_LOCKED")
        for key, value in fields.items():
            setattr(locked, key, value)

    # More spots: the waitlist moves up into them.
    try:
        await svc.set_capacity(db, challenge_id, apply)
    except svc.StatusChangeError as e:
        await db.rollback()
        raise ConflictException(message=e.message, error_code=e.code)
    ch, cafe = await _admin_get(db, challenge_id)
    return {"success": True, "data": _challenge_out(ch, cafe, await svc.counts(db, ch.id))}


@admin_router.get("/{challenge_id}/entries.csv")
async def admin_csv(challenge_id: UUID, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    ch, _ = await _admin_get(db, challenge_id)
    rows = await svc.entries(db, ch.id)
    buf = io.StringIO()
    out = csv.writer(buf)
    out.writerow(["Place in line", "Status", "Rank", "Name", "Gamer tag", "Phone", "Main", "Coming", "Moved up",
                  "Filming OK", "Updates OK", "Present", "Source", "Campaign", "Content", "Test", "Joined (UTC)"])
    for e in rows:
        out.writerow([
            e.position, e.status, svc.rank(e, rows) or "", e.name, e.display_name or "", e.phone,
            e.main_character or "", e.coming or "", "yes" if e.promoted_at else "",
            "yes" if e.consent_filming else "no", "yes" if e.consent_updates else "no",
            "yes" if e.present else "", e.utm_source or "", e.utm_campaign or "", e.utm_content or "",
            "yes" if e.is_test else "", e.created_at.strftime("%Y-%m-%d %H:%M"),
        ])
    return StreamingResponse(
        iter([buf.getvalue()]), media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="khelo-{ch.slug}-players.csv"'},
    )


EntryAction = Literal["withdraw", "no_show", "restore", "promote", "told", "test", "untest", "checkin", "uncheckin"]


@admin_router.post("/{challenge_id}/entries/{entry_id}/{action}")
async def admin_entry_action(
    challenge_id: UUID, entry_id: UUID, action: EntryAction,
    db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin),
):
    admin_id = admin.id
    ch, _ = await _admin_get(db, challenge_id)
    slug = ch.slug
    entry = await svc.entry_for(db, ch.id, entry_id=entry_id)
    if entry is None:
        raise NotFoundException(message="No such entry", error_code="ENTRY_NOT_FOUND")

    if action in ("withdraw", "no_show"):
        if entry.status not in svc.ACTIVE:
            raise BadRequestException(message="They're already out", error_code="ENTRY_NOT_ACTIVE")
        await svc.withdraw(db, challenge_id, entry_id, by="admin", status="withdrawn" if action == "withdraw" else "no_show")
    elif action == "restore":
        if entry.status in svc.ACTIVE:
            raise BadRequestException(message="They're already in", error_code="ENTRY_ACTIVE")
        await svc.restore(db, challenge_id, entry_id)
    elif action == "promote":
        if entry.status != "waitlist":
            raise BadRequestException(message="Only someone on the waitlist can be moved up", error_code="NOT_WAITLIST")
        try:
            await svc.promote(db, challenge_id, entry_id)
        except svc.NoFreeSpot:
            raise BadRequestException(message="Every spot is taken. Take someone out first.", error_code="NO_FREE_SPOT")
    elif action in ("checkin", "uncheckin"):
        try:
            await day.set_present(db, entry, action == "checkin")
        except day.DayError as e:
            raise _day_error(e)
    elif action == "told":
        entry.told_at = svc.now()
        await db.commit()
    else:
        entry.is_test = action == "test"
        await db.commit()
    logger.info("challenge_entry_action", challenge=slug, action=action, admin=str(admin_id))
    return await admin_detail(challenge_id, db, admin)


@admin_router.post("/{challenge_id}/release-silent")
async def admin_release_silent(challenge_id: UUID, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)):
    await _admin_get(db, challenge_id)
    released, moved = await svc.release_silent(db, challenge_id)
    logger.info("challenge_release_silent", challenge=str(challenge_id), released=released, moved=moved)
    data = (await admin_detail(challenge_id, db, admin))["data"]
    data["released"] = released
    data["movedUp"] = moved
    return {"success": True, "data": data}


# ── The day: check-in, draw, bracket, results (wave 2) ────────────────────


def _day_error(e: day.DayError):
    # The challenge is in the wrong state for this: a conflict, not a bad request.
    if e.code in day.STATE_CODES:
        return ConflictException(message=e.message, error_code=e.code)
    if e.code in day.RESULT_CODES:
        return ValidationException(message=e.message, error_code=e.code)
    return BadRequestException(message=e.message, error_code=e.code)


async def _can_run_door(db: AsyncSession, user: User, ch: Challenge) -> bool:
    """Admins, and the owner of the challenge's café, can check people in."""
    if await _is_admin(db, user):
        return True
    cafe = await db.get(Cafe, ch.cafe_id)
    return cafe is not None and str(cafe.owner_id) == str(user.id)


def _bracket_out(ch: Challenge, rows, by_id: dict) -> dict:
    """The bracket as public pages show it: display names only."""
    rounds = day.rounds_of(rows)

    numbers = teams.team_numbers(ch, list(by_id.values())) if teams.is_team(ch) else {}

    def side(entry_id):
        e = by_id.get(entry_id)
        if not e:
            return None
        out = {"entryId": str(e.id), "name": svc.public_name(e), "mainCharacter": e.main_character}
        if numbers:
            out["number"] = numbers.get(str(e.id))
            out["withdrawn"] = e.status not in ("confirmed",)
        return out

    def match(m):
        return {
            "id": str(m.id),
            "round": m.round,
            "position": m.position,
            "isThirdPlace": m.is_third_place,
            "name": bracket.round_name(m.round, rounds, m.is_third_place),
            "bestOf": teams.best_of(ch, rounds, m) if teams.is_team(ch) else (ch.final_best_of if (m.round == rounds - 1 and not m.is_third_place) else ch.best_of),
            "gameTo": teams.game_to(ch, rounds, m) if teams.is_team(ch) else None,
            "startsAt": _iso(m.starts_at),
            "lobby": m.lobby,
            "games": m.games,
            "a": side(m.entry_a_id),
            "b": side(m.entry_b_id),
            "winner": None if m.winner_entry_id is None else ("a" if m.winner_entry_id == m.entry_a_id else "b"),
            "scoreA": m.score_a,
            "scoreB": m.score_b,
            "tiebreak": m.tiebreak,
            "tiebreakA": m.tiebreak_a,
            "tiebreakB": m.tiebreak_b,
            "bye": m.bye,
            "postponed": m.postponed_at is not None and m.winner_entry_id is None,
        }

    main = [m for m in rows if not m.is_third_place]
    third = next((m for m in rows if m.is_third_place), None)
    ready = day.ready_matches(rows)
    nxt = ready[0] if ready else None
    places = day.standings(rows)
    return {
        "drawn": bool(rows),
        "rounds": [
            {"round": r, "name": bracket.round_name(r, rounds), "matches": [match(m) for m in main if m.round == r]}
            for r in range(rounds)
        ],
        "thirdPlace": match(third) if third else None,
        "upNext": match(nxt) if nxt else None,
        "ready": [match(m) for m in ready],
        "standings": [{"place": p, **side(eid)} for p, eid in sorted(places.items()) if by_id.get(eid)],
    }


async def _bracket_payload(db: AsyncSession, ch: Challenge, cafe: Cafe) -> dict:
    rows = await day.matches(db, ch.id)
    by_id = {e.id: e for e in await svc.entries(db, ch.id)}
    return {"challenge": _challenge_out(ch, cafe, await svc.counts(db, ch.id)), **_bracket_out(ch, rows, by_id)}


@public_router.get("/{slug}/bracket")
async def public_bracket(slug: str, db: AsyncSession = Depends(get_db), user: Optional[User] = Depends(get_optional_user)):
    ch, cafe = await _load(db, slug, user)
    return {"success": True, "data": await _bracket_payload(db, ch, cafe)}


@public_router.get("/{slug}/players/{entry_id}")
async def public_player(slug: str, entry_id: UUID, db: AsyncSession = Depends(get_db), user: Optional[User] = Depends(get_optional_user)):
    """For a player's share card: their display name and spot, nothing else."""
    ch, _ = await _load(db, slug, user)
    e = await svc.entry_for(db, ch.id, entry_id=entry_id)
    if e is None or e.status not in svc.ACTIVE:
        raise NotFoundException(message="No such player", error_code="ENTRY_NOT_FOUND")
    return {"success": True, "data": {
        "name": svc.public_name(e), "status": e.status, "rank": svc.rank(e, await svc.entries(db, ch.id)),
        "mainCharacter": e.main_character,
    }}


def _door_out(e: ChallengeEntry, rows: list[ChallengeEntry], already: bool) -> dict:
    return {
        "entryId": str(e.id),
        "name": e.name,
        "publicName": svc.public_name(e),
        "status": e.status,
        "rank": svc.rank(e, rows),
        "present": e.present,
        "alreadyIn": already,
    }


class DoorRequest(_Camel):
    present: bool = True


@public_router.post("/{slug}/checkin/{token}")
async def door_checkin(
    slug: str, token: str, payload: DoorRequest,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user),
):
    """The scan at the door. Signed in as an admin or the café's owner."""
    ch, _ = await _load(db, slug, user)
    if not await _can_run_door(db, user, ch):
        raise ForbiddenException(message="Only KHEL-O staff or the café can check players in", error_code="NOT_DOOR_STAFF")
    entry_id = day.entry_id_from_token(token)
    e = await svc.entry_for(db, ch.id, entry_id=entry_id) if entry_id else None
    if e is None:
        raise NotFoundException(message="This QR isn't for this challenge", error_code="BAD_CHECKIN_CODE")
    already = e.present
    if e.present != payload.present:
        try:
            await day.set_present(db, e, payload.present)
        except day.DayError as err:
            raise _day_error(err)
    logger.info("challenge_checkin", challenge=slug, present=payload.present)
    e = await svc.entry_for(db, ch.id, entry_id=entry_id)
    return {"success": True, "data": _door_out(e, await svc.entries(db, ch.id), already)}


class PostponeRequest(_Camel):
    postponed: bool = True


@admin_router.post("/{challenge_id}/matches/{match_id}/postpone")
async def admin_postpone_match(
    challenge_id: UUID, match_id: UUID, payload: PostponeRequest,
    db: AsyncSession = Depends(get_db), _admin=Depends(require_admin),
):
    """A player is late: put the match off so the next one can start (or bring it back)."""
    await _admin_get(db, challenge_id)
    try:
        await day.postpone(db, challenge_id, match_id, payload.postponed)
    except day.DayError as e:
        raise _day_error(e)
    logger.info("challenge_postpone", challenge=str(challenge_id), postponed=payload.postponed)
    ch, cafe = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _bracket_payload(db, ch, cafe)}


@admin_router.post("/{challenge_id}/close-checkin")
async def admin_close_checkin(challenge_id: UUID, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)):
    await _admin_get(db, challenge_id)
    no_shows, moved = await day.close_checkin(db, challenge_id)
    logger.info("challenge_close_checkin", challenge=str(challenge_id), no_shows=no_shows, moved=moved)
    data = (await admin_detail(challenge_id, db, admin))["data"]
    data["noShows"] = no_shows
    data["movedUp"] = moved
    return {"success": True, "data": data}


class DrawIn(BaseModel):
    redo: bool = False


@admin_router.post("/{challenge_id}/draw")
async def admin_draw(
    challenge_id: UUID,
    payload: Optional[DrawIn] = None,
    db: AsyncSession = Depends(get_db),
    _admin=Depends(require_admin),
):
    await _admin_get(db, challenge_id)
    try:
        n = await day.draw(db, challenge_id, redo=bool(payload and payload.redo))
    except day.DayError as e:
        raise _day_error(e)
    logger.info("challenge_draw", challenge=str(challenge_id), players=n)
    ch, cafe = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _bracket_payload(db, ch, cafe)}


@admin_router.get("/{challenge_id}/bracket")
async def admin_bracket(challenge_id: UUID, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    ch, cafe = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _bracket_payload(db, ch, cafe)}


class ResultIn(_Camel):
    winner: Literal["a", "b"]
    # Whether a score fits is checked against the challenge's result type
    # (challenge_results.check_result); these are only the outer limits.
    score_a: Optional[int] = Field(None, ge=0, le=30)
    score_b: Optional[int] = Field(None, ge=0, le=30)
    tiebreak: Optional[Literal["penalties"]] = None
    tiebreak_a: Optional[int] = Field(None, ge=0, le=30)
    tiebreak_b: Optional[int] = Field(None, ge=0, le=30)


@admin_router.post("/{challenge_id}/matches/{match_id}/result")
async def admin_result(
    challenge_id: UUID, match_id: UUID, payload: ResultIn,
    db: AsyncSession = Depends(get_db), _admin=Depends(require_admin),
):
    await _admin_get(db, challenge_id)
    try:
        await day.record_result(
            db, challenge_id, match_id, payload.winner, payload.score_a, payload.score_b,
            payload.tiebreak, payload.tiebreak_a, payload.tiebreak_b,
        )
    except day.DayError as e:
        raise _day_error(e)
    except results.ResultError as e:
        raise ValidationException(message=e.message, error_code=e.code)
    ch, cafe = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _bracket_payload(db, ch, cafe)}


@admin_router.post("/{challenge_id}/matches/{match_id}/clear")
async def admin_clear_result(challenge_id: UUID, match_id: UUID, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    await _admin_get(db, challenge_id)
    try:
        await day.clear_result(db, challenge_id, match_id)
    except day.DayError as e:
        raise _day_error(e)
    ch, cafe = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _bracket_payload(db, ch, cafe)}


@admin_router.post("/{challenge_id}/finish")
async def admin_finish(challenge_id: UUID, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)):
    await _admin_get(db, challenge_id)
    try:
        # All or nothing: rewards, badges, audit rows and the status change in one
        # transaction. Pressing Finish again changes nothing.
        done = await day.finish(db, challenge_id, admin)
    except day.DayError as e:
        raise _day_error(e)
    ch, cafe = await _admin_get(db, challenge_id)
    data = await _bracket_payload(db, ch, cafe)
    data["settlement"] = done.as_dict() if done is not None else None
    return {"success": True, "data": data}


class ReopenIn(_Camel):
    reason: str = Field(..., min_length=1, max_length=500)


@admin_router.post("/{challenge_id}/reopen")
async def admin_reopen(
    challenge_id: UUID, payload: ReopenIn, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin),
):
    """Back to live to correct a result. Rewards, bookings and badges are untouched until the next Finish."""
    await _admin_get(db, challenge_id)
    try:
        await day.reopen(db, challenge_id, admin, payload.reason)
    except day.DayError as e:
        raise _day_error(e)
    ch, cafe = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _bracket_payload(db, ch, cafe)}


# ── Rewards (wave 2) ──────────────────────────────────────────────────────


class RewardsConfigIn(_Camel):
    prize_hours: list[float] = Field(..., min_length=1, max_length=3)
    prize_price: int = Field(1, ge=1, le=500)
    prize_days: int = Field(30, ge=1, le=120)
    prize_khelo_funded: bool = False
    winner_percent: int = Field(10, ge=1, le=50)
    winner_days: int = Field(30, ge=1, le=120)
    winner_khelo_funded: bool = True
    winner_partners_on: bool = True
    waitlist_percent: int = Field(10, ge=1, le=50)
    waitlist_days: int = Field(7, ge=0, le=60)
    waitlist_khelo_funded: bool = True
    attended_on: bool = False
    attended_percent: int = Field(20, ge=1, le=50)
    attended_days: int = Field(7, ge=0, le=60)
    attended_khelo_funded: bool = False

    @field_validator("prize_hours")
    @classmethod
    def _hours(cls, v: list[float]) -> list[float]:
        for h in v:
            if h <= 0 or h > 12 or (h * 2) != int(h * 2):
                raise ValueError("Reward hours go in half hours, up to 12")
        return v


async def _rewards_payload(db: AsyncSession, ch: Challenge) -> dict:
    rows = await svc.entries(db, ch.id)
    poster = f"{settings.FRONTEND_URL.rstrip('/')}/challenge/{ch.slug}/me"
    by_user = {str(e.user_id): e for e in rows}
    return {
        "config": rewards.config(ch),
        "standingsReady": 1 in day.standings(await day.matches(db, ch.id)),
        "waitlistPeople": len(rewards.waitlist_user_ids(rows)),
        "checkedInPeople": len(await rewards.attended_user_ids(db, ch.id)),
        "partnerCafes": [c.name for c in await rewards.partner_cafes(db, ch.cafe_id)],
        "rewards": await rewards.tracker(db, ch, by_user),
        # Podium places held by our own test or practice entries: no reward for them.
        "testPlaces": await rewards.test_places(db, day.standings(await day.matches(db, ch.id))),
        # One printed QR for the winners: it opens their own challenge page,
        # where their rewards wait behind their sign-in. No code in it.
        "posterUrl": poster,
        "posterQr": day.qr_data_url(poster),
    }


@admin_router.get("/{challenge_id}/rewards")
async def admin_rewards(challenge_id: UUID, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    ch, _ = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _rewards_payload(db, ch)}


@admin_router.patch("/{challenge_id}/rewards-config")
async def admin_rewards_config(
    challenge_id: UUID, payload: RewardsConfigIn, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin),
):
    ch, _ = await _admin_get(db, challenge_id)
    ch.rewards_config = payload.model_dump(by_alias=True)
    await db.commit()
    await rewards.ensure_attended(db, ch)
    ch, _ = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _rewards_payload(db, ch)}


@admin_router.post("/{challenge_id}/rewards/make/{kind}")
async def admin_make_rewards(
    challenge_id: UUID, kind: Literal["prizes", "waitlist"],
    db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin),
):
    admin_id = admin.id
    ch, _ = await _admin_get(db, challenge_id)
    try:
        if kind == "prizes":
            made = await rewards.create_prizes(db, ch, day.standings(await day.matches(db, ch.id)))
        else:
            made = await rewards.create_or_refresh_waitlist(db, ch)
    except rewards.RewardError as e:
        raise BadRequestException(message=e.message, error_code=e.code)
    logger.info("challenge_rewards", challenge=str(challenge_id), kind=kind, made=str(made), admin=str(admin_id))
    ch, _ = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _rewards_payload(db, ch)}


@admin_router.post("/{challenge_id}/rewards/{campaign_id}/active/{on}")
async def admin_reward_active(
    challenge_id: UUID, campaign_id: UUID, on: Literal["on", "off"],
    db: AsyncSession = Depends(get_db), _admin=Depends(require_admin),
):
    ch, _ = await _admin_get(db, challenge_id)
    camp = await db.get(OfferCampaign, campaign_id)
    if camp is None or camp.challenge_id != ch.id:
        raise NotFoundException(message="No such reward", error_code="REWARD_NOT_FOUND")
    if camp.superseded_at is not None and on == "on":
        # A replaced reward stays off: its replacement is the one in force.
        raise ConflictException(message="This reward was replaced after a correction and stays off.", error_code="REWARD_SUPERSEDED")
    camp.is_active = on == "on"
    await db.commit()
    ch, _ = await _admin_get(db, challenge_id)
    return {"success": True, "data": await _rewards_payload(db, ch)}


# ── Champion photo (wave 3) ───────────────────────────────────────────────


class PhotoPresignIn(_Camel):
    content_type: str = Field(..., min_length=1)


class PhotoIn(_Camel):
    url: Optional[str] = Field(None, max_length=1000)


@admin_router.post("/{challenge_id}/champion-photo/presign")
async def admin_champion_presign(
    challenge_id: UUID, payload: PhotoPresignIn, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin),
):
    from app.services.storage_service import create_presigned_upload

    ch, _ = await _admin_get(db, challenge_id)
    return {"success": True, "data": create_presigned_upload(ch.cafe_id, payload.content_type)}


@admin_router.put("/{challenge_id}/champion-photo")
async def admin_champion_photo(
    challenge_id: UUID, payload: PhotoIn, db: AsyncSession = Depends(get_db), _admin=Depends(require_admin),
):
    ch, _ = await _admin_get(db, challenge_id)
    url = (payload.url or "").strip() or None
    if url is not None and not url.startswith("https://"):
        raise BadRequestException(message="Use an https:// image link", error_code="BAD_PHOTO_URL")
    ch.champion_photo_url = url
    await db.commit()
    ch, cafe = await _admin_get(db, challenge_id)
    return {"success": True, "data": _challenge_out(ch, cafe, await svc.counts(db, ch.id))}


async def team_public(db: AsyncSession, ch: Challenge) -> dict:
    """What anyone may see about a team challenge: prices, sizes, spots left."""
    cfg = teams.config(ch)
    st = await teams.stats(db, ch)
    return {
        "size": cfg["size"],
        "maxSubs": cfg["maxSubs"],
        "priceTeam": cfg["priceTeam"],
        "priceSolo": cfg["priceSolo"],
        "platformFeePercent": float(await teams.fee_percent(db)),
        "maxTeams": cfg["maxTeams"],
        "minTeams": cfg["minTeams"],
        "holdMinutes": cfg["holdMinutes"],
        "registrationClosesAt": _iso(teams.closes_at(ch)),
        "signupsOpen": teams.signups_open(ch),
        "registrationOpensAt": _iso(teams.opens_at(ch)),
        "notOpenYet": teams.not_open_yet(ch),
        "teams": st["teams"],
        "spotsLeft": st["spotsLeft"],
        "holding": st["holding"],
        "waitlistTeams": st["waitlistTeams"],
        "solosWaiting": st["solosWaiting"],
        "players": st["playersPublic"],
    }
