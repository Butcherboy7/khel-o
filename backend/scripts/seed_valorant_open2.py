"""KHEL-O x XQZ Valorant 5v5 Open Tournament #2 (Sat 16 + Sun 17 Jan 2027): the challenge row.

Works on dev and on prod. It finds the XQZ cafe (exactly one) and creates the challenge
`valorant-5v5-xqz-2`; a second run refreshes the settings (never the bracket draw seed).
Tournament #1 (`valorant-5v5-xqz`) is not touched.

    python backend/scripts/seed_valorant_open2.py          # dry run
    python backend/scripts/seed_valorant_open2.py --yes     # write
    add --test-price to charge Rs 1 while testing payments; run again without it to restore Rs 350 / Rs 1,750.

Sign-ups open Mon 14 Dec 2026 (00:00 IST) and close Mon 11 Jan 2027 (23:59 IST). Before that the page
says "opens 14 Dec" and the server refuses sign-ups.
"""
import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import select  # noqa: E402

from app.database import AsyncSessionLocal  # noqa: E402
from app.models.cafe import Cafe  # noqa: E402
from app.models.challenge import Challenge  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))
SLUG = "valorant-5v5-xqz-2"
TEST_PRICE = "--test-price" in sys.argv or bool(os.environ.get("TEST_PRICE"))
YES = "--yes" in sys.argv or bool(os.environ.get("YES"))

RULES_MD = """**Teams**
1. Each team has 5 players, plus 1 free substitute. The substitute must be declared with their details, or they do not count.
2. Solo players are allowed. We put solo players together into a team.
3. Any rank can play.

**Format**
4. Single elimination, standard 5v5. No Swiftplay.
5. Every match is one game (BO1), except the Grand Final, which is best of 3 (Map 3 only if it is 1-1).
6. Round of 16: no map ban. The team that wins the coin toss picks the map. The other team picks the side (attack or defence).
7. Quarter-finals onward: a map ban is allowed only if both teams agree and there is enough time. Otherwise it goes by the coin toss.
8. A captain who wants a map ban must come early and speak to the organisers and the other captain.

**Time**
9. Saturday 16 Jan: check-in 10:00 to 11:30. Matches start 12:00 sharp. Round of 16 and quarter-finals, in 6 waves of 2 matches at once.
   No free warm-up: the PCs are rented from 12:00. Book a PC at XQZ for an hour before if you want to warm up.
10. Sunday 17 Jan: check-in 10:30. Semi-finals at 11:00 and 11:55. Grand Final from 13:05.
11. If your team is not ready 10 minutes after your wave starts, you lose the match.

**During the game**
12. If a round has to be stopped because of a technical or internet error, only that round is played again. The match is not reset.
13. You may bring your own mouse, keyboard, headset and mousepad: tell us before and ask XQZ staff to help swap them. You are responsible for your gear and any damage. No own PC or laptop. Use your own Riot account.
14. No cheats, scripts, macros or changing cafe PC settings.
15. Public place: cursing or abuse means disqualification, no warning. Join the party / match as soon as the organisers call you. Wear your wristband. No outside food.
16. The organisers' decision is final.

**Rewards**
17. Top team and second team get rewards. Everyone else who plays can get a discount at XQZ.
"""


def _at(day: int, h: int, m: int) -> str:
    return datetime(2027, 1, day, h, m, tzinfo=IST).isoformat()


# One entry per match slot, keyed from the end of the bracket: 1 = final, 2 = semi-finals, 3 = quarter-finals, 4 = round of 16.
# Saturday: 2 matches at the same time (PCs 1-10 = lobby A, PCs 11-20 = lobby B), a wave every 55 minutes.
MATCH_PLAN = {
    "4": [{"t": _at(16, *w), "lobby": lobby} for w in ((12, 0), (12, 55), (13, 50), (14, 45)) for lobby in ("A", "B")],
    "3": [{"t": _at(16, *w), "lobby": lobby} for w in ((15, 40), (16, 35)) for lobby in ("A", "B")],
    "2": [{"t": _at(17, 11, 0), "lobby": "A"}, {"t": _at(17, 11, 55), "lobby": "A"}],
    "1": [{"t": _at(17, 13, 5), "lobby": "A"}],
}


def team_config() -> dict:
    return {
        "size": 5,
        "maxSubs": 1,
        "priceTeam": 1 if TEST_PRICE else 1750,   # 5 x Rs 350: the captain pays once, teammates join free
        "priceSolo": 1 if TEST_PRICE else 350,
        "holdMinutes": 10,
        "maxTeams": 16,
        "minTeams": 8,
        "slotMinutes": 55,
        "gameTo": 13,
        "lateRoundsLeft": 0,        # no Swift Play anywhere: every game is standard, first to 13
        "lateGameTo": 13,
        "finalBestOf": 3,
        "lobbies": 2,
        "matchPlan": MATCH_PLAN,
        "registrationOpensAt": datetime(2026, 12, 14, 0, 0, tzinfo=IST).isoformat(),
        "registrationClosesAt": datetime(2027, 1, 11, 23, 59, tzinfo=IST).isoformat(),
        "teammatesBy": datetime(2027, 1, 11, 23, 59, tzinfo=IST).isoformat(),
    }


async def main() -> None:
    if not YES:
        print("Dry run. Add --yes to write.")
    async with AsyncSessionLocal() as db:
        # Same cafe as Open #1 when that row exists (dev has two XQZ cafes); otherwise exactly one XQZ cafe.
        first = (await db.execute(select(Challenge).where(Challenge.slug == "valorant-5v5-xqz"))).scalar_one_or_none()
        if first is not None:
            cafes = [c for c in [await db.get(Cafe, first.cafe_id)] if c is not None]
        else:
            cafes = (await db.execute(select(Cafe).where(Cafe.name.ilike("XQZ%")))).scalars().all()
        if len(cafes) != 1:
            raise SystemExit(f"Expected exactly one XQZ cafe, found {len(cafes)}. Nothing written.")
        cafe = cafes[0]
        print("cafe:", cafe.id, cafe.name, cafe.slug)
        fields = dict(
            title="KHEL-O x XQZ Valorant 5v5 Open 2.0", cafe_id=cafe.id, game="Valorant",
            setup_line="Standard 5v5 on XQZ's PCs, two days", format="Standard 5v5, single elimination",
            best_of=1, final_best_of=3,
            starts_at=datetime(2027, 1, 16, 12, 0, tzinfo=IST), ends_at=datetime(2027, 1, 17, 15, 30, tzinfo=IST),
            checkin_opens_at=datetime(2027, 1, 16, 10, 0, tzinfo=IST),
            checkin_closes_at=datetime(2027, 1, 16, 11, 30, tzinfo=IST),
            capacity=1000, min_age=0, rules_md=RULES_MD,
            prizes_md="- Rewards worth Rs 8,000 for the top teams\n- Others and semi-finalists: a discount at XQZ",
            community_url="https://chat.whatsapp.com/EqXnBwFw1UP0Seli6lJTdW", instagram_handle="khelo.journey",
        )
        ch = (await db.execute(select(Challenge).where(Challenge.slug == SLUG))).scalar_one_or_none()
        if ch is None:
            ch = Challenge(slug=SLUG, status="open", plan_config={"team": team_config()}, **fields)
            db.add(ch)
            print("will create challenge", SLUG)
        else:
            for k, v in fields.items():
                setattr(ch, k, v)
            cfg = dict(ch.plan_config or {})
            keep = {k: v for k, v in (cfg.get("team") or {}).items() if k == "drawSeed"}
            cfg["team"] = {**team_config(), **keep}
            ch.plan_config = cfg
            print("will refresh challenge", SLUG)
        if YES:
            await db.commit()
            print("written. challenge", ch.id)
        else:
            await db.rollback()


if __name__ == "__main__":
    asyncio.run(main())
