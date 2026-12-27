"""Admin sees players on a booking, and everything about a person and the café they asked for."""
from datetime import date, timedelta

from app.models.analytics_event import AnalyticsEvent
from app.models.booking import BookingStatus
from app.models.owner_intro import OwnerIntro
from app.models.user import UserRole
from app.services import behaviour_people as bp
from tests.conftest import auth_headers, create_test_user
from tests.test_account_deletion import _booking, _cafe_with_tier
from tests.test_lead_requests import _body, _lead

DAY = date.today() + timedelta(days=3)


def test_booking_screen_events_say_players_price_and_error():
    meta = {"action": "bk_state", "tier": "PS5 (Bean bags)", "date": "2026-12-30", "time": "16:00:00", "hours": 1, "players": 2, "total": 415, "error": "Slot taken"}
    assert bp.describe("ui_action", meta, "XQZ") == "On the booking screen · XQZ · PS5 (Bean bags) · 2026-12-30 16:00 · 1 hr · 2 players · ₹415 · saw error: Slot taken"
    assert bp.describe("ui_action", {"action": "bk_left"}, None) == "Left the booking screen"
    assert bp.describe("ui_action", {"action": "challenge_popup_shown"}, None) == "Was shown · challenge popup"


async def test_bookings_list_carries_players_and_seats(async_client, db_session):
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    owner = await create_test_user(db_session, role=UserRole.CAFE_OWNER)
    cafe, tier = await _cafe_with_tier(db_session, owner)
    gamer = await create_test_user(db_session, full_name="Two Seater")
    b = _booking(gamer, cafe, tier, DAY, BookingStatus.CONFIRMED)
    b.seats_count, b.players_count, b.game = 2, 2, "FC 26"
    db_session.add(b)
    await db_session.commit()
    r = await async_client.get(f"/api/v1/admin/bookings?gamerId={gamer.id}", headers=auth_headers(admin, is_admin=True))
    assert r.status_code == 200, r.text
    row = r.json()["data"]["items"][0]
    assert (row["seatsCount"], row["playersCount"], row["isRoom"], row["game"]) == (2, 2, False, "FC 26")
    assert row["gamerId"] == str(gamer.id)


async def test_person_page_and_lead_desk_show_the_person_and_the_owner(async_client, db_session):
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    owner = await create_test_user(db_session, role=UserRole.CAFE_OWNER, full_name="Live Owner")
    owner.phone_number = "+919811111111"
    live, tier = await _cafe_with_tier(db_session, owner)
    lead = await _lead(db_session, "LXG", lead_instagram="lxg.gaming")
    gamer = await create_test_user(db_session, full_name="Asking Asha")
    db_session.add(OwnerIntro(cafe_id=lead.id, cafe_name="LXG", owner_name="Ravi", owner_phone="+919822222222", relation="regular",
                              owner_consent=True, submitted_by_user_id=gamer.id))
    paid, dead = _booking(gamer, live, tier, DAY, BookingStatus.CONFIRMED), _booking(gamer, live, tier, DAY, BookingStatus.FAILED)
    paid.seats_count = paid.players_count = 2
    db_session.add_all([paid, dead])
    for _ in range(3):
        db_session.add(AnalyticsEvent(session_id="s1", user_id=gamer.id, event_type="slot_selected", event_metadata={"time": "18:00", "date": str(DAY)}))
    await db_session.commit()
    made = await async_client.post("/api/v1/lead-requests", json=_body(lead), headers=auth_headers(gamer))
    assert made.status_code == 201, made.text
    h = auth_headers(admin, is_admin=True)

    d = (await async_client.get(f"/api/v1/admin/behaviour/users/{gamer.id}/timeline", headers=h)).json()["data"]
    assert d["facts"]["paidBookings"] == 1 and d["facts"]["spent"] == 100.0 and d["facts"]["requests"] == 1
    assert len(d["bookings"]) == 2 and {b["players"] for b in d["bookings"]} == {1, 2}
    ask = d["requests"][0]
    assert ask["kind"] == "not_joined" and ask["seats"] == 2 and ask["phone"].endswith("9876500001") and ask["game"] == "Valorant"
    assert ask["cafe"]["joined"] is False and ask["cafe"]["ownerName"] is None and ask["cafe"]["phone"] == "+919876543210"
    assert ask["cafe"]["intros"][0]["ownerPhone"] == "+919822222222" and ask["cafe"]["instagram"] == "lxg.gaming"
    assert [e["times"] for e in d["events"] if e["type"] == "slot_selected"] == [3]

    desk = (await async_client.get("/api/v1/admin/lead-desk", headers=h)).json()["data"]
    row = next(x for x in desk["items"] if x["id"] == str(lead.id))
    w = row["waiting"][0]
    assert w["playerId"] == str(gamer.id) and w["email"] == gamer.email and w["facts"]["paidBookings"] == 1
    assert row["intros"][0]["ownerName"] == "Ravi"

    o = (await async_client.get(f"/api/v1/admin/behaviour/users/{owner.id}/timeline", headers=h)).json()["data"]
    assert o["ownsCafes"][0]["ownerName"] == "Live Owner" and o["ownsCafes"][0]["ownerPhone"] == "+919811111111"
    # The player's own view of a request never carries any of this.
    mine = (await async_client.get("/api/v1/lead-requests/mine", headers=auth_headers(gamer))).json()["data"][0]
    assert "player" not in mine and "cafeContact" not in mine


async def test_a_paid_booking_is_not_also_shown_as_left_without_paying(db_session):
    from datetime import datetime, timezone
    owner = await create_test_user(db_session, role=UserRole.CAFE_OWNER)
    cafe, tier = await _cafe_with_tier(db_session, owner)
    gamer = await create_test_user(db_session)
    now = datetime.now(timezone.utc)
    b = _booking(gamer, cafe, tier, DAY, BookingStatus.CONFIRMED)
    b.created_at = now - timedelta(minutes=10)
    db_session.add(b)

    def ev(mins, t, **meta):
        db_session.add(AnalyticsEvent(session_id="s2", user_id=gamer.id, cafe_id=cafe.id, event_type=t, event_metadata=meta, created_at=now - timedelta(minutes=mins)))
    ev(13, "booking_abandoned", step="payment")                                    # a real earlier attempt stays
    ev(9, "booking_abandoned", step="payment")                                     # around the paid one: false
    ev(9, "ui_action", action="bk_state", players=2, blocked="full_at_this_time")  # full because of their own booking
    ev(40, "ui_action", action="bk_state", players=1, blocked="full_at_this_time")
    await db_session.commit()
    texts = [e["text"] for e in (await bp.timeline(db_session, gamer.id))["events"]]
    assert sum(t.startswith("Left without paying") for t in texts) == 1
    assert sorted("screen said: full at this time" in t for t in texts if t.startswith("On the booking")) == [False, True]
