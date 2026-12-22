"""One calm list of everything waiting on the admin, grouped by what it is.

GET /admin/inbox -> {total, groups: [{key, label, hint, count, href, items: [{title, subtitle, at, href}]}]}
Groups are ordered by how fast someone is waiting: a player waiting for a seat before a café owner's intro.
Each group shows its newest few; the page links through to the full queue.
"""
from datetime import datetime, timezone
from typing import Callable

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.database import get_db
from app.models.cafe import Cafe, VerificationStatus
from app.models.cafe_suggestion import CafeSuggestion
from app.models.community import CommunityContribution
from app.models.contact_message import ContactMessage
from app.models.gta6_request import Gta6SlotRequest
from app.models.job_application import JobApplication
from app.models.lead_request import LeadSlotRequest
from app.models.owner_intro import OwnerIntro
from app.models.support_ticket import SupportTicket, SupportTicketStatus
from app.models.user import User
from app.services.acquisition_service import waiting_for_founder

router = APIRouter(prefix="/admin/inbox", tags=["Admin inbox"])
SHOW = 5


def _iso(d: datetime | None) -> str | None:
    if d is None:
        return None
    return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).isoformat()


async def _group(db: AsyncSession, key: str, label: str, hint: str, href: str, model, where, order, row: Callable) -> dict:
    count = (await db.execute(select(func.count()).select_from(model).where(where))).scalar_one()
    items = []
    if count:
        rows = (await db.execute(select(model).where(where).order_by(order.desc()).limit(SHOW))).scalars().all()
        items = [await row(r) for r in rows]
    return {"key": key, "label": label, "hint": hint, "count": int(count), "href": href, "items": items}


@router.get("")
async def inbox(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    async def lead_row(r: LeadSlotRequest):
        cafe, user = await db.get(Cafe, r.cafe_id), await db.get(User, r.user_id)
        return {"title": f"{user.full_name if user else 'A player'} → {cafe.name if cafe else 'a café'}",
                "subtitle": f"{r.session_date:%a %d %b}, {r.start_time:%H:%M} · {r.hours:g} hr · {r.seats} players",
                "at": _iso(r.created_at), "href": "/admin/lead-desk"}

    async def gta_row(r: Gta6SlotRequest):
        cafe, user = await db.get(Cafe, r.cafe_id), await db.get(User, r.user_id)
        return {"title": f"{user.full_name if user else 'A player'} → {cafe.name if cafe else 'a café'}",
                "subtitle": f"{r.session_date:%a %d %b}, {r.start_time:%H:%M} · {r.hours:g} hr · {'GTA 6' if r.game == 'gta6' else 'other game'}",
                "at": _iso(r.created_at), "href": "/admin/gta6-requests"}

    async def ticket_row(r: SupportTicket):
        return {"title": r.subject, "subtitle": "Support ticket", "at": _iso(r.created_at), "href": "/admin/support"}

    async def intro_row(r: OwnerIntro):
        return {"title": f"{r.owner_name} · {r.cafe_name}", "subtitle": "Wants to introduce us to an owner",
                "at": _iso(r.created_at), "href": "/admin/leads"}

    async def sug_row(r: CafeSuggestion):
        return {"title": r.cafe_name, "subtitle": f"Suggested by {r.suggester_name}", "at": _iso(r.created_at), "href": "/admin/cafe-suggestions"}

    async def contact_row(r: ContactMessage):
        return {"title": f"{r.name}: {r.message[:60]}", "subtitle": f"Contact form · {r.category}", "at": _iso(r.created_at), "href": "/admin/support#contact"}

    async def contrib_row(r: CommunityContribution):
        return {"title": r.title, "subtitle": "Community page · " + ("café" if r.kind == "cafe" else "photos"), "at": _iso(r.created_at), "href": "/admin/community#suggestions"}

    async def app_row(r: Cafe):
        return {"title": r.name, "subtitle": f"{r.city} · application waiting", "at": _iso(r.created_at), "href": "/admin/verification-queue"}

    cafes = await waiting_for_founder(db)
    groups = [
        {"key": "cafe-details", "label": "Cafés to check", "hint": "The owner or an intern sent the details. Publish, or ask for changes.", "count": len(cafes),
         "href": "/admin/acquisition/review", "items": [{"title": c.name, "subtitle": f"{c.city} · " + ("sent by an intern" if r.review_state == "submitted" else "sent by the owner"),
                                                         "at": at or None, "href": f"/admin/acquisition/cafes/{c.id}"} for r, c, at in cafes[:SHOW]]},
        await _group(db, "lead", "Slot requests, Booking soon cafés", "Call the café, then tap Seat free or Not free.", "/admin/lead-desk",
                     LeadSlotRequest, LeadSlotRequest.status == "requested", LeadSlotRequest.created_at, lead_row),
        await _group(db, "gta6", "GTA 6 slot requests", "Check with the café, then Allow or Decline.", "/admin/gta6-requests",
                     Gta6SlotRequest, Gta6SlotRequest.status == "requested", Gta6SlotRequest.created_at, gta_row),
        await _group(db, "support", "Support tickets", "Players and owners who wrote in.", "/admin/support",
                     SupportTicket, SupportTicket.status == SupportTicketStatus.OPEN, SupportTicket.created_at, ticket_row),
        await _group(db, "applications", "Café applications", "Owners waiting to be approved.", "/admin/verification-queue",
                     Cafe, (Cafe.verification_status == VerificationStatus.PENDING) & (Cafe.is_lead_listing == False), Cafe.created_at, app_row),  # noqa: E712
        await _group(db, "intros", "Owner introductions", "Players who know a café owner.", "/admin/leads",
                     OwnerIntro, OwnerIntro.status == "new", OwnerIntro.created_at, intro_row),
        await _group(db, "suggestions", "Café suggestions", "Cafés players want listed.", "/admin/cafe-suggestions",
                     CafeSuggestion, CafeSuggestion.status == "new", CafeSuggestion.created_at, sug_row),
        await _group(db, "contact", "Contact form messages", "Public form on the contact page.", "/admin/support#contact",
                     ContactMessage, ContactMessage.status == "new", ContactMessage.created_at, contact_row),
        await _group(db, "contribs", "Community page suggestions", "Cafés and photos sent from /community.", "/admin/community#suggestions",
                     CommunityContribution, CommunityContribution.status == "new", CommunityContribution.created_at, contrib_row),
    ]
    return {"success": True, "data": {"total": sum(g["count"] for g in groups), "groups": groups}}


@router.get("/badges")
async def badges(db: AsyncSession = Depends(get_db), _admin=Depends(require_admin)):
    """Red counts for the admin navigation: how many things are waiting, by page. Support/GTA 6/Outreach keep
    their own counters; everything else an admin has to act on is counted here (new = nobody has dealt with it)."""
    async def n(model, where) -> int:
        return int((await db.execute(select(func.count()).select_from(model).where(where))).scalar_one())

    out = {
        "/admin/support": await n(ContactMessage, ContactMessage.status == "new"),  # added to the open tickets count
        "/admin/verification-queue": await n(Cafe, (Cafe.verification_status == VerificationStatus.PENDING) & (Cafe.is_lead_listing == False)),  # noqa: E712
        "/admin/cafe-suggestions": await n(CafeSuggestion, CafeSuggestion.status == "new"),
        "/admin/community": await n(CommunityContribution, CommunityContribution.status == "new"),
        "/admin/leads": await n(OwnerIntro, OwnerIntro.status == "new"),
        "/admin/careers": await n(JobApplication, JobApplication.status == "new"),
        "/admin/acquisition/review": len(await waiting_for_founder(db)),
    }
    return {"success": True, "data": {"counts": {k: v for k, v in out.items() if v}}}
