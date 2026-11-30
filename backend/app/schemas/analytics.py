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
