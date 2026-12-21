import json
from enum import Enum
from typing import Any, Optional
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator


def to_camel(string: str) -> str:
    components = string.split('_')
    return components[0] + ''.join(x.title() for x in components[1:])


class AnalyticsEventType(str, Enum):
    SEARCH_PERFORMED = "search_performed"
    VENUE_VIEWED = "venue_viewed"
    BOOKING_FLOW_STARTED = "booking_flow_started"
    CAMPAIGN_LANDING_VIEW = "campaign_landing_view"
    CAMPAIGN_CTA_CLICK = "campaign_cta_click"
    CAMPAIGN_INSTAGRAM_CLICK = "campaign_instagram_click"
    PAGE_VIEW = "page_view"
    SHARE_CREATED = "share_created"
    SHARE_OPENED = "share_opened"
    LOCATION_SHARED = "location_shared"
    CITY_SELECTED = "city_selected"
    NOTIFY_ME = "notify_me"
    LEAD_SLOT_OPEN = "lead_slot_open"
    GOOGLE_SIGNIN_FAILED = "google_signin_failed"
    # Checkout, after "Book": where a paid session is won or lost.
    CHECKOUT_LOGIN_SHOWN = "checkout_login_shown"
    PAYMENT_OPENED = "payment_opened"
    PAYMENT_FAILED = "payment_failed"
    PAYMENT_DISMISSED = "payment_dismissed"
    BOOKING_COMPLETED = "booking_completed"
    # A counted tap (metadata.action names it: campaign_popup_sign_in, directions_click…).
    UI_ACTION = "ui_action"
    # Leaving a page: metadata.secs on it, metadata.scroll deepest %.
    PAGE_EXIT = "page_exit"
    SIGNIN_COMPLETED = "signin_completed"
    # --- Added 2026-12-21 (behaviour layer). Adding an event = one line here,
    # one in the TS union (frontend/src/lib/api/analyticsEvents.ts), one fire call.
    # The browser opened KHEL-O (metadata.via: "web" | "twa" for the Android app).
    APP_OPENED = "app_opened"
    # A filter/chip applied: metadata.type, metadata.value.
    FILTER_APPLIED = "filter_applied"
    # A café saved. Registered ahead of the feature; nothing fires it yet.
    CAFE_SAVED = "cafe_saved"
    # Café cards that scrolled past without being opened: metadata.cafeIds (<=20), metadata.where.
    CAFE_SKIPPED = "cafe_skipped"
    # A time slot picked in the booking flow: metadata.time, metadata.date, metadata.hours.
    SLOT_SELECTED = "slot_selected"
    # --- Server-written (services/behaviour_jobs.py): from bookings, reviews and
    # the abandon sweep. The events endpoint refuses them from browsers.
    BOOKING_CONFIRMED = "booking_confirmed"
    VISIT_COMPLETED = "visit_completed"
    NO_SHOW = "no_show"
    BOOKING_CANCELLED = "booking_cancelled"   # metadata.reason when given
    RATING_SUBMITTED = "rating_submitted"     # metadata.rating
    BOOKING_ABANDONED = "booking_abandoned"   # metadata.step: started | slot | login | payment


# Business record of something the person paid for: never paused or deleted by
# the "Personalised recommendations" switch. Every other event is activity.
SERVER_ONLY_EVENT_TYPES = {
    AnalyticsEventType.BOOKING_CONFIRMED.value,
    AnalyticsEventType.VISIT_COMPLETED.value,
    AnalyticsEventType.NO_SHOW.value,
    AnalyticsEventType.BOOKING_CANCELLED.value,
    AnalyticsEventType.RATING_SUBMITTED.value,
    AnalyticsEventType.BOOKING_ABANDONED.value,
}
# What happened to a booking is the business record of it, not activity: kept
# when someone turns personalisation off. booking_abandoned is activity.
SERVICE_EVENT_TYPES = {
    AnalyticsEventType.BOOKING_COMPLETED.value,
    AnalyticsEventType.BOOKING_CONFIRMED.value,
    AnalyticsEventType.VISIT_COMPLETED.value,
    AnalyticsEventType.NO_SHOW.value,
    AnalyticsEventType.BOOKING_CANCELLED.value,
    AnalyticsEventType.RATING_SUBMITTED.value,
}

MAX_METADATA_BYTES = 2048


class AnalyticsEventCreateRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=64)
    event_type: AnalyticsEventType
    cafe_id: Optional[UUID] = None
    metadata: dict[str, Any] = Field(default_factory=dict)

    @field_validator("metadata")
    @classmethod
    def cap_metadata_size(cls, v: dict[str, Any]) -> dict[str, Any]:
        if len(json.dumps(v)) > MAX_METADATA_BYTES:
            raise ValueError(f"metadata exceeds {MAX_METADATA_BYTES} bytes")
        return v

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )
