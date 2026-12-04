"""The Valorant 5v5 follow-up letters (see app/services/valorant_sequence.py).

Run on prod:  prod_python.sh send_valorant_sequence.py MODE=dry|test|send|approve KIND=format|friend|unfinished
  dry      : counts only (default)
  test     : the real letter to TO=<address>, marked [Test]. Nobody else. Nothing recorded.
  send     : send KIND to everyone who has not had it. Refused unless CONFIRM equals the count a dry run shows.
  SKIP=a@x.com,b@y.com leaves out our own test accounts.
  approve  : let the reminder cron send KIND on schedule (friend: Thursday 6 PM IST).
Safe to re-run: nobody gets the same letter twice.
"""
import asyncio
import os

from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.challenge import Challenge
from app.services import valorant_sequence as vs

SLUG = "valorant-5v5-xqz"


async def main() -> None:
    mode, kind = os.environ.get("MODE", "dry"), os.environ.get("KIND", "format")
    if kind not in vs.KINDS:
        raise SystemExit(f"KIND must be one of {vs.KINDS}")
    async with AsyncSessionLocal() as db:
        ch = (await db.execute(select(Challenge).where(Challenge.slug == SLUG))).scalar_one()
        skip = frozenset(x.strip().lower() for x in os.environ.get("SKIP", "").split(",") if x.strip())
        aud = [t for t in await vs.audience(db, ch, kind) if t.email not in skip]
        print(f"{kind}: {len(aud)} people would get it")
        if mode == "dry" and os.environ.get("QUIET"):
            return
        if mode == "dry":
            for t in aud:
                print("  ", t.first, "(captain)" if t.captain else "", t.stage if kind == "unfinished" else "")
            return
        if mode == "test":
            to = os.environ.get("TO")
            if not to:
                raise SystemExit("TO=<address> is required")
            if kind == "bracket" and aud:  # a real player's version (team, own match time), sent to TO only
                import dataclasses
                print("test sent:", await vs._send(dataclasses.replace(aud[0], email=to), kind, test=True))
                return
            print("test sent:", await vs.send_test(kind, to))
            return
        if mode == "approve":
            cfg = dict(ch.plan_config or {})
            team = dict(cfg.get("team") or {})
            team["sequenceApproved"] = sorted(set(team.get("sequenceApproved") or []) | {kind})
            cfg["team"] = team
            ch.plan_config = cfg
            await db.commit()
            print("approved:", team["sequenceApproved"])
            return
        if mode == "send":
            if os.environ.get("CONFIRM") != str(len(aud)):
                print("REFUSED: CONFIRM must equal the count above")
                return
            print("sent:", await vs.send_all(db, ch, kind, skip=skip))


asyncio.run(main())
