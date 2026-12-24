"""Shapes for the intern acquisition workspace (camelCase on the wire, like the lead desk)."""
import re
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

GAMING_KINDS = ("pc", "ps5", "ps5_slim", "ps5_pro", "ps4", "ps4_pro", "xbox_series_x", "xbox_series_s", "xbox_one", "nintendo", "other_console")
PRICE_UNITS = ("per_setup_hour", "per_person_hour", "per_hour", "per_session", "per_game", "per_person_session")
PHOTO_SOURCES = ("owner_provided", "owner_approved_public", "other_authorised", "permission_pending")
PHOTO_CATEGORIES_WS = ("exterior", "interior", "pc", "playstation", "xbox", "vr", "racing", "other_activity", "food", "price_menu", "other")
FIELD_STATUS = ("owner_confirmed", "unverified", "unknown")

CONTACT_KINDS = ("call_connected", "no_answer", "busy", "call_back", "wrong_number", "spoke_staff", "spoke_owner",
                 "interested", "not_interested", "info_collected", "wa_requested", "whatsapp_sent", "ig_dm_sent", "slot_checked")
CONNECTED_KINDS = ("call_connected", "spoke_staff", "spoke_owner", "interested", "info_collected", "not_interested", "call_back")
SPOKE_KINDS = ("call_connected", "spoke_staff", "spoke_owner", "interested", "info_collected")
ALL_LOG_KINDS = CONTACT_KINDS + ("note", "stage_change", "submitted", "review")

_MAPS_HOSTS = ("google.com/maps", "maps.app.goo.gl", "goo.gl/maps", "maps.google.com", "google.co.in/maps", "g.co/kgs", "share.google")
_IG_RE = re.compile(r"^[A-Za-z0-9._]{1,30}$")


class Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


PHONE_HELP = "Type the full number, like 98765 43210 or 040 2345 6789."


def india_phone(raw: Optional[str]) -> Optional[str]:
    """Any way an Indian number gets written -> +91XXXXXXXXXX. Mobiles and landlines (with STD code) both work."""
    if raw is None or not str(raw).strip():
        return None
    v = str(raw).strip()
    if re.search(r"[A-Za-z]", v):
        raise ValueError(PHONE_HELP)
    d = re.sub(r"\D", "", v)
    if not d.strip("0"):
        return None             # the "0000000000" placeholder means "no number yet"
    if d.startswith("00"):
        d = d[2:]
    if len(d) == 13 and d.startswith("091"):
        d = d[1:]
    if len(d) == 12 and d.startswith("91") and d[2] != "0":
        return "+" + d
    if len(d) == 11 and d.startswith("0") and d[1] != "0":
        return "+91" + d[1:]
    if len(d) == 10 and d[0] != "0":
        return "+91" + d
    if v.startswith("+") and 10 <= len(d) <= 15 and not d.startswith("91"):
        return "+" + d          # a foreign number, kept as typed
    raise ValueError(PHONE_HELP)


def ig_handle(v: Optional[str]) -> Optional[str]:
    """'@Abc.Gaming', 'instagram.com/abc.gaming/?igsh=..' or a full link -> 'abc.gaming'."""
    if v is None:
        return None
    v = v.strip()
    m = re.search(r"instagram\.com/([A-Za-z0-9._]+)", v, re.I)
    if m:
        v = m.group(1)
    v = v.lstrip("@").strip().rstrip("/").lower()
    if v and not _IG_RE.match(v):
        raise ValueError("That Instagram handle doesn't look right. Type only the name after @, like abc.gaming.")
    return v or None


def clean_url(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    v = v.strip()
    if not v:
        return None
    if not re.match(r"^https?://", v, re.I):
        v = "https://" + v
    host = re.sub(r"^https?://", "", v, flags=re.I).split("/")[0]
    if "." not in host or " " in host:
        raise ValueError("That link doesn't look right. Copy it from the address bar.")
    return v[:500]


class Price(Camel):
    amount: Optional[float] = Field(None, ge=0, le=100000)
    unit: Optional[Literal[PRICE_UNITS]] = None          # type: ignore[valid-type]
    session_minutes: Optional[int] = Field(None, ge=5, le=720)
    confirmed: bool = False


class Package(Camel):
    minutes: int = Field(..., ge=90, le=720, multiple_of=30)
    amount: float = Field(..., gt=0, le=1_000_000)


class Coop(Camel):
    """Friends sharing one console: extra per player past the first, how many can share, and the 2-player 30-minute price."""
    mode: Literal["same", "each", "extra"] = "same"
    extra: Optional[float] = Field(None, ge=0, le=100000)
    max_players: int = Field(2, ge=2, le=4)
    price30: Optional[float] = Field(None, gt=0, le=100000)


class SetupDraft(Camel):
    key: str = Field(..., min_length=1, max_length=64)
    tier_id: Optional[str] = None
    kind: Literal[GAMING_KINDS] = "pc"                   # type: ignore[valid-type]
    name: str = Field("", max_length=100)
    quantity: int = Field(1, ge=1, le=200)
    specs: dict[str, Any] = Field(default_factory=dict)
    refresh_rate_hz: Optional[int] = Field(None, ge=24, le=1000)
    controllers: Optional[int] = Field(None, ge=0, le=12)
    players_per_setup: Optional[int] = Field(None, ge=1, le=8)
    screen: Optional[str] = Field(None, max_length=60)
    games: list[str] = Field(default_factory=list, max_length=40)
    price: Price = Field(default_factory=Price)
    packages: list[Package] = Field(default_factory=list, max_length=10)
    short_prices: dict[str, float] = Field(default_factory=dict)      # "15" / "30" minute prices
    game_prices: Optional[dict[str, Any]] = None                      # a game with its own price (GTA 6); None = not asked
    coop: Optional[Coop] = None
    premium_zone: bool = False
    is_room: bool = False
    field_status: dict[str, str] = Field(default_factory=dict)
    notes: Optional[str] = Field(None, max_length=500)

    @field_validator("game_prices", mode="before")
    @classmethod
    def _game_prices(cls, v):
        from app.services.pricing_service import clean_game_prices
        return None if v is None else clean_game_prices(v)

    @field_validator("specs")
    @classmethod
    def _specs(cls, v: dict) -> dict:
        return {str(k)[:30]: str(x)[:120] for k, x in v.items() if x not in (None, "")}


class ActivityDraft(Camel):
    key: str = Field(..., min_length=1, max_length=64)
    tier_id: Optional[str] = None
    taxonomy_key: str = Field("custom", max_length=80)
    custom_name: Optional[str] = Field(None, max_length=60)
    quantity: int = Field(1, ge=1, le=200)
    attributes: dict[str, Any] = Field(default_factory=dict)
    price: Price = Field(default_factory=Price)
    packages: list[Package] = Field(default_factory=list, max_length=10)
    short_prices: dict[str, float] = Field(default_factory=dict)
    field_status: dict[str, str] = Field(default_factory=dict)
    notes: Optional[str] = Field(None, max_length=500)


class PhotoDraft(Camel):
    url: str = Field(..., min_length=1, max_length=600)
    category: Literal[PHOTO_CATEGORIES_WS] = "other"     # type: ignore[valid-type]
    source: Optional[Literal[PHOTO_SOURCES]] = None      # type: ignore[valid-type]
    cover: bool = False
    order: int = 0
    setup_key: Optional[str] = Field(None, max_length=64)


class ProfileDraft(Camel):
    name: Optional[str] = Field(None, max_length=255)
    address_line1: Optional[str] = Field(None, max_length=255)
    area: Optional[str] = Field(None, max_length=255)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    pincode: Optional[str] = Field(None, max_length=10)
    google_maps_url: Optional[str] = Field(None, max_length=500)
    phone: Optional[str] = Field(None, max_length=20)
    alt_phone: Optional[str] = Field(None, max_length=20)
    whatsapp: Optional[str] = Field(None, max_length=20)
    email: Optional[str] = Field(None, max_length=255)
    website: Optional[str] = Field(None, max_length=255)
    instagram: Optional[str] = Field(None, max_length=80)
    opening_time: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")
    closing_time: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")
    open24h: Optional[bool] = Field(None, alias="open24h")          # the automatic name is "open24H", which nothing reads
    weekly_off: Optional[str] = Field(None, max_length=60)
    description: Optional[str] = Field(None, max_length=600)
    amenities: Optional[list[str]] = Field(None, max_length=20)

    @field_validator("google_maps_url", "website")
    @classmethod
    def _url(cls, v):
        return clean_url(v)

    @field_validator("google_maps_url")
    @classmethod
    def _maps(cls, v):
        if v and not any(h in v.lower() for h in _MAPS_HOSTS):
            raise ValueError("That isn't a Google Maps link. On Google Maps: open the café, tap Share, then Copy link.")
        return v

    @field_validator("phone", "alt_phone", "whatsapp")
    @classmethod
    def _phones(cls, v):
        return india_phone(v)

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        v = (v or "").strip()
        if v and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", v):
            raise ValueError("That email doesn't look right.")
        return v or None

    @field_validator("instagram")
    @classmethod
    def _ig(cls, v):
        return ig_handle(v)


class OwnerConfirmed(Camel):
    at: Optional[str] = None
    by: Optional[str] = Field(None, max_length=120)
    what: list[str] = Field(default_factory=list, max_length=6)


class PricingExtras(Camel):
    weekend: Optional[str] = Field(None, max_length=300)
    peak: Optional[str] = Field(None, max_length=300)
    off_peak: Optional[str] = Field(None, max_length=300)
    memberships: Optional[str] = Field(None, max_length=300)
    day_pass: Optional[str] = Field(None, max_length=300)
    group_offers: Optional[str] = Field(None, max_length=300)
    taxes_included: Optional[Literal["yes", "no", "unknown"]] = None


class TimeSlot(Camel):
    start: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    end: str = Field(..., pattern=r"^\d{2}:\d{2}$")


class TimePriceRow(Camel):
    slot: int = Field(..., ge=0, le=3)
    weekday: Optional[float] = Field(None, gt=0, le=100000)
    weekend: Optional[float] = Field(None, gt=0, le=100000)


class TimePriceType(Camel):
    key: str = Field("", max_length=64)
    name: str = Field("", max_length=100)
    base: Optional[float] = Field(None, ge=0, le=100000)
    rows: list[TimePriceRow] = Field(default_factory=list, max_length=4)


class TimePrices(Camel):
    """Prices that change by time of day or weekday/weekend, as the owner stated them. Shown on the café page."""
    weekend_different: bool = False
    slots: list[TimeSlot] = Field(default_factory=list, max_length=4)
    types: list[TimePriceType] = Field(default_factory=list, max_length=30)


class OwnerContact(Camel):
    name: Optional[str] = Field(None, max_length=120)
    role: Optional[Literal["owner", "manager", "partner"]] = None
    whatsapp: Optional[str] = Field(None, max_length=20)
    phone: Optional[str] = Field(None, max_length=20)


class Draft(Camel):
    profile: Optional[ProfileDraft] = None
    time_prices: Optional[TimePrices] = None
    owner_contact: Optional[OwnerContact] = None
    setups: Optional[list[SetupDraft]] = Field(None, max_length=30)
    activities: Optional[list[ActivityDraft]] = Field(None, max_length=30)
    pricing_extras: Optional[PricingExtras] = None
    photos: Optional[list[PhotoDraft]] = Field(None, max_length=30)
    owner_confirmed: Optional[OwnerConfirmed] = None


# ---- requests -----------------------------------------------------------------------------------------------
class DraftPatchIn(Camel):
    draft_version: int = Field(..., ge=0)
    patch: dict[str, Any]


class InternalPatchIn(Camel):
    lead_owner_name: Optional[str] = Field(None, max_length=120)
    lead_owner_phone: Optional[str] = Field(None, max_length=20)
    lead_instagram: Optional[str] = Field(None, max_length=80)
    lead_ig_followers: Optional[int] = Field(None, ge=0, le=100_000_000)
    lead_website: Optional[str] = Field(None, max_length=255)
    lead_notes: Optional[str] = Field(None, max_length=4000)
    research: Optional[dict[str, Any]] = None
    priority: Optional[int] = Field(None, ge=1, le=3)
    owner_feedback_add: Optional["FeedbackIn"] = None


class FeedbackIn(Camel):
    tag: Literal["customer_acquisition", "low_weekday_footfall", "booking_management", "payment_management", "pos_requirements",
                 "inventory_management", "marketing", "tournaments", "staff_management", "other"] = "other"
    text: str = Field(..., min_length=1, max_length=600)


InternalPatchIn.model_rebuild()


class CallIn(Camel):
    kind: Literal[ALL_LOG_KINDS]                         # type: ignore[valid-type]
    note: Optional[str] = Field(None, max_length=1000)
    callback_at: Optional[str] = None                    # ISO datetime (IST offset ok)
    preferred_time: Optional[str] = Field(None, max_length=30)
    interest: Optional[Literal["interested", "maybe", "not_interested"]] = None
    reason: Optional[str] = Field(None, max_length=120)
    retry_in_days: Optional[int] = Field(None, ge=1, le=90)
    owner_name: Optional[str] = Field(None, max_length=120)
    owner_phone: Optional[str] = Field(None, max_length=20)
    # What the founder needs from every real conversation.
    setups: Optional[str] = Field(None, max_length=120)          # e.g. "12 PCs (RTX 3060, 165 Hz), 3 PS5"
    gta6: Optional[Literal["yes", "no", "unsure"]] = None
    photos_by: Optional[str] = Field(None, max_length=60)        # when the owner will send photos / price card
    competitor: Optional[str] = Field(None, max_length=80)       # "already uses another platform": which one
    founder_call: Optional[bool] = None                          # owner needs the founder to close it
    called_at: Optional[str] = None                              # when the call really happened (ISO), if logged later


class TaskIn(Camel):
    cafe_id: str
    kind: Literal["callback", "promised_info", "awaiting_photos", "instagram_reply", "awaiting_review", "fix_changes", "other"] = "other"
    due_at: str
    note: Optional[str] = Field(None, max_length=500)


class TaskPatchIn(Camel):
    status: Optional[Literal["done", "cancelled", "open"]] = None
    due_at: Optional[str] = None
    escalate: Optional[bool] = None
    note: Optional[str] = Field(None, max_length=500)


class NewCafeIn(Camel):
    name: str = Field(..., min_length=2, max_length=255)
    area: str = Field(..., min_length=1, max_length=255)
    city: str = Field(..., min_length=2, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    phone: Optional[str] = Field(None, max_length=20)
    maps_url: Optional[str] = Field(None, max_length=500)
    instagram: Optional[str] = Field(None, max_length=80)
    force: bool = False


class PresignIn(Camel):
    content_type: str = Field("image/jpeg", min_length=3, max_length=60)


class ChangeNote(Camel):
    field: Literal["profile", "inventory", "pricing", "photos", "contact", "general"] = "general"
    message: str = Field(..., min_length=1, max_length=400)


class RequestChangesIn(Camel):
    notes: list[ChangeNote] = Field(..., min_length=1, max_length=20)


class RejectIn(Camel):
    reason: str = Field(..., min_length=2, max_length=500)
    not_interested: bool = False


class PublishIn(Camel):
    draft_version: int = Field(..., ge=0)
    exclude_photo_urls: list[str] = Field(default_factory=list, max_length=40)
    hand_over: bool = True
    # Who the founder confirmed as the real owner. Needed to hand the café over.
    owner_email: Optional[str] = Field(None, max_length=255)


class GiveDashboardIn(Camel):
    owner_email: str = Field(..., min_length=3, max_length=255)


class AssignIn(Camel):
    cafe_ids: Optional[list[str]] = Field(None, max_length=500)
    intern_id: Optional[str] = None
    priority: Optional[int] = Field(None, ge=1, le=3)


class InternCreateIn(Camel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=255)
    password: Optional[str] = Field(None, min_length=8, max_length=100)


class InternPatchIn(Camel):
    is_active: bool


class ImportIn(Camel):
    csv: str = Field(..., min_length=5, max_length=2_000_000)
    apply: bool = False
    intern_id: Optional[str] = None
