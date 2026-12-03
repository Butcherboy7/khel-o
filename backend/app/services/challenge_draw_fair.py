"""A fair draw for the team bracket, with the numbers to show it.

Each team gets a strength: the average rank of its five main players (Iron 1 ... Radiant 9; substitutes and
unrated players are left out). The chance that team X beats team Y is a plain logistic curve on the difference.

A draw is judged on two things, both visible to the admin:
  1. Close matches: in round 1, how likely the stronger team is to win (50% = a coin flip, the best case).
  2. No luck: each team's chance of winning the whole bracket is compared with its average chance over many random
     draws. A fair draw moves nobody's chance much, so nobody is helped or hurt by where they landed.
We try many random arrangements for the seed and keep the best one, so a new seed gives a new, still fair, draw.
"""
from __future__ import annotations

import math
import random
from typing import Optional

RANK_POINTS = {"Iron": 1, "Bronze": 2, "Silver": 3, "Gold": 4, "Platinum": 5, "Diamond": 6, "Ascendant": 7, "Immortal": 8, "Radiant": 9}
K = 0.9  # steepness of the win-chance curve per rank point
DEFAULT_STRENGTH = 5.0
CANDIDATES = 3000
BASELINE_DRAWS = 400


def team_strength(ranks: list[Optional[str]]) -> float:
    pts = [RANK_POINTS[r] for r in ranks if r in RANK_POINTS]
    return round(sum(pts) / len(pts), 2) if pts else DEFAULT_STRENGTH


def win_chance(sa: float, sb: float) -> float:
    return 1.0 / (1.0 + math.exp(-K * (sa - sb)))


def _title_chances(slots: list[Optional[str]], strength: dict[str, float]) -> dict[str, float]:
    """Exact chance each team wins the whole bracket. slots: bracket order, None = empty spot (a bye)."""
    def play(lo: int, hi: int) -> dict[str, float]:
        if hi - lo == 1:
            t = slots[lo]
            return {t: 1.0} if t else {}
        mid = (lo + hi) // 2
        left, right = play(lo, mid), play(mid, hi)
        if not left:
            return right
        if not right:
            return left
        out: dict[str, float] = {}
        for a, pa in left.items():
            for b, pb in right.items():
                w = win_chance(strength[a], strength[b])
                out[a] = out.get(a, 0.0) + pa * pb * w
                out[b] = out.get(b, 0.0) + pa * pb * (1 - w)
        return out
    return play(0, len(slots))


def _pairs(slots: list[Optional[str]]) -> list[tuple[Optional[str], Optional[str]]]:
    return [(slots[i], slots[i + 1]) for i in range(0, len(slots), 2)]


def _fav(pair, strength) -> Optional[float]:
    a, b = pair
    if not a or not b:
        return None
    p = win_chance(strength[a], strength[b])
    return max(p, 1 - p)


def _valid(slots) -> bool:
    return not any(a is None and b is None for a, b in _pairs(slots))


def suggest(teams: list[dict], size: int, seed: int) -> dict:
    """teams: [{'id', 'name', 'ranks': [...]}]. Returns the arrangement and the proof of fairness."""
    strength = {t["id"]: team_strength(t["ranks"]) for t in teams}
    names = {t["id"]: t["name"] for t in teams}
    ids = list(strength)
    empty = size - len(ids)

    def arrangement(rng: random.Random) -> list[Optional[str]]:
        while True:
            s: list[Optional[str]] = ids + [None] * empty
            rng.shuffle(s)
            if _valid(s):
                return s

    base_rng = random.Random(7)  # fixed, so the baseline is the same on every screen
    baseline = {i: 0.0 for i in ids}
    for _ in range(BASELINE_DRAWS):
        for k, v in _title_chances(arrangement(base_rng), strength).items():
            baseline[k] += v / BASELINE_DRAWS

    def judge(s):
        favs = [f for f in (_fav(p, strength) for p in _pairs(s)) if f is not None]
        avg_fav = sum(favs) / len(favs) if favs else 0.5
        chances = _title_chances(s, strength)
        luck = max(abs(chances[i] - baseline[i]) for i in ids)
        score = 100 - 120 * (avg_fav - 0.5) - 250 * luck
        return score, avg_fav, luck, chances

    rng = random.Random(seed)
    best = None
    for _ in range(CANDIDATES):
        s = arrangement(rng)
        j = judge(s)
        if best is None or j[0] > best[1][0]:
            best = (s, j)
    s, (score, avg_fav, luck, chances) = best
    pairs = []
    for a, b in _pairs(s):
        pairs.append({
            "a": {"id": a, "name": names.get(a), "strength": strength.get(a)} if a else None,
            "b": {"id": b, "name": names.get(b), "strength": strength.get(b)} if b else None,
            "favouriteChance": round(_fav((a, b), strength) * 100) if a and b else None,
            "gap": round(abs(strength[a] - strength[b]), 2) if a and b else None,
        })
    return {
        "seed": seed,
        "slots": s,
        "pairs": pairs,
        "teams": sorted(
            [{"id": i, "name": names[i], "strength": strength[i], "titleChance": round(chances[i] * 100, 1),
              "averageChance": round(baseline[i] * 100, 1)} for i in ids],
            key=lambda t: -t["strength"]),
        "fairness": {
            "score": max(0, min(100, round(score))),
            "avgFavouriteChance": round(avg_fav * 100),
            "maxLuckPoints": round(luck * 100, 1),
        },
    }
