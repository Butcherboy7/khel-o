"""Team challenges (Valorant 3v3): paid team/solo entry, slot holds, invites,
waitlist, refunds, check-in by player, and the draw with match times."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select, update

from app.config import settings
from app.models.challenge import Challenge, ChallengeMatch, ChallengePayment
from app.services import challenge_teams as teams
from tests.conftest import auth_headers
from tests.test_challenges import _challenge, _player

IST = timezone(timedelta(hours=5, minutes=30))


@pytest.fixture(autouse=True)
def _mock_payments(monkeypatch):
    monkeypatch.setattr(settings, "ENABLE_SANDBOX_MOCK_PAYMENTS", True)
    # No network: every order is a mock order.
    monkeypatch.setattr("app.services.drop_service._rzp_post", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("offline")))
    monkeypatch.setattr("app.services.notification_service.NotificationService._send_resend_email",
                        lambda *a, **k: _async_true())


async def _async_true():
    return True


async def _team_challenge(async_client, db_session, max_teams=2, **team):
    ch, admin = await _challenge(async_client, db_session, capacity=16, title="KHELO Valorant 3v3 Challenge", game="Valorant")
    row = (await db_session.execute(select(Challenge).where(Challenge.id == uuid.UUID(ch["id"])))).scalar_one()
    row.plan_config = {"team": {"maxTeams": max_teams, "minTeams": 1, "priceTeam": 750, "priceSolo": 300, **team}}
    await db_session.commit()
    return ch, admin


_n = 0
_names = __import__("itertools").count(1000 + int(uuid.uuid4().int % 5000))  # digits only: random letters can spell a filtered word


def _person(**over):
    global _n
    _n += 1
    body = {"fullName": f"Player {_n}", "phone": f"98765{_n:05d}", "riotId": f"Gamer{_n}#KH{_n % 10}1",
            "rank": "Gold", "instagram": f"gamer_{_n}", "college": "JNTU"}
    body.update(over)
    return body


def _entry(kind="team", **over):
    body = {"kind": kind, "teamName": f"Squad {next(_names):04d}" if kind == "team" else None,
            "player": _person(), "taps": {"community": True, "instaKhelo": True, "instaVenue": True}, "agreed": True}
    body.update(over)
    return body


async def _pay(async_client, slug, user, body):
    res = await async_client.post(f"/api/v1/challenges/{slug}/team/pay", json=body, headers=auth_headers(user))
    return res


async def _verify(async_client, slug, user, order_id, ok=True):
    return await async_client.post(f"/api/v1/challenges/{slug}/team/verify", json={
        "razorpayOrderId": order_id, "razorpayPaymentId": f"pay_mock_{uuid.uuid4().hex[:8]}",
        "razorpaySignature": "mock_signature_valid" if ok else "mock_signature_INVALID",
    }, headers=auth_headers(user))


async def _paid_team(async_client, db_session, slug, **over):
    cap = await _player(db_session, "Captain")
    res = await _pay(async_client, slug, cap, _entry(**over))
    assert res.status_code == 200, res.text
    res = await _verify(async_client, slug, cap, res.json()["data"]["orderId"])
    assert res.status_code == 200, res.text
    return cap, res.json()["data"]


@pytest.mark.asyncio
async def test_team_pays_and_gets_invite_qr_and_counts(async_client, db_session):
    ch, _ = await _team_challenge(async_client, db_session)
    pub = (await async_client.get(f"/api/v1/challenges/{ch['slug']}")).json()["data"]
    assert pub["team"]["spotsLeft"] == 2 and pub["team"]["priceTeam"] == 750

    cap, me = await _paid_team(async_client, db_session, ch["slug"])
    assert me["team"]["status"] == "confirmed" and me["team"]["players"] == 1
    assert me["team"]["inviteUrl"].endswith(f"/invite/{me['team']['inviteUrl'].rsplit('/', 1)[1]}")
    assert me["player"]["qr"].startswith("data:image/png")
    assert me["player"]["tappedCommunity"] is True
    assert me["payment"]["amount"] == 780  # 750 entry + 4% platform fee

    pub = (await async_client.get(f"/api/v1/challenges/{ch['slug']}")).json()["data"]
    assert (pub["team"]["teams"], pub["team"]["spotsLeft"]) == (1, 1)


@pytest.mark.asyncio
async def test_bad_signature_takes_nothing(async_client, db_session):
    ch, _ = await _team_challenge(async_client, db_session)
    cap = await _player(db_session)
    order = (await _pay(async_client, ch["slug"], cap, _entry())).json()["data"]["orderId"]
    res = await _verify(async_client, ch["slug"], cap, order, ok=False)
    assert res.status_code == 400
    me = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/team/me", headers=auth_headers(cap))).json()["data"]
    assert me["player"] is None


@pytest.mark.asyncio
async def test_last_slot_is_held_for_whoever_started_paying(async_client, db_session):
    ch, _ = await _team_challenge(async_client, db_session, max_teams=1)
    a, b = await _player(db_session, "A"), await _player(db_session, "B")
    res_a = await _pay(async_client, ch["slug"], a, _entry())
    assert res_a.status_code == 200
    # B can't take the held slot.
    res_b = await _pay(async_client, ch["slug"], b, _entry())
    assert res_b.status_code == 409 and res_b.json()["error"]["code"] == "FULL"
    # A taps Pay again: same order back, not a second hold.
    again = await _pay(async_client, ch["slug"], a, _entry())
    assert again.json()["data"]["orderId"] == res_a.json()["data"]["orderId"]


@pytest.mark.asyncio
async def test_late_payment_after_hold_ran_out_and_slot_gone_is_refunded(async_client, db_session):
    ch, _ = await _team_challenge(async_client, db_session, max_teams=1)
    a, b = await _player(db_session, "A"), await _player(db_session, "B")
    order_a = (await _pay(async_client, ch["slug"], a, _entry())).json()["data"]["orderId"]
    # A's hold runs out; B takes and pays for the only slot.
    await db_session.execute(update(ChallengePayment).where(ChallengePayment.razorpay_order_id == order_a)
                             .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
    await db_session.commit()
    order_b = (await _pay(async_client, ch["slug"], b, _entry())).json()["data"]["orderId"]
    assert (await _verify(async_client, ch["slug"], b, order_b)).status_code == 200
    # A's money still arrives: refunded, not a 2nd team in a 1-team challenge.
    res = await _verify(async_client, ch["slug"], a, order_a)
    assert res.status_code == 409 and res.json()["error"]["code"] == "FULL_REFUNDED"
    pay = (await db_session.execute(select(ChallengePayment).where(ChallengePayment.razorpay_order_id == order_a)
                                    .execution_options(populate_existing=True))).scalar_one()
    assert pay.status == "refunded" and pay.refund_id.startswith("rfnd_mock_")


@pytest.mark.asyncio
async def test_teammates_join_with_the_link_without_paying(async_client, db_session):
    ch, _ = await _team_challenge(async_client, db_session)
    cap, me = await _paid_team(async_client, db_session, ch["slug"])
    code = me["team"]["inviteUrl"].rsplit("/", 1)[1]
    for i in range(2):
        mate = await _player(db_session, f"Mate {i}")
        info = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/team/invite/{code}", headers=auth_headers(mate))).json()["data"]
        assert info["players"] == 1 + i and not info["mainFull"]
        res = await async_client.post(f"/api/v1/challenges/{ch['slug']}/team/invite/{code}", json={
            "player": _person(), "agreed": True, "taps": {"community": True}}, headers=auth_headers(mate))
        assert res.status_code == 200, res.text
    late = await _player(db_session, "Fourth")
    res = await async_client.post(f"/api/v1/challenges/{ch['slug']}/team/invite/{code}", json={
        "player": _person(), "agreed": True}, headers=auth_headers(late))
    assert res.status_code == 409 and res.json()["error"]["code"] == "TEAM_FULL"
    # ...but the one substitute spot is still open.
    res = await async_client.post(f"/api/v1/challenges/{ch['slug']}/team/invite/{code}", json={
        "player": _person(), "agreed": True, "asSub": True}, headers=auth_headers(late))
    assert res.status_code == 200
    me = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/team/me", headers=auth_headers(cap))).json()["data"]
    assert (me["team"]["players"], me["team"]["subs"]) == (3, 1)


@pytest.mark.asyncio
async def test_captain_types_teammates_in_only_after_signups_close(async_client, db_session):
    ch, _ = await _team_challenge(async_client, db_session, teammatesBy="2099-01-01T00:00:00+00:00")
    cap, _ = await _paid_team(async_client, db_session, ch["slug"])
    url = f"/api/v1/challenges/{ch['slug']}/team/me/teammates"
    friend = {"fullName": "Friend One", "phone": "9123456780", "riotId": "Friend#ONE"}
    res = await async_client.post(url, json={"player": friend}, headers=auth_headers(cap))
    assert res.status_code == 409 and res.json()["error"]["code"] == "TOO_EARLY"
    from app.models.challenge import Challenge
    from sqlalchemy import select
    row = (await db_session.execute(select(Challenge).where(Challenge.slug == ch["slug"]))).scalar_one()
    row.plan_config = {**row.plan_config, "team": {**row.plan_config["team"], "teammatesBy": "2000-01-01T00:00:00+00:00"}}
    await db_session.commit()
    # No rank or Instagram needed when the captain types it.
    res = await async_client.post(url, json={"player": friend}, headers=auth_headers(cap))
    assert res.status_code == 200, res.text
    assert res.json()["data"]["team"]["players"] == 2


@pytest.mark.asyncio
async def test_same_riot_id_cant_be_in_two_teams(async_client, db_session):
    ch, _ = await _team_challenge(async_client, db_session)
    await _paid_team(async_client, db_session, ch["slug"], player=_person(riotId="Same#ID1"))
    other = await _player(db_session)
    res = await _pay(async_client, ch["slug"], other, _entry(player=_person(riotId="same#id1")))
    assert res.status_code == 409 and res.json()["error"]["code"] == "RIOT_ID_TAKEN"


@pytest.mark.asyncio
async def test_full_challenge_takes_waitlist_for_free(async_client, db_session):
    ch, _ = await _team_challenge(async_client, db_session, max_teams=1)
    await _paid_team(async_client, db_session, ch["slug"])
    late = await _player(db_session)
    assert (await _pay(async_client, ch["slug"], late, _entry())).status_code == 409
    res = await async_client.post(f"/api/v1/challenges/{ch['slug']}/team/waitlist", json=_entry(), headers=auth_headers(late))
    assert res.status_code == 200, res.text
    assert res.json()["data"]["team"]["status"] == "waitlist"
    pub = (await async_client.get(f"/api/v1/challenges/{ch['slug']}")).json()["data"]
    assert pub["team"]["waitlistTeams"] == 1 and pub["team"]["spotsLeft"] == 0


@pytest.mark.asyncio
async def test_solo_pays_and_admin_groups_three_into_a_team_then_refunds_one(async_client, db_session):
    ch, admin = await _team_challenge(async_client, db_session)
    solos = []
    for i in range(4):
        u = await _player(db_session, f"Solo {i}")
        res = await _pay(async_client, ch["slug"], u, _entry("solo", player=_person(playStyle="support")))
        assert res.status_code == 200
        assert (await _verify(async_client, ch["slug"], u, res.json()["data"]["orderId"])).status_code == 200
        solos.append(u)
    h = auth_headers(admin, is_admin=True)
    desk = (await async_client.get(f"/api/v1/admin/challenges/{ch['id']}/teams", headers=h)).json()["data"]
    assert len(desk["solos"]) == 4 and desk["stats"]["solosWaiting"] == 4
    ids = [s["id"] for s in desk["solos"][:3]]
    res = await async_client.post(f"/api/v1/admin/challenges/{ch['id']}/teams/solo-team", json={"playerIds": ids}, headers=h)
    assert res.status_code == 200, res.text
    desk = res.json()["data"]
    assert desk["teams"][0]["name"] == "Solo Squad 1" and desk["teams"][0]["players"] == 3
    left = desk["solos"][0]["id"]
    res = await async_client.post(f"/api/v1/admin/challenges/{ch['id']}/teams/players/{left}/refund", json={"reason": "No team"}, headers=h)
    assert res.status_code == 200, res.text
    assert res.json()["data"]["solos"][0]["refunded"] is True


@pytest.mark.asyncio
async def test_draw_sets_times_and_lobbies_from_the_schedule(async_client, db_session):
    ch, admin = await _team_challenge(async_client, db_session, max_teams=16)
    for _ in range(11):
        await _paid_team(async_client, db_session, ch["slug"])
    h = auth_headers(admin, is_admin=True)
    res = await async_client.post(f"/api/v1/admin/challenges/{ch['id']}/teams/draw", json={"earlyOk": True}, headers=h)
    assert res.status_code == 200, res.text
    rows = (await db_session.execute(select(ChallengeMatch).where(ChallengeMatch.challenge_id == uuid.UUID(ch["id"]))
                                     .execution_options(populate_existing=True))).scalars().all()
    row = (await db_session.execute(select(Challenge).where(Challenge.id == uuid.UUID(ch["id"]))
                                    .execution_options(populate_existing=True))).scalar_one()
    start = teams._aware(row.starts_at)  # same reading of the stored time as the schedule

    def at(r, p):
        m = next(x for x in rows if x.round == r and x.position == p)
        return None if m.starts_at is None else (teams._aware(m.starts_at) - start, m.lobby)

    # 11 teams in 16 slots: 5 byes. Byes take no lobby time, so the 3 real round-1 matches use
    # both lobbies: 12:00 A+B, 12:20 A. QF 12:40 A+B, 13:00 A+B. SF 13:20 A+B. Final 14:10.
    assert sum(1 for m in rows if m.bye) == 5
    r1 = sorted((teams._aware(m.starts_at) - start, m.lobby) for m in rows if m.round == 0 and not m.bye)
    assert r1 == [(timedelta(0), "A"), (timedelta(0), "B"), (timedelta(minutes=20), "A")]
    assert all(m.starts_at is None and m.lobby is None for m in rows if m.bye)
    assert at(1, 0) == (timedelta(minutes=40), "A") and at(1, 3) == (timedelta(minutes=60), "B")
    # 20 minutes of rest, then the SF (one Standard game, 55 min), 20 more, then the final.
    assert at(2, 0) == (timedelta(minutes=100), "A") and at(2, 1) == (timedelta(minutes=100), "B")
    assert at(3, 0) == (timedelta(minutes=175), "A")
    bk = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/bracket")).json()["data"]
    semi = bk["rounds"][2]["matches"][0]
    assert semi["bestOf"] == 1 and semi["lobby"] == "A"
    assert bk["rounds"][0]["matches"][0]["bestOf"] == 1


@pytest.mark.asyncio
async def test_results_move_winners_on_with_round_scores(async_client, db_session):
    ch, admin = await _team_challenge(async_client, db_session, max_teams=4)
    for _ in range(4):
        await _paid_team(async_client, db_session, ch["slug"])
    h = auth_headers(admin, is_admin=True)
    assert (await async_client.post(f"/api/v1/admin/challenges/{ch['id']}/teams/draw", json={"earlyOk": True}, headers=h)).status_code == 200
    bk = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/bracket")).json()["data"]
    # 4 teams: semis + final are one Standard game each: first to 13, overtime from 12-12.
    sf = bk["rounds"][0]["matches"][0]
    url = f"/api/v1/admin/challenges/{ch['id']}/teams/matches/{sf['id']}/result"
    for bad_games in ([{"a": 10, "b": 7}], [{"a": 13, "b": 12}], [{"a": 15, "b": 12}], [{"a": 13, "b": 7}, {"a": 13, "b": 5}]):
        bad = await async_client.post(url, json={"winner": "a", "games": bad_games}, headers=h)
        assert bad.status_code == 400, bad_games
    wrong_winner = await async_client.post(url, json={"winner": "b", "games": [{"a": 14, "b": 12}]}, headers=h)
    assert wrong_winner.status_code == 400
    ok = await async_client.post(url, json={"winner": "a", "games": [{"a": 14, "b": 12}]}, headers=h)
    assert ok.status_code == 200, ok.text
    bk = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/bracket")).json()["data"]
    final = bk["rounds"][1]["matches"][0]
    assert final["a"]["name"] == sf["a"]["name"]
    assert bk["rounds"][0]["matches"][0]["games"][0] == {"a": 14, "b": 12}


def test_input_checks():
    assert teams.clean_riot(" Uzair # KHL1 ") == ("Uzair#KHL1", "uzair#khl1")
    for bad in ("Uz#KHL1", "Uzair#K1", "UzairKHL1", "Uzair#KHL1234"):
        with pytest.raises(teams.TeamError):
            teams.clean_riot(bad)
    assert teams.clean_insta("@khelo.journey") == "khelo.journey"
    assert teams.clean_insta("https://www.instagram.com/xqz_hyd/") == "xqz_hyd"
    assert teams.clean_phone("98765 43210") == "+919876543210"
    with pytest.raises(teams.TeamError):
        teams.clean_team_name("ab")
    with pytest.raises(teams.TeamError):
        teams.clean_team_name("Team Chutiya")
    assert teams.clean_team_name("  Night   Owls ") == "Night Owls"


@pytest.mark.asyncio
async def test_admin_links_count_opened_tapped_and_paid_per_link(async_client, db_session):
    from app.models.analytics_event import AnalyticsEvent

    ch, admin = await _team_challenge(async_client, db_session)
    cap, _ = await _paid_team(async_client, db_session, ch["slug"])

    def ev(sid, action, user=None, camp="valorant-whatsapp", **extra):
        return AnalyticsEvent(session_id=sid, user_id=user, event_type="ui_action", event_metadata={
            "action": action, "challenge": ch["slug"], "utm": {"s": "whatsapp", "c": camp}, **extra})

    db_session.add_all([
        ev("s1", "challenge_page_view"), ev("s1", "challenge_signup_started"),
        ev("s2", "challenge_page_view"),
        ev("s3", "challenge_page_view", camp=None), ev("s3", "challenge_signup_started", user=cap.id, camp=None),
        ev("s4", "challenge_page_view", internal=True),  # our own device: left out
    ])
    await db_session.commit()
    h = auth_headers(admin, is_admin=True)
    links = (await async_client.get(f"/api/v1/admin/challenges/{ch['id']}/links", headers=h)).json()["data"]["links"]
    by = {r["link"]: r for r in links}
    assert by["valorant-whatsapp"] == {"link": "valorant-whatsapp", "opened": 2, "tapped": 1, "paid": 0}
    assert by["whatsapp"] == {"link": "whatsapp", "opened": 1, "tapped": 1, "paid": 1}
    assert "direct" not in by


@pytest.mark.asyncio
async def test_draw_by_hand_places_teams_where_the_admin_says(async_client, db_session):
    ch, admin = await _team_challenge(async_client, db_session, max_teams=8)
    for _ in range(3):
        await _paid_team(async_client, db_session, ch["slug"])
    h = auth_headers(admin, is_admin=True)
    base = f"/api/v1/admin/challenges/{ch['id']}/teams"
    desk = (await async_client.get(base, headers=h)).json()["data"]
    ids = [t["id"] for t in desk["teams"]]
    assert len(ids) == 3
    # 3 teams need 4 spots: pair 1 = team 3 vs team 1, pair 2 = team 2 gets a bye.
    slots = [ids[2], ids[0], ids[1], None]
    assert (await async_client.post(f"{base}/draw", json={"earlyOk": True, "slots": slots}, headers=h)).status_code == 200
    bk = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/bracket")).json()["data"]
    m0, m1 = bk["rounds"][0]["matches"]
    assert (m0["a"]["entryId"], m0["b"]["entryId"]) == (ids[2], ids[0]) and not m0["bye"]
    assert m1["bye"] is True and m1["a"]["entryId"] == ids[1]
    assert bk["rounds"][1]["matches"][0]["b"]["entryId"] == ids[1]  # the bye team already waits in the final
    # Wrong arrangements are refused: a team twice, a team missing, two empty spots in one pair.
    for bad in ([ids[0], ids[0], ids[1], None], [ids[0], ids[1], None, None], [ids[0], ids[1]]):
        res = await async_client.post(f"{base}/draw", json={"redo": True, "earlyOk": True, "slots": bad}, headers=h)
        assert res.status_code == 400, bad
    # Rearranging before any result is allowed.
    again = await async_client.post(f"{base}/draw", json={"redo": True, "earlyOk": True, "slots": [None, ids[0], ids[1], ids[2]]}, headers=h)
    assert again.status_code == 200, again.text


def test_follow_up_letters_use_safe_words_and_real_links():
    from app.services import valorant_sequence as vs

    for kind in vs.KINDS:
        for captain, has_sub in ((True, False), (True, True), (False, True)):
            subject, body, text = vs.render(kind, vs.Target(None, "a@b.in", "Asha", captain=captain, has_sub=has_sub, stage="pay"))
            blob = f"{subject} {body} {text}".lower()
            for banned in ("ticket", "prize", "winner", "offline", "upi", "tournament", "refund"):
                assert banned not in blob, (kind, banned)
            assert "asha" in blob and "valorant-" in blob  # personal, tracked link
            assert "stop" in text  # a way out
    fmt = vs.render("format", vs.Target(None, "a@b.in", "Asha", captain=True, has_sub=False))[2]
    assert "Add a substitute" in fmt and "+1 friend" in fmt and "GTA 6" in fmt and "coin toss" in fmt
    assert "first team to win 13 rounds" in fmt.lower()


@pytest.mark.asyncio
async def test_interest_after_signups_close_is_saved_but_never_counted(async_client, db_session):
    ch, admin = await _team_challenge(async_client, db_session, max_teams=1, registrationClosesAt=(datetime.now(timezone.utc) + timedelta(days=1)).isoformat())
    late = await _player(db_session)
    url = f"/api/v1/challenges/{ch['slug']}/team/interest"
    # While sign-ups are open the waitlist is the way in.
    res = await async_client.post(url, json=_entry("solo"), headers=auth_headers(late))
    assert res.status_code == 409 and res.json()["error"]["code"] == "STILL_OPEN"
    row = (await db_session.execute(select(Challenge).where(Challenge.id == uuid.UUID(ch["id"])))).scalar_one()
    row.plan_config = {"team": {**row.plan_config["team"], "registrationClosesAt": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()}}
    await db_session.commit()
    body = _entry("solo", teamName="Night Owls")
    res = await async_client.post(url, json=body, headers=auth_headers(late))
    assert res.status_code == 200, res.text
    assert (await async_client.post(url, json=body, headers=auth_headers(late))).status_code == 200  # saving twice is fine
    desk = (await async_client.get(f"/api/v1/admin/challenges/{ch['id']}/teams", headers=auth_headers(admin))).json()["data"]
    assert len(desk["interested"]) == 1 and desk["interested"][0]["team"] == "Night Owls"
    assert desk["solos"] == [] and desk["stats"]["solosWaiting"] == 0 and desk["stats"]["players"] == 0
    me = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/team/me", headers=auth_headers(late))).json()["data"]
    assert me["player"]["status"] == "interest"


@pytest.mark.asyncio
async def test_solo_team_player_link_shows_teammates_numbers_without_login(async_client, db_session):
    ch, admin = await _team_challenge(async_client, db_session)
    for i in range(3):
        u = await _player(db_session, f"Mate {i}")
        res = await _pay(async_client, ch["slug"], u, _entry("solo", player=_person(playStyle="support")))
        assert (await _verify(async_client, ch["slug"], u, res.json()["data"]["orderId"])).status_code == 200
    h = auth_headers(admin, is_admin=True)
    desk = (await async_client.get(f"/api/v1/admin/challenges/{ch['id']}/teams", headers=h)).json()["data"]
    ids = [s["id"] for s in desk["solos"]]
    desk = (await async_client.post(f"/api/v1/admin/challenges/{ch['id']}/teams/solo-team", json={"playerIds": ids}, headers=h)).json()["data"]
    members = desk["teams"][0]["members"]
    assert all(m["teamLink"].startswith("http") and "/team/" in m["teamLink"] for m in members)
    token = members[0]["teamLink"].rsplit("/", 1)[1]
    res = await async_client.get(f"/api/v1/challenges/{ch['slug']}/team/mates/{token}")  # no login
    assert res.status_code == 200, res.text
    data = res.json()["data"]
    assert len(data["members"]) == 3 and all(m["phone"].endswith("98765" + m["phone"][-5:]) for m in data["members"])
    assert (await async_client.get(f"/api/v1/challenges/{ch['slug']}/team/mates/nope")).status_code == 404


# ── Open #2: opens date, BO3 final, fixed two-day times, peak rank ─────────


@pytest.mark.asyncio
async def test_signups_are_refused_before_the_opening_time_and_say_when_they_open(async_client, db_session):
    soon = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    ch, _ = await _team_challenge(async_client, db_session, registrationOpensAt=soon)
    pub = (await async_client.get(f"/api/v1/challenges/{ch['slug']}")).json()["data"]["team"]
    assert pub["notOpenYet"] is True and pub["signupsOpen"] is False and pub["registrationOpensAt"]
    user = await _player(db_session)
    res = await _pay(async_client, ch["slug"], user, _entry())
    assert res.status_code >= 400
    # Once the time has passed it is a normal open challenge.
    row = (await db_session.execute(select(Challenge).where(Challenge.id == uuid.UUID(ch["id"])))).scalar_one()
    row.plan_config = {"team": {**row.plan_config["team"], "registrationOpensAt": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()}}
    await db_session.commit()
    pub = (await async_client.get(f"/api/v1/challenges/{ch['slug']}")).json()["data"]["team"]
    assert pub["notOpenYet"] is False and pub["signupsOpen"] is True


@pytest.mark.asyncio
async def test_only_the_grand_final_is_a_best_of_3_and_match_times_follow_the_two_day_plan(async_client, db_session):
    def at(day, h, mm, lobby):
        return {"t": datetime(2027, 1, day, h, mm, tzinfo=IST).isoformat(), "lobby": lobby}

    plan = {
        "4": [at(2, 11, 0, "A"), at(2, 11, 0, "B"), at(2, 11, 55, "A"), at(2, 11, 55, "B"), at(2, 12, 50, "A"), at(2, 12, 50, "B"), at(2, 13, 45, "A"), at(2, 13, 45, "B")],
        "3": [at(2, 14, 40, "A"), at(2, 14, 40, "B"), at(2, 15, 35, "A"), at(2, 15, 35, "B")],
        "2": [at(3, 11, 0, "A"), at(3, 11, 55, "A")],
        "1": [at(3, 13, 5, "A")],
    }
    ch, admin = await _team_challenge(async_client, db_session, max_teams=16, finalBestOf=3, lateRoundsLeft=0, gameTo=13, matchPlan=plan)
    for _ in range(16):
        await _paid_team(async_client, db_session, ch["slug"])
    h = auth_headers(admin, is_admin=True)
    res = await async_client.post(f"/api/v1/admin/challenges/{ch['id']}/teams/draw", json={"earlyOk": True}, headers=h)
    assert res.status_code == 200, res.text
    bk = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/bracket")).json()["data"]
    assert [len(r["matches"]) for r in bk["rounds"]] == [8, 4, 2, 1]
    assert [r["matches"][0]["bestOf"] for r in bk["rounds"]] == [1, 1, 1, 3]
    rows = (await db_session.execute(select(ChallengeMatch).where(ChallengeMatch.challenge_id == uuid.UUID(ch["id"]))
                                     .execution_options(populate_existing=True))).scalars().all()

    def when(r, p):
        m = next(x for x in rows if x.round == r and x.position == p)
        t = m.starts_at  # the test database keeps the clock time without its zone; Postgres keeps both
        wall = t if t.tzinfo is None else t.astimezone(IST)
        return wall.strftime("%d %H:%M"), m.lobby

    assert when(0, 0) == ("02 11:00", "A") and when(0, 1) == ("02 11:00", "B") and when(0, 7) == ("02 13:45", "B")
    assert when(1, 0) == ("02 14:40", "A") and when(1, 3) == ("02 15:35", "B")
    assert when(2, 0) == ("03 11:00", "A") and when(2, 1) == ("03 11:55", "A")
    assert when(3, 0) == ("03 13:05", "A")


def test_peak_rank_is_checked_and_kept():
    p = teams.clean_player({"fullName": "Asha Rao", "phone": "9876543210", "riotId": "Asha#KH1", "rank": "Gold", "peakRank": "Diamond"})
    assert p["rank"] == "Gold" and p["peak_rank"] == "Diamond"
    assert teams.clean_player({"fullName": "Asha Rao", "phone": "9876543210", "riotId": "Asha#KH1", "rank": "Gold"})["peak_rank"] is None
    with pytest.raises(teams.TeamError):
        teams.clean_player({"fullName": "Asha Rao", "phone": "9876543210", "riotId": "Asha#KH1", "rank": "Gold", "peakRank": "Champion"})


@pytest.mark.asyncio
async def test_returning_player_gets_last_details_only_their_own(async_client, db_session):
    """Signed up for an earlier challenge (here: the waitlist of a full one) -> the next one's form fills itself."""
    old, _ = await _team_challenge(async_client, db_session, max_teams=0)
    new, _ = await _team_challenge(async_client, db_session)
    back = await _player(db_session, "Back Again")
    person = _person(fullName="Back Again", riotId="Returner#KH77", rank="Diamond", instagram="back_again")
    res = await async_client.post(f"/api/v1/challenges/{old['slug']}/team/waitlist", json=_entry(player=person), headers=auth_headers(back))
    assert res.status_code in (200, 201), res.text
    got = (await async_client.get(f"/api/v1/challenges/{new['slug']}/team/me/last-details", headers=auth_headers(back))).json()["data"]
    assert got["riotId"] == "Returner#KH77" and got["rank"] == "Diamond" and got["instagram"] == "back_again"
    # Someone new gets nothing, and the same challenge never answers for itself.
    stranger = await _player(db_session, "New Person")
    assert (await async_client.get(f"/api/v1/challenges/{new['slug']}/team/me/last-details", headers=auth_headers(stranger))).json()["data"] is None
    assert (await async_client.get(f"/api/v1/challenges/{old['slug']}/team/me/last-details", headers=auth_headers(back))).json()["data"] is None
    assert (await async_client.get(f"/api/v1/challenges/{new['slug']}/team/me/last-details")).status_code == 401


def test_about_answers_are_cleaned_never_rejected():
    assert teams.clean_about({"heard": "instagram", "recommend": "yes", "help": ["spread", "hack", "spread"]}) == {
        "heard": "instagram", "recommend": "yes", "help": ["spread"]}
    assert teams.clean_about({"heard": "<script>", "recommend": 10, "help": "volunteer"}) is None
    assert teams.clean_about(None) is None


@pytest.mark.asyncio
async def test_signup_activity_pings_admins_once_and_never_for_players_in(async_client, db_session):
    from app.models.notification import Notification
    ch, admin = await _team_challenge(async_client, db_session)
    p = await _player(db_session, "Half Way")
    url = f"/api/v1/challenges/{ch['slug']}/team/signup-activity"
    for _ in range(2):
        assert (await async_client.post(url, json={"stage": "started", "kind": "solo", "phone": "9876500999"}, headers=auth_headers(p))).status_code == 200
    rows = (await db_session.execute(select(Notification).where(Notification.user_id == admin.id))).scalars().all()
    started = [n for n in rows if "is signing up" in n.title]
    assert len(started) == 1 and "9876500999" in started[0].message
    # Leaving with nothing typed is not worth a ping.
    await async_client.post(url, json={"stage": "left", "filled": False}, headers=auth_headers(p))
    rows = (await db_session.execute(select(Notification).where(Notification.user_id == admin.id))).scalars().all()
    assert not [n for n in rows if "didn't finish" in n.title]
    # Paying sends its own alert.
    order = (await _pay(async_client, ch["slug"], p, _entry(kind="solo"))).json()["data"]
    rows = (await db_session.execute(select(Notification).where(Notification.user_id == admin.id))).scalars().all()
    assert [n for n in rows if "is paying" in n.title]
    # Once they are in, no more pings.
    await _verify(async_client, ch["slug"], p, order["orderId"])
    await async_client.post(url, json={"stage": "left", "filled": True}, headers=auth_headers(p))
    rows = (await db_session.execute(select(Notification).where(Notification.user_id == admin.id))).scalars().all()
    assert not [n for n in rows if "didn't finish" in n.title]


@pytest.mark.asyncio
async def test_host_cafe_owner_cannot_enter_but_other_owners_can(async_client, db_session):
    from app.models.cafe import Cafe
    ch, _ = await _team_challenge(async_client, db_session)
    row = (await db_session.execute(select(Challenge).where(Challenge.id == uuid.UUID(ch["id"])))).scalar_one()
    cafe = (await db_session.execute(select(Cafe).where(Cafe.id == row.cafe_id))).scalar_one()
    host = await _player(db_session, "Host Owner")
    cafe.owner_id = host.id
    await db_session.commit()
    me = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/team/me", headers=auth_headers(host))).json()["data"]
    assert "can't play" in me["hostBlocked"]
    r = await _pay(async_client, ch["slug"], host, _entry(kind="solo"))
    assert r.status_code == 403 and r.json()["error"]["code"] == "HOST_CAFE"
    # Someone who owns no café here (any other owner) plays as normal.
    other = await _player(db_session, "Other Owner")
    me2 = (await async_client.get(f"/api/v1/challenges/{ch['slug']}/team/me", headers=auth_headers(other))).json()["data"]
    assert "hostBlocked" not in me2
    assert (await _pay(async_client, ch["slug"], other, _entry(kind="solo"))).status_code == 200


def test_platform_fee_is_added_on_top():
    from decimal import Decimal
    from app.services.challenge_teams import with_fee
    assert with_fee(Decimal("1750"), Decimal("4")) == Decimal("1820.00")
    assert with_fee(Decimal("350"), Decimal("4")) == Decimal("364.00")
    assert with_fee(Decimal("350"), Decimal("0")) == Decimal("350.00")
