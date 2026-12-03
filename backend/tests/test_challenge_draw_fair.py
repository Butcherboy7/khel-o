from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app.services import challenge_draw_fair as fair
from app.services import challenge_teams as teams


def _teams(n):
    return [{"id": f"t{i}", "name": f"Team {i}", "ranks": ["Diamond", "Ascendant", "Gold", "Immortal", "Diamond"][: 5]} for i in range(n)]


def test_strength_ignores_unrated_and_empty():
    assert fair.team_strength(["Diamond", "Immortal", "Unrated", None]) == 7.0
    assert fair.team_strength([]) == fair.DEFAULT_STRENGTH


def test_suggestion_places_every_team_once_and_is_repeatable():
    ts = _teams(8)
    a, b = fair.suggest(ts, 8, 11), fair.suggest(ts, 8, 11)
    assert a["slots"] == b["slots"]
    assert sorted(a["slots"]) == sorted(t["id"] for t in ts)
    assert 0 <= a["fairness"]["score"] <= 100
    assert abs(sum(t["titleChance"] for t in a["teams"]) - 100) < 1.0


def test_byes_never_pair_two_empty_spots():
    out = fair.suggest(_teams(6), 8, 3)
    assert out["slots"].count(None) == 2
    for i in range(0, 8, 2):
        assert not (out["slots"][i] is None and out["slots"][i + 1] is None)


def test_weak_team_is_not_fed_to_the_strongest():
    ts = [{"id": f"s{i}", "name": f"S{i}", "ranks": ["Immortal"] * 5} for i in range(3)]
    ts += [{"id": f"w{i}", "name": f"W{i}", "ranks": ["Silver"] * 5} for i in range(1)]
    out = fair.suggest(ts, 4, 9)
    assert out["fairness"]["avgFavouriteChance"] <= 90


def _ch(status, drawn, close_in_min):
    close = (datetime.now(timezone.utc) + timedelta(minutes=close_in_min)).isoformat()
    return SimpleNamespace(status=status, drawn_at=datetime.now(timezone.utc) if drawn else None, checkin_closed_at=None,
                           plan_config={"team": {"registrationClosesAt": close}})


def test_waitlist_stays_open_after_an_early_draw_until_the_closing_time():
    assert teams.signups_open(_ch("live", True, 60)) is True
    assert teams.signups_open(_ch("live", True, -5)) is False
    assert teams.signups_open(_ch("live", False, 60)) is False
    assert teams.signups_open(_ch("open", False, 60)) is True
