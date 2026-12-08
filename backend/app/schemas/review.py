from pydantic import BaseModel, Field, ConfigDict, field_validator
from typing import Optional, List
from uuid import UUID
from datetime import datetime

def to_camel(string: str) -> str:
    components = string.split('_')
    return components[0] + ''.join(x.title() for x in components[1:])

class ReviewBase(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    comment: Optional[str] = None

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class ReviewCreate(ReviewBase):
    cafe_id: Optional[UUID] = None
    booking_id: Optional[UUID] = None
    # An event the review is about (e.g. 'valorant-5v5-xqz'); the review is kept apart from the café's own.
    subject: Optional[str] = Field(default=None, max_length=60)
    # Photos uploaded through /reviews/photos/presign (our bucket, reviews/ folder only).
    photos: Optional[List[str]] = Field(default=None, max_length=3)

    @field_validator("photos")
    @classmethod
    def _own_photos(cls, v):
        if not v:
            return None
        from app.services.storage_service import key_from_url
        for u in v:
            key = key_from_url(u)
            if not key or not key.startswith("reviews/"):
                raise ValueError("Photos must be uploaded through KHEL-O")
        return v

ReviewCreateRequest = ReviewCreate

class ReviewVisibilityRequest(BaseModel):
    is_visible: bool

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class ReviewUpdate(BaseModel):
    rating: Optional[int] = Field(None, ge=1, le=5)
    comment: Optional[str] = None
    is_visible: Optional[bool] = None

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class ReviewUpdateRequest(BaseModel):
    rating: Optional[int] = Field(None, ge=1, le=5)
    comment: Optional[str] = Field(None, max_length=2000)

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class ReviewReplyRequest(BaseModel):
    reply: str = Field(..., min_length=1, max_length=2000)

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True
    )

class ReviewResponse(ReviewBase):
    id: UUID
    cafe_id: UUID
    gamer_id: UUID
    booking_id: UUID
    gamer_name: str
    # Only populated by admin moderation listings (the only place a reviewer
    # sees reviews mixed across cafés). None on the café-scoped endpoints
    # where the café is already implied by context.
    cafe_name: Optional[str] = None
    is_visible: bool
    sentiment: Optional[str] = None
    subject: Optional[str] = None
    photos: List[str] = []
    owner_reply: Optional[str] = None
    owner_replied_at: Optional[datetime] = None
    edited_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True
    )

class ReviewListResponse(BaseModel):
    items: List[ReviewResponse]
    total: int
    page: int
    page_size: int
    total_pages: int

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True
    )
