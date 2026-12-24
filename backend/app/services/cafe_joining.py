"""Cafés joining KHEL-O: one list for the founder, each café once, with what is missing and the single next step.

It joins what used to sit on three admin pages: the old "Become a partner" applications (cafés waiting for approval),
the details forms owners and interns send (acquisition records), and players' introductions to an owner.
Reading it changes nothing. The only writes are the two buttons on a card: ask for what is missing, and nudge.
"""
from __future__ import annotations

import re
from typing import Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundException, ValidationException
from app.core.time import IST
from app.models.acquisition import AcquisitionRecord
from app.models.cafe import Cafe, VerificationStatus
from app.models.lead_request import LeadCallLog
from app.models.owner_intro import OwnerIntro
from app.models.push_subscription import PushSubscription
from app.models.user import User, UserRole
from app.models.user_role import UserRoleMapping
from app.schemas.acquisition import ChangeNote
from app.services import acquisition_readiness as rd
from app.services import acquisition_service as svc
from app.services.acquisition_review import plain_ask
from app.services import old_applications as old
from app.services import owner_form as of

# Where a café stands. The first four need the founder; "waiting" is the owner's turn.
GROUPS = ("check", "fixing", "go_live", "send_form", "intro", "waiting")
# What an intern can move along by messaging the owner.
OWNER_JOBS = ("fixing", "send_form", "waiting")
NEEDS_YOU = ("check", "go_live", "send_form", "intro")
# Checks that are about our own process, not something to ask the owner for.
_NOT_FOR_OWNER = {"spoke", "owner_spoke", "owner_confirmed", "cover"}
_SAME_AS_SKIPPED = {"hours": "Opening hours", "maps": "Google Maps link"}


def _key(name: str) -> str:
    """'Zoltrex Arena | Gaming & E-Sports Hub' and 'Zoltrex Arena' are the same café."""
    return re.sub(r"[^a-z0-9]", "", re.split(r"[|(\-–,]", (name or "").lower())[0])


def _iso(d) -> Optional[str]:
    return svc.aware(d).isoformat() if d else None


async def _alerts(db: AsyncSession, user_ids: list) -> set:
    ids = [u for u in set(user_ids) if u]
    if not ids:
        return set()
    return set((await db.execute(select(PushSubscription.user_id).where(PushSubscription.user_id.in_(ids)))).scalars().all())


def _missing(ready: dict, skipped: list[str]) -> tuple[list[str], list[str]]:
    """(must have before publishing, good to have), without saying the same thing twice."""
    must, nice = [], list(skipped)
    for m in ready["missing"]:
        if m["key"] in _NOT_FOR_OWNER or m["level"] == "full":
            continue
        if m["level"] == "basic":
            twin = _SAME_AS_SKIPPED.get(m["key"])
            if twin in nice:
                nice.remove(twin)
            must.append(m["label"])
        elif m["key"] == "photos" and "Photos" not in nice:
            nice.append(m["label"])
        elif m["key"] == "gpu" and not any("graphics card" in s for s in nice):
            nice.append(m["label"])
        elif m["key"] == "console_model" and not any("which model" in s for s in nice):
            nice.append(m["label"])
    return must, nice


async def _ready(db: AsyncSession, cafe: Cafe, rec: Optional[AcquisitionRecord]) -> dict:
    eff = svc.effective_listing(cafe, await svc.live_tiers(db, cafe.id), (rec.draft if rec else None) or {})
    logs = {l.kind for l in await svc.recent_logs(db, cafe.id)}
    return rd.evaluate(eff, logs, {"research": (rec.research if rec else None) or {}, "interest": rec.interest if rec else None})


def _wants_dashboard(rec: AcquisitionRecord) -> bool:
    """They signed in after the café was published and nobody has given them the dashboard yet."""
    return bool(((rec.research or {}).get("ownerForm") or {}).get("claimAskedAt")) and not rec.handed_over_at


def _record_group(rec: AcquisitionRecord, cafe: Cafe) -> Optional[str]:
    st = (rec.research or {}).get("ownerForm") or {}
    if rec.review_state == "rejected" or rec.interest == "not_interested" or rec.stage == "not_interested":
        return None
    if rec.review_state in ("submitted", "approved") or svc.owner_turn_done(rec):
        return "check"
    if rec.review_state == "changes_requested":
        return "fixing"
    if rec.review_state == "published" and _wants_dashboard(rec):
        return "go_live"
    if rec.review_state == "published":
        return "go_live" if cafe.is_lead_listing and st.get("submittedAt") else None
    if st.get("sentAt") or st.get("openedAt") or rec.source == "self":
        return "waiting"
    if rec.interest == "interested":        # a "maybe, call me again" is still the intern's call list, not a yes
        return "send_form"
    return None


def _steps(rec: AcquisitionRecord, group: str) -> tuple[str, Optional[str]]:
    """(what is going on, since when) in one plain sentence."""
    st = (rec.research or {}).get("ownerForm") or {}
    if group == "check":
        how = "submitted" if rec.review_state in ("submitted", "approved") else svc.owner_turn_done(rec)
        if how == "submitted":
            return "Your intern checked it and sent it to you.", _iso(rec.submitted_at)
        return ("The owner sent it back. Check what they changed." if how == "fixed" else "The owner filled the details form."), st.get("fixedAt") if how == "fixed" else st.get("submittedAt")
    if group == "go_live" and _wants_dashboard(rec):
        return "The owner signed in and asked for their café dashboard. Check it's really them, then give it to them.", st.get("claimAskedAt")
    if group == "go_live":
        return "Published as Booking soon. Players can't book it until you switch it live.", _iso(rec.published_at)
    if group == "send_form":
        return "The owner said yes, but nobody has sent them the details form.", _iso(rec.updated_at)
    if rec.review_state == "changes_requested":
        asked = max((n.get("at") or "" for n in rec.review_notes or [] if not n.get("resolved")), default="")
        o = of.link_opens(rec)
        how = "The owner hasn't sent them yet." if not o["askKnown"] else "The owner opened it but hasn't sent them yet." if o["askSeenAt"] else "The owner hasn't opened it yet."
        return f"You asked for changes. {how}", asked or _iso(rec.reviewed_at)
    if st.get("savedAt"):
        return "The owner started the form but hasn't sent it.", st["savedAt"]
    if st.get("openedAt"):
        return "The owner opened the form but hasn't filled it.", st["openedAt"]
    if rec.source == "self" and not st.get("sentAt"):
        return "The owner signed up but hasn't started the form.", _iso(rec.claimed_at)
    return "The form was sent. The owner hasn't opened it.", st.get("sentAt")


def _phone_of(cafe: Cafe, rec: Optional[AcquisitionRecord]) -> Optional[str]:
    draft = (rec.draft if rec else None) or {}
    contact, prof = draft.get("ownerContact") or {}, draft.get("profile") or {}
    raw = (contact.get("whatsapp"), prof.get("whatsapp"), cafe.lead_owner_phone, contact.get("phone"), prof.get("phone"), cafe.phone_number)
    return next((g for g in map(of._good_phone, raw) if g), None)


async def _last_messages(db: AsyncSession, cafe_ids: list) -> dict:
    """Newest WhatsApp to the owner per café: {cafe_id: (when, who)}."""
    if not cafe_ids:
        return {}
    rows = (await db.execute(select(LeadCallLog.cafe_id, LeadCallLog.created_at, User.full_name).join(User, User.id == LeadCallLog.admin_id, isouter=True)
                             .where(LeadCallLog.cafe_id.in_(cafe_ids), LeadCallLog.kind == "whatsapp_sent").order_by(LeadCallLog.created_at))).all()
    return {cid: (_iso(at), who) for cid, at, who in rows}


async def interns(db: AsyncSession) -> list[dict]:
    """Everyone on the intern desk, and whether we can reach them on WhatsApp or by notification."""
    people = (await db.execute(select(User).join(UserRoleMapping, UserRoleMapping.user_id == User.id).where(UserRoleMapping.role == UserRole.INTERN).order_by(User.created_at))).scalars().all()
    on = await _alerts(db, [u.id for u in people])
    return [{"id": str(u.id), "name": u.full_name, "phone": of._good_phone(u.phone_number), "alertsOn": u.id in on} for u in {u.id: u for u in people}.values()]


async def set_intern_phone(db: AsyncSession, user_id: UUID, raw: str) -> dict:
    """The founder saves an intern's WhatsApp number, so lists go straight to their chat."""
    phone = of._good_phone(raw)
    if not phone:
        raise ValidationException(message="Enter a 10-digit mobile number.", error_code="PHONE_INVALID")
    if str(user_id) not in {i["id"] for i in await interns(db)}:
        raise NotFoundException(message="That person isn't an intern.", error_code="NOT_AN_INTERN")
    user = await db.get(User, user_id)
    user.phone_number = phone
    await db.commit()
    return {"phone": phone}


async def hand_to_intern(db: AsyncSession, cafe_id: UUID, user_id: UUID) -> dict:
    """A café nobody looks after goes on this intern's list. One that already has an intern stays with them."""
    cafe, rec = await _load(db, cafe_id)
    if rec is None or str(user_id) not in {i["id"] for i in await interns(db)}:
        raise NotFoundException(message="We couldn't find that café or intern.", error_code="NOT_FOUND")
    if rec.assigned_to is None:
        rec.assigned_to = user_id
        await db.commit()
    return {"internId": str(rec.assigned_to)}


async def owner_jobs(db: AsyncSession, user: User) -> list[dict]:
    """An intern's owners to message: exactly what to ask each one, not-yet-messaged first."""
    cards = (await board(db, only_intern=user.id))["cards"]
    jobs = [{k: c[k] for k in ("id", "cafeId", "group", "name", "area", "since", "must", "ownerName", "phone", "alertsOn", "opens", "messagedAt", "messagedBy")} for c in cards if c["group"] in OWNER_JOBS]
    jobs.sort(key=lambda j: (OWNER_JOBS.index(j["group"]), j["messagedAt"] or ""))
    return sorted(jobs, key=lambda j: j["messagedAt"] is not None)


async def message_owner(db: AsyncSession, cafe: Cafe, rec: AcquisitionRecord, user: User) -> dict:
    """The WhatsApp text for this owner (form link + the exact list), and a note that it was sent, so nobody asks twice."""
    link = await of.create_link(db, cafe, rec, user)
    db.add(LeadCallLog(cafe_id=cafe.id, admin_id=user.id, kind="whatsapp_sent", note="Sent the owner their form link" + (f" and asked for: {still_needed(rec)}"[:400] if still_needed(rec) else "")))
    cafe.lead_last_contacted_at = svc.utcnow()
    await db.commit()
    return {"message": link["message"], "url": link["url"], "phone": _phone_of(cafe, rec)}


async def board(db: AsyncSession, only_intern: Optional[UUID] = None) -> dict:
    q = select(AcquisitionRecord, Cafe).join(Cafe, Cafe.id == AcquisitionRecord.cafe_id).where(AcquisitionRecord.is_practice == False)  # noqa: E712
    if only_intern:
        q = q.where(AcquisitionRecord.assigned_to == only_intern)
    picked = [(r, c, g) for r, c in (await db.execute(q)).all() if (g := _record_group(r, c)) and (not only_intern or g in OWNER_JOBS)]
    seen = {c.id for _, c, _ in picked}
    apps = [] if only_intern else [c for c in await old.waiting(db) if c.id not in seen]
    # The same café can be on the intern's list and have applied by itself: the application is further along, so it wins.
    applied = {(_key(c.name), (c.city or '').lower()) for c in apps}
    picked = [(r, c, g) for r, c, g in picked if g != "send_form" or (_key(c.name), (c.city or '').lower()) not in applied]
    intros = [] if only_intern else list((await db.execute(select(OwnerIntro).where(OwnerIntro.status == "new").order_by(OwnerIntro.created_at.desc()))).scalars().all())

    people = [r.claimant_user_id for r, _, _ in picked] + [c.owner_id for c in apps]
    users = {u.id: u for u in (await db.execute(select(User).where(User.id.in_([p for p in people if p])))).scalars().all()}
    alerts = await _alerts(db, people)
    names = await svc.user_names(db, [r.assigned_to for r, _, _ in picked])
    messages = await _last_messages(db, [c.id for _, c, _ in picked])
    cards: list[dict] = []

    for r, c, g in picked:
        st = (r.research or {}).get("ownerForm") or {}
        name, area = svc.display(c, r)
        text, since = _steps(r, g)
        must, nice, publishable = [], [], True
        if g in ("check", "go_live"):
            ready = await _ready(db, c, r)
            must, nice = _missing(ready, of.missing(st["answers"]) if st.get("answers") else [])
            publishable = ready["basicReady"]
        elif r.review_state == "changes_requested":
            must = [plain_ask(n["message"]) for n in of.fix_list(r) if n.get("message")]
        owner = users.get(r.claimant_user_id)
        said, by = messages.get(c.id, (None, None))
        if said and since and g == "fixing" and svc.parse_due(said) < svc.parse_due(since):
            said, by = None, None                   # that message was before you asked for this
        fixed = g == "check" and svc.owner_turn_done(r) == "fixed"
        cards.append({"asked": [plain_ask(n["message"]) for n in of.asked_list(r) if n.get("message")] if fixed else [],
                      "replies": [{"ask": plain_ask(n["message"]), "reply": n["reply"]} for n in of.asked_list(r) if n.get("reply")] if fixed else [],
                      "changes": of.changes(st["before"], st["answers"]) if fixed and st.get("before") and st.get("answers") else None,
                      "setups": of.setups_summary(st["answers"]) if st.get("submittedAt") and st.get("answers") else None,
                      "opens": of.link_opens(r), "messagedAt": said, "messagedBy": by, "internId": str(r.assigned_to) if r.assigned_to else None,
                      "id": str(c.id), "cafeId": str(c.id), "kind": "form", "group": g, "name": name, "area": area, "city": c.city, "text": text, "since": since,
                      "must": must, "nice": nice, "canPublish": publishable, "ownerName": st.get("ownerName") or c.lead_owner_name or (owner.full_name if owner else None),
                      "phone": _phone_of(c, r), "signedIn": bool(owner), "alertsOn": r.claimant_user_id in alerts if owner else False,
                      "appAdded": bool(st.get("installedAt") or st.get("installSaidAt")), "intern": names.get(r.assigned_to) or None,
                      "selfApplied": r.source == "self", "intro": None, "href": f"/admin/acquisition/cafes/{c.id}"})
    for c in apps:
        owner = users.get(c.owner_id)
        ready = await _ready(db, c, None)
        must, nice = _missing(ready, [])
        group, text = old.where_it_stands(c)
        cards.append({"id": str(c.id), "cafeId": str(c.id), "kind": "application", "group": group, "opens": None, "name": c.name, "area": c.address_line2, "city": c.city,
                      "text": text, "since": _iso(c.created_at), "must": must, "nice": nice, "canPublish": True,
                      "ownerName": owner.full_name if owner else None, "phone": next((g for g in map(of._good_phone, (c.phone_number, owner.phone_number if owner else None)) if g), None),
                      "signedIn": bool(owner), "alertsOn": c.owner_id in alerts, "appAdded": False, "intern": None, "internId": None, "messagedAt": None, "messagedBy": None, "selfApplied": True, "intro": None,
                      "href": f"/admin/cafes/{c.id}/review"})

    by_id, by_name = {k["cafeId"]: k for k in cards}, {(_key(k["name"])): k for k in cards}
    for i in intros:
        intro = {"id": str(i.id), "ownerName": i.owner_name, "phone": i.owner_phone, "note": i.note}
        twin = by_id.get(str(i.cafe_id)) or by_name.get(_key(i.cafe_name))
        if twin:                    # the same café is already on the list: show the introduction there
            twin["intro"] = twin["intro"] or intro
            continue
        cards.append({"id": str(i.id), "cafeId": str(i.cafe_id) if i.cafe_id else None, "kind": "intro", "group": "intro", "name": i.cafe_name, "area": i.area, "city": None,
                      "opens": None, "text": f"A player knows the owner, {i.owner_name}, and shared their number.", "since": _iso(i.created_at), "must": [], "nice": [], "canPublish": False,
                      "ownerName": i.owner_name, "phone": of._good_phone(i.owner_phone) or i.owner_phone, "signedIn": False, "alertsOn": False, "appAdded": False, "intern": None,
                      "internId": None, "messagedAt": None, "messagedBy": None, "selfApplied": False, "intro": intro, "href": f"/admin/acquisition/cafes/{i.cafe_id}" if i.cafe_id else "/admin/leads#owner-intros"})
    cards.sort(key=lambda k: k["since"] or "", reverse=True)
    cards.sort(key=lambda k: GROUPS.index(k["group"]))
    counts = {g: sum(1 for k in cards if k["group"] == g) for g in GROUPS}
    return {"cards": cards, "counts": counts, "needYou": sum(counts[g] for g in NEEDS_YOU)}


async def need_you(db: AsyncSession) -> int:
    """The red count in the menu: the same number the page shows."""
    return (await board(db))["needYou"]


async def _load(db: AsyncSession, cafe_id: UUID) -> tuple[Cafe, Optional[AcquisitionRecord]]:
    cafe = await db.get(Cafe, cafe_id)
    if cafe is None:
        raise NotFoundException(message="We couldn't find that café.", error_code="CAFE_NOT_FOUND")
    rec = (await db.execute(select(AcquisitionRecord).where(AcquisitionRecord.cafe_id == cafe_id))).scalars().first()
    return cafe, rec


def _field(item: str) -> str:
    s = item.lower()
    return "photos" if "photo" in s else "pricing" if "price" in s else "contact" if "number" in s or "name" in s else \
        "profile" if any(w in s for w in ("hour", "maps", "area", "address", "about")) else "inventory"


async def ask(db: AsyncSession, cafe_id: UUID, admin: User, items: list[str], via_intern: bool = False, note: str = "") -> dict:
    """Ask the owner for exactly these things: the form marks each one, the owner gets a push, and we get the WhatsApp text."""
    from app.services import acquisition_review as rev
    cafe, rec = await _load(db, cafe_id)
    items, note = [i.strip()[:300] for i in items if i.strip()], note.strip()[:400]
    if not items and not note:
        raise ValidationException(message="Pick at least one thing to ask for.", error_code="NOTHING_PICKED")
    if rec is None or rec.is_practice or not (rec.review_state in ("submitted", "approved", "changes_requested") or svc.owner_turn_done(rec)):
        raise ValidationException(message="This café isn't waiting for your check.", error_code="NOT_YOUR_TURN")
    await rev.request_changes(db, cafe, rec, admin, [ChangeNote(field=_field(i), message=f"Please add: {i}"[:400]) for i in items]
                              + ([ChangeNote(field=_field(note), message=note)] if note else []))
    # Through the intern: it is only marked as messaged once she sends it.
    link = await (of.create_link(db, cafe, rec, admin) if via_intern else message_owner(db, cafe, rec, admin))
    on = await _alerts(db, [rec.claimant_user_id])
    return {"message": link["message"], "url": link["url"], "phone": _phone_of(cafe, rec), "pushed": rec.claimant_user_id in on}


def still_needed(rec: Optional[AcquisitionRecord]) -> str:
    """Exactly what the founder asked for and the owner hasn't done, in one line."""
    return "; ".join(plain_ask(n["message"]) for n in (of.fix_list(rec) if rec else []) if n.get("message"))


async def nudge_owner(db: AsyncSession, cafe: Cafe, rec: Optional[AcquisitionRecord]) -> dict:
    """Push + bell to the owner naming what is still needed. Once a day per café, whoever taps it, so nobody gets spammed."""
    from app.services.onboarding_notify import tell
    uid = rec.claimant_user_id if rec and rec.claimant_user_id else (cafe.owner_id if cafe.verification_status == VerificationStatus.PENDING and not cafe.is_lead_listing else None)
    if uid is None:
        raise ValidationException(message="This owner hasn't signed in yet, so a notification can't reach them. Use WhatsApp.", error_code="OWNER_NOT_SIGNED_IN")
    if uid not in await _alerts(db, [uid]):
        raise ValidationException(message="This owner hasn't turned on notifications. Use WhatsApp.", error_code="ALERTS_OFF")
    need = still_needed(rec)
    if not need and rec is not None and svc.owner_turn_done(rec):
        raise ValidationException(message="The owner already sent everything. KHEL-O is checking it.", error_code="NOTHING_TO_NUDGE")
    url = (of.owner_link(cafe, rec) if rec else None) or "/owner/dashboard"
    day = svc.utcnow().astimezone(IST).date().isoformat()
    body = f"Still needed: {need}"[:300] + ". Tap to do it." if need else "Your café form isn't finished yet. Tap to carry on where you left off."
    sent = await tell(db, [uid], f"{svc.display(cafe, rec)[0]} is almost on KHEL-O", body, url, f"join-nudge-{cafe.id}-{day}")
    return {"sent": sent > 0}


async def nudge(db: AsyncSession, cafe_id: UUID) -> dict:
    return await nudge_owner(db, *await _load(db, cafe_id))


async def nudge_intern(db: AsyncSession, cafe_id: UUID) -> dict:
    """Tell the café's intern what to do next with this owner, in one line they can act on. Once a day per café."""
    from app.services.onboarding_notify import tell
    cafe, rec = await _load(db, cafe_id)
    if rec is None or not rec.assigned_to:
        raise ValidationException(message="No intern looks after this café.", error_code="NO_INTERN")
    name, group, need = svc.display(cafe, rec)[0], _record_group(rec, cafe), still_needed(rec)
    if group == "send_form":
        title, body = f"Send the form: {name}", "The owner said yes. Send them their details form on WhatsApp."
    elif need:
        title, body = f"Call the owner: {name}", f"Ask them for: {need}"[:300]
    else:
        title, body = f"Call the owner: {name}", "They haven't finished their details form. Help them complete it."
    day = svc.utcnow().astimezone(IST).date().isoformat()
    told = await tell(db, [rec.assigned_to], title, body, f"/intern/owners#{cafe.id}", f"join-intern-{cafe.id}-{group}-{day}")
    return {"sent": told > 0, "text": f"{title}. {body}"}


async def send_new_form(db: AsyncSession, cafe_id: UUID, admin: User) -> dict:
    """Move an old application to the details form, tell the owner (phone alert, or email), and return the WhatsApp text."""
    from app.services.onboarding_notify import tell_owner
    cafe, rec, twin = await old.move(db, cafe_id, admin)
    link = await message_owner(db, cafe, rec, admin)
    await tell_owner(db, rec.claimant_user_id, f"Finish {cafe.name} on KHEL-O", "We have a new, shorter form. What you told us before is already in it. Tap to check it and send it.",
                     of.owner_link(cafe, rec), f"own-newform-{rec.id}")
    return {**link, "twin": twin}
