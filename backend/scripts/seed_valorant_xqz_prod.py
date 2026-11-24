"""PROD: add the Valorant 5v5 challenge row for the EXISTING XQZ café. Creates nothing else.

Unlike seed_valorant_xqz.py (dev only, makes a fake owner and café), this finds the real
XQZ café and refuses if it can't find exactly one. A second run refreshes the challenge settings.
Run it only after the release is live, and only when told to:

    bash scripts/ops/prod_python.sh backend/scripts/seed_valorant_xqz_prod.py WRITE=1 TEST_PRICE=1

No WRITE=1 = dry run. TEST_PRICE=1 charges Rs 1 per team and per solo while testing on prod.
Run again WITHOUT TEST_PRICE to put the real prices back (Rs 1,250 / Rs 250).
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
SLUG = "valorant-5v5-xqz"

RULES_MD = """**Teams**
1. Each team has 3 players. You can add 1 substitute when you sign up.
2. The players who play must be the ones who signed up. We check names at check-in.
3. A team can change players only by using its registered substitute.

**Accounts**
4. Use your own Riot account. All ranks are allowed.
5. Keep your phone with you. Riot may send a login code to your email.
6. Log in before your match time. Login problems do not stop the clock.

**Match format**
7. Mode: Swift Play, 5v5. First team to win 5 rounds wins the game.
8. Round of 16 and quarterfinals: 1 game.
9. Semifinals and final: best of 3 games. First to win 2 games wins.
10. 1-game matches: coin toss. The team that wins the toss picks the map.
11. Best of 3: the team that wins the coin toss picks the first map. The team that lost game 1 picks the second map. The last map is game 3.

**Time**
12. Report at XQZ by 11:00 AM. Check-in closes at 11:45 AM.
13. Your match starts at the time in the bracket. If your team is not seated 5 minutes after that time, you lose the match.
14. If only 2 players are there, you can play 2 vs 3 or use your substitute. You cannot wait.

**During the game**
15. Each team gets 1 pause per game, up to 5 minutes, only for a PC or internet problem.
16. If a player disconnects in the first 2 rounds, the game restarts. After that, the game continues. If they cannot come back in 5 minutes, the team plays 2 vs 3.
17. If the power or internet goes off for everyone, the game is played again from 0-0.
18. No cheats, scripts, macros or changing cafe PC settings. You will be removed with no refund.
19. No abuse of players or staff. You will be removed with no refund.
20. The admin's decision is final.

**Rewards**
21. Before rewards are given, we check the players match the sign-up names.
22. Rewards go to the team captain on the same day. The team shares them.
"""

TEAM = {
    "size": 5,
    "maxSubs": 1,
    "priceTeam": 1250,
    "priceSolo": 250,
    "holdMinutes": 10,
    "maxTeams": None,  # no limit; set a number to cap sign-ups
    "minTeams": 4,
    "slotMinutes": 20,
    "bo3Minutes": 50,
    "bo3RoundsLeft": 2,
    "gameTo": 5,
    "lobbies": 1,
    "registrationClosesAt": "2026-12-03T21:00:00+05:30",
    "teammatesBy": "2026-12-03T21:00:00+05:30",
}

IST = timezone(timedelta(hours=5, minutes=30))
TEST_PRICE = os.environ.get("TEST_PRICE") == "1"
WRITE = os.environ.get("WRITE") == "1"


def _team() -> dict:
    t = dict(TEAM)
    if TEST_PRICE:
        t["priceTeam"], t["priceSolo"] = 1, 1
    return t


async def main() -> None:
    if not WRITE:
        print("Dry run. Pass WRITE=1 to write.")
    async with AsyncSessionLocal() as db:
        cafes = (await db.execute(select(Cafe).where(Cafe.name.ilike("XQZ%")))).scalars().all()
        if len(cafes) != 1:
            raise SystemExit(f"Expected exactly one XQZ café, found {len(cafes)}. Nothing written.")
        cafe = cafes[0]
        print("café:", cafe.id, cafe.name, cafe.slug)
        fields = dict(
            title="KHELO Valorant 5v5 Challenge", cafe_id=cafe.id, game="Valorant",
            setup_line="Swift Play 5v5 on XQZ's PCs", format="Swift Play 5v5, knockout",
            best_of=1, final_best_of=3,
            starts_at=datetime(2026, 12, 5, 12, 0, tzinfo=IST), ends_at=datetime(2026, 12, 5, 15, 50, tzinfo=IST),
            checkin_opens_at=datetime(2026, 12, 5, 11, 0, tzinfo=IST),
            checkin_closes_at=datetime(2026, 12, 5, 11, 45, tzinfo=IST),
            capacity=1000, min_age=0, rules_md=RULES_MD,
            prizes_md="- Exciting rewards worth Rs 5,000 for the top teams\n- Semi-finalists get Khelo coupons",
            community_url="https://chat.whatsapp.com/FWVq1Iv7EgaDlyspNkS3ps", instagram_handle="khelo.journey",
        )
        ch = (await db.execute(select(Challenge).where(Challenge.slug == SLUG))).scalar_one_or_none()
        if ch is None:
            ch = Challenge(slug=SLUG, status="open", plan_config={"team": _team()}, **fields)
            db.add(ch)
            print("will create challenge", SLUG)
        else:
            for k, v in fields.items():
                setattr(ch, k, v)
            cfg = dict(ch.plan_config or {})
            cfg["team"] = {**_team(), **{k: v for k, v in (cfg.get("team") or {}).items() if k == "drawSeed"}}
            ch.plan_config = cfg
            print("will refresh challenge", SLUG)
        if WRITE:
            await db.commit()
            print("written. challenge", ch.id)
        else:
            await db.rollback()


if __name__ == "__main__":
    asyncio.run(main())
