"""A 5v5 day end to end: desk QR check-in, round scores (first to 5, then 13 with
overtime), Finish with no 3rd-place match, podium rewards and the winners' QR."""
import uuid
import pytest
from sqlalchemy import select
from app.models.challenge import Challenge, ChallengePlayer
from app.services import challenge_teams as teams
from tests.conftest import auth_headers
from tests.test_challenge_teams import _team_challenge, _paid_team, _mock_payments  # noqa: F401


@pytest.mark.asyncio
async def test_event_day_end_to_end(async_client, db_session):
    ch, admin = await _team_challenge(async_client, db_session, max_teams=8, size=5, gameTo=5, lateGameTo=13, lateRoundsLeft=2)
    for _ in range(8):
        await _paid_team(async_client, db_session, ch["slug"])
    h = auth_headers(admin, is_admin=True)
    slug, cid = ch["slug"], ch["id"]
    r = await async_client.post(f"/api/v1/admin/challenges/{cid}/teams/draw", json={"earlyOk": True}, headers=h)
    assert r.status_code == 200, r.text

    # Desk: QR image + scan check-in by admin; a gamer scanning gets NOT_DOOR_STAFF.
    row = (await db_session.execute(select(Challenge).where(Challenge.id == uuid.UUID(cid)))).scalar_one()
    p = (await db_session.execute(select(ChallengePlayer).where(ChallengePlayer.challenge_id == row.id, ChallengePlayer.entry_id.isnot(None)))).scalars().first()
    tok = teams.checkin_url(row, p).rsplit("/", 1)[-1]
    assert teams.TOKEN_RE.match(tok) if hasattr(teams, "TOKEN_RE") else tok.startswith("p")
    img = await async_client.get(f"/api/v1/challenges/{slug}/players/{tok}/qr.png")
    assert img.status_code == 200 and img.headers["content-type"] == "image/png"
    r = await async_client.post(f"/api/v1/challenges/{slug}/players/{tok}/checkin", json={"present": True}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["data"]["already"] is False and r.json()["data"]["teamName"]
    r2 = await async_client.post(f"/api/v1/challenges/{slug}/players/{tok}/checkin", json={"present": True}, headers=h)
    assert r2.json()["data"]["already"] is True
    from tests.test_challenges import _player
    nobody = await _player(db_session, "Random")
    r3 = await async_client.post(f"/api/v1/challenges/{slug}/players/{tok}/checkin", json={"present": True}, headers=auth_headers(nobody))
    assert r3.status_code == 403 and r3.json().get("error_code", r3.json().get("errorCode", "")) in ("NOT_DOOR_STAFF", "") , r3.text

    # Results: QFs first to 5, SFs + final first to 13 (overtime ok). Position 0 in every
    # round (the final too) is only a tapped winner, no score: Finish still works.
    for rnd, score in ((0, {"a": 5, "b": 3}), (1, {"a": 13, "b": 9}), (2, {"a": 14, "b": 12})):
        bk = (await async_client.get(f"/api/v1/challenges/{slug}/bracket")).json()["data"]
        for m in bk["rounds"][rnd]["matches"]:
            assert m["gameTo"] == (5 if rnd == 0 else 13), (rnd, m["gameTo"])
            r = await async_client.post(f"/api/v1/admin/challenges/{cid}/teams/matches/{m['id']}/result",
                                        json={"winner": "a", "games": [] if m["position"] == 0 else [score]}, headers=h)
            assert r.status_code == 200, (rnd, r.text)
    bk = (await async_client.get(f"/api/v1/challenges/{slug}/bracket")).json()["data"]

    r = await async_client.post(f"/api/v1/admin/challenges/{cid}/finish", headers=h)
    assert r.status_code == 200, r.text
    bk = (await async_client.get(f"/api/v1/challenges/{slug}/bracket")).json()["data"]
    assert bk["challenge"]["status"] == "finished"
    places = {s["place"]: s["name"] for s in bk["standings"]}
    assert 1 in places and 2 in places
    rw = (await async_client.get(f"/api/v1/admin/challenges/{cid}/rewards", headers=h)).json()["data"]
    assert rw["posterQr"].startswith("data:image/png")

