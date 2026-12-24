"""Did the owner open the link, did they see the request, and old sign-ups moving to the new form."""
import uuid
from datetime import datetime, time, timedelta, timezone

from app.models.cafe import VerificationStatus
from app.models.hardware_tier import HardwareTier
from app.models.user import User, UserRole
from app.models.user_role import UserRoleMapping
from app.services import owner_form as of
from app.services import owner_reminders
from tests.test_acquisition_api import ADM, H, _fresh, _lead, _setup, _ws
from tests.test_owner_form import F, _link, _owner, _submit
from tests.test_owner_loopholes import PS5, _ask, _mine
from tests.test_owner_onboarding import APPLY, _applied_and_sent, _rec


async def _card(async_client, admin, cafe):
    cards = (await async_client.get(f"{ADM}/joining", headers=H(admin, True))).json()["data"]["cards"]
    return next((c for c in cards if c["cafeId"] == str(cafe.id)), None)


async def _opens(db_session, cafe):
    return of.link_opens(await _rec(db_session, cafe.id))


async def test_only_the_owner_opening_the_link_counts(db_session, async_client):
    admin, intern, _, cafes = await _setup(db_session, async_client)
    cafe = cafes[0]
    token = await _link(async_client, cafe, intern)
    for who in (admin, intern):
        assert (await async_client.get(f"{F}/{token}", headers=H(who))).status_code == 200
    o = await _opens(db_session, cafe)
    assert o["sentAt"] and o["count"] == 0 and o["firstAt"] is None
    for _ in range(2):                                            # a refresh is one visit
        await async_client.get(f"{F}/{token}")
    assert (await _opens(db_session, cafe))["count"] == 1
    rec = await _rec(db_session, cafe.id)
    st = of._state(rec)
    of._put_state(rec, {**st, "lastOpenedAt": (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()})
    await db_session.commit()
    await async_client.get(f"{F}/{token}")
    assert (await _opens(db_session, cafe))["count"] == 2


async def test_we_know_if_they_saw_each_request(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await async_client.get(f"{F}/{token}", headers=H(owner))
    await _ask(async_client, admin, cafe, "Please add: Price menu photo")
    card = await _card(async_client, admin, cafe)
    assert card["opens"]["askKnown"] and card["opens"]["askSeenAt"] is None and "hasn't opened it yet" in card["text"]      # the earlier visit doesn't count
    await async_client.get(f"{F}/{token}", headers=H(admin))      # nor does ours
    assert (await _opens(db_session, cafe))["askSeenAt"] is None
    await async_client.get(f"{F}/{token}")
    card = await _card(async_client, admin, cafe)
    assert card["opens"]["askSeenAt"] and "opened it but" in card["text"]
    assert (await _ws(async_client, cafe, admin))["owner"]["opens"]["askSeenAt"]
    await _ask(async_client, admin, cafe, "PS5 price looks too low", field="pricing")
    assert (await _opens(db_session, cafe))["askSeenAt"] is None                                                            # a new request starts again
    await _mine(async_client, owner)                              # the full-screen request inside KHEL-O counts as seeing it
    first = (await _opens(db_session, cafe))["askSeenAt"]
    await _mine(async_client, owner)
    assert first and (await _opens(db_session, cafe))["askSeenAt"] == first


async def test_a_request_from_before_we_kept_count_says_nothing(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    await _ask(async_client, admin, cafe, "Please add: Price menu photo")
    rec = await _rec(db_session, cafe.id)
    of._put_state(rec, {k: v for k, v in of._state(rec).items() if k != "askSeen"})
    await db_session.commit()
    assert (await _opens(db_session, cafe))["askKnown"] is False and owner_reminders._opened(await _rec(db_session, cafe.id)) == ""
    assert "hasn't sent them yet" in (await _card(async_client, admin, cafe))["text"]


async def _old(db_session, name="Zoltrex Arena | Gaming Hub", status=VerificationStatus.CHANGES_REQUESTED, **kw):
    owner = await _owner(db_session)
    owner.role = UserRole.CAFE_OWNER
    db_session.add(UserRoleMapping(id=uuid.uuid4(), user_id=owner.id, role=UserRole.CAFE_OWNER, cafe_id=None))
    f = dict(owner_id=owner.id, is_lead_listing=False, is_active=False, verification_status=status, rejection_reason="Please provide pics", opening_time=time(0), closing_time=time(0),
             amenities=["High-speed Wi-Fi", "Air Conditioned"], supported_games={"playstation": ["GRAND THEFT AUTO VI", "TEKKEN 7"], "pc": ["GTA5"]},
             photos=[{"url": "https://x.example.com/a.webp", "category": "exterior"}])
    cafe = await _lead(db_session, name, **{**f, **kw})
    db_session.add(HardwareTier(id=uuid.uuid4(), cafe_id=cafe.id, name="PlayStation 5", platform="playstation", model="PS5", total_seats=2, app_bookable_seats=2, active_seats_count=2,
                                price_per_hour=160, specs={"console": "PlayStation 5"}, tier_type="gaming"))
    await db_session.commit()
    return owner, cafe


async def test_old_signups_show_on_the_list_and_cannot_get_a_dead_end_link(db_session, async_client):
    admin, intern, _, cafes = await _setup(db_session, async_client)
    owner, cafe = await _old(db_session)
    card = await _card(async_client, admin, cafe)
    assert card["kind"] == "application" and card["group"] == "fixing" and "Please provide pics" in card["text"]
    r = await async_client.post(f"/api/v1/acquisition/cafes/{cafe.id}/owner-form", headers=H(admin, True))
    assert r.status_code == 422 and r.json()["error"]["code"] == "OLD_APPLICATION"
    _, draft = await _old(db_session, "test_cafe", VerificationStatus.DRAFT)
    assert await _card(async_client, admin, draft) is None


async def test_an_old_signup_goes_all_the_way_through_the_new_form(db_session, async_client):
    admin, intern, _, cafes = await _setup(db_session, async_client)
    owner, cafe = await _old(db_session)
    await _lead(db_session, "Zoltrex Arena")
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/new-form", headers=H(admin, True))
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    token = d["url"].rsplit("/", 1)[1]
    assert d["twin"] == "Zoltrex Arena" and "already in it" in d["message"]
    c = await _fresh(db_session, cafe.id)
    holder = await db_session.get(User, c.owner_id)
    assert c.is_lead_listing and not c.is_active and holder.email.endswith("@khel-o.com")
    mine = await _mine(async_client, owner)
    assert mine["phase"] == "filling" and mine["url"].endswith(token)                    # their status page points at the new form
    a = (await async_client.get(f"{F}/{token}")).json()["data"]
    assert a["photosWeHave"] == 1
    a = a["answers"]
    assert [(i["kind"], i["qty"], i["price"]) for i in a["items"]] == [("ps5", 2, 160)]
    assert a["games"] == ["GTA 6", "TEKKEN 7", "GTA V"] and a["open24h"] is True and a["amenities"] == ["High-Speed Wi-Fi", "Air Conditioning"]
    again = await async_client.post(f"{ADM}/cafes/{cafe.id}/new-form", headers=H(admin, True))
    assert again.json()["data"]["url"] == d["url"]                                       # a second tap sends the same link

    r = await _submit(db_session, async_client, token, a, owner=owner)
    assert r.status_code == 200, r.text
    ws = await _ws(async_client, cafe, admin)
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/publish", json={"draftVersion": ws["record"]["draftVersion"], "ownerEmail": owner.email}, headers=H(admin, True))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["handedOver"] is True
    c = await _fresh(db_session, cafe.id)
    assert c.owner_id == owner.id and c.is_active and c.amenities == ["High-Speed Wi-Fi", "Air Conditioning"]
    assert c.opening_time == c.closing_time == time(0)                                   # still open all day
    tiers = (await db_session.execute(HardwareTier.__table__.select().where(HardwareTier.cafe_id == cafe.id, HardwareTier.is_active.is_(True)))).all()
    assert len(tiers) == 1                                                               # the same PS5s, not a second copy


async def test_only_an_open_old_signup_can_be_moved(db_session, async_client):
    admin, intern, _, cafes = await _setup(db_session, async_client)
    _, live = await _old(db_session, "Running Cafe", VerificationStatus.VERIFIED, is_active=True)
    r = await async_client.post(f"{ADM}/cafes/{live.id}/new-form", headers=H(admin, True))
    assert r.status_code == 409 and r.json()["error"]["code"] == "NOT_OLD_APPLICATION"
    _, cafe = await _old(db_session, "Some Old Cafe")
    assert (await async_client.post(f"{ADM}/cafes/{cafe.id}/new-form", headers=H(intern))).status_code == 403


async def test_open_24_hours_survives_until_the_cafe_is_published(db_session, async_client):
    admin, intern, _, cafes = await _setup(db_session, async_client)
    cafe = cafes[0]
    token = await _link(async_client, cafe, intern)
    assert (await _submit(db_session, async_client, token, {**PS5, "open24h": True})).status_code == 200
    ws = await _ws(async_client, cafe, admin)
    assert ws["draft"]["profile"]["open24h"] is True and next(c for c in ws["readiness"]["levels"]["basic"]["checks"] if c["key"] == "hours")["ok"]
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/publish", json={"draftVersion": ws["record"]["draftVersion"], "handOver": False}, headers=H(admin, True))
    assert r.status_code == 200, r.text
    c = await _fresh(db_session, cafe.id)
    assert c.opening_time == c.closing_time == time(0)


async def test_players_see_booking_opens_soon_only_once_the_owner_is_approved(db_session, async_client):
    admin, intern, owner, cafe, token = await _applied_and_sent(db_session, async_client)
    ws = await _ws(async_client, cafe, admin)
    r = await async_client.post(f"{ADM}/cafes/{cafe.id}/publish", json={"draftVersion": ws["record"]["draftVersion"], "ownerEmail": owner.email}, headers=H(admin, True))
    assert r.status_code == 200, r.text
    research = await _lead(db_session, "Just Researched Arena")
    await db_session.commit()

    async def seen(c):
        one = (await async_client.get(f"/api/v1/cafes/{c.id}")).json()["data"]["cafe"]["bookingOpensSoon"]
        rows = (await async_client.get("/api/v1/cafes", params={"limit": 50, "q": c.name})).json()["data"]["items"]
        many = [i["bookingOpensSoon"] for i in rows if i["id"] == str(c.id)]
        assert many in ([], [one])
        return one
    assert await seen(cafe) is True and await seen(research) is False
