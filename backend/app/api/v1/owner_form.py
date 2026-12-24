"""Café details form.

/acquisition/cafes/{id}/owner-form   intern/admin: make (or re-share) the café's private link
/owner-form/{token}                  public, no login: the owner opens, saves, uploads photos, submits
"""
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_active_user, get_optional_user, require_intern_or_admin
from app.database import get_db
from app.models.user import User
from app.services import acquisition_service as svc
from app.services import owner_apply
from app.services import owner_form as of

intern_router = APIRouter(prefix="/acquisition", tags=["Intern acquisition"])
public_router = APIRouter(prefix="/owner-form", tags=["Café details form"])
apply_router = APIRouter(prefix="/owner-apply", tags=["Café owner application"])


def _ok(data):
    return {"success": True, "data": data}


class SaveIn(BaseModel):
    answers: dict[str, Any]


class SubmitIn(BaseModel):
    answers: dict[str, Any]
    consent: bool = False
    # What the owner wrote for a request they can't do: {request id: reason}.
    replies: dict[str, str] = Field(default_factory=dict)


class PresignIn(BaseModel):
    content_type: str = Field("image/jpeg", alias="contentType", min_length=3, max_length=60)
    model_config = {"populate_by_name": True}


@intern_router.post("/cafes/{cafe_id}/owner-form")
async def make_link(cafe_id: UUID, user: User = Depends(require_intern_or_admin), db: AsyncSession = Depends(get_db)):
    cafe, rec = await svc.load_for_user(db, cafe_id, user, bool(getattr(user, "_is_admin", False)))
    return _ok(await of.create_link(db, cafe, rec, user))


@public_router.get("/{token}")
async def open_form(token: str, user: Optional[User] = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    return _ok(await of.open_form(db, token, user))


@public_router.put("/{token}")
async def save(token: str, payload: SaveIn, db: AsyncSession = Depends(get_db)):
    return _ok(await of.save(db, token, payload.answers))


@public_router.post("/{token}/photos/presign")
async def presign(token: str, payload: PresignIn, db: AsyncSession = Depends(get_db)):
    return _ok(await of.presign(db, token, payload.content_type))


class DeviceIn(BaseModel):
    installed: Optional[bool] = None
    alerts: Optional[bool] = None
    maps_website: Optional[bool] = Field(None, alias="mapsWebsite")
    install_said: Optional[bool] = Field(None, alias="installSaid")
    model_config = {"populate_by_name": True}


@public_router.post("/{token}/device")
async def device(token: str, payload: DeviceIn, db: AsyncSession = Depends(get_db)):
    return _ok(await of.device(db, token, payload.installed, payload.alerts, payload.maps_website, payload.install_said))


@public_router.post("/{token}/submit")
async def submit(token: str, payload: SubmitIn, user: Optional[User] = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    return _ok(await of.submit(db, token, payload.answers, payload.consent, user, payload.replies))


@public_router.post("/{token}/claim")
async def claim(token: str, user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    return _ok(await of.claim(db, token, user))


class ApplyIn(BaseModel):
    cafe_name: str = Field(..., alias="cafeName", min_length=2, max_length=255)
    city: str = Field(..., min_length=2, max_length=100)
    area: Optional[str] = Field(None, max_length=255)
    maps_url: Optional[str] = Field(None, alias="mapsUrl", max_length=500)
    pincode: Optional[str] = Field(None, max_length=10)
    address: Optional[str] = Field(None, max_length=255)
    lat: Optional[float] = None
    lng: Optional[float] = None
    by: Optional[str] = Field(None, max_length=40)          # the intern whose link they opened
    model_config = {"populate_by_name": True}


class LocateIn(BaseModel):
    maps_url: Optional[str] = Field(None, alias="mapsUrl", max_length=500)
    lat: Optional[float] = None
    lng: Optional[float] = None
    model_config = {"populate_by_name": True}


@public_router.post("/{token}/locate")
async def locate_for_form(token: str, payload: LocateIn, db: AsyncSession = Depends(get_db)):
    return _ok(await of.locate(db, token, payload.maps_url, payload.lat, payload.lng))


@apply_router.post("/locate")
async def locate(payload: LocateIn, user: User = Depends(get_current_active_user)):
    """Google Maps link or GPS -> the café's name, area, city and pincode, so the owner does not type them."""
    from app.services import owner_locate
    return _ok(await owner_locate.locate(payload.maps_url, payload.lat, payload.lng))


@apply_router.post("")
async def self_apply(payload: ApplyIn, user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    """A signed-in person says "I own a café": they get their own details-form link (or the one they already have)."""
    return _ok(await owner_apply.self_apply(db, user, payload.cafe_name, payload.city, payload.area, payload.maps_url,
                                                  payload.pincode, payload.address, payload.lat, payload.lng, payload.by))


@apply_router.get("/mine")
async def my_application(user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    return _ok(await owner_apply.my_application(db, user))
