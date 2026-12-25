"""Link a café to CafeSynk. The key is read from the environment so it stays out of shell history files.

    CAFESYNK_API_KEY=... python -m scripts.connect_cafesynk --cafe <slug> --tier "<setup name>" --base-url https://<name>.cafesynk.com

Run again to change it; --disable switches it off.
"""
import argparse
import asyncio
import os
import sys

from sqlalchemy import func, select

from app.core.payout_encryption import encrypt_bank_account_number as encrypt_secret
from app.database import AsyncSessionLocal
from app.models.cafe import Cafe
from app.models.cafe_integration import CafeIntegration
from app.models.hardware_tier import HardwareTier
from app.services.cafesynk_client import check_base_url


async def main(args) -> None:
    async with AsyncSessionLocal() as db:
        cafe = (await db.execute(select(Cafe).where(Cafe.slug == args.cafe))).scalars().first()
        if not cafe:
            sys.exit(f"No café with slug {args.cafe}")
        row = (await db.execute(select(CafeIntegration).where(CafeIntegration.cafe_id == cafe.id))).scalars().first()
        if args.disable:
            if row:
                row.enabled = False
                await db.commit()
            print("disabled" if row else "nothing to disable")
            return
        key = os.environ.get("CAFESYNK_API_KEY")
        if not (key and args.tier and args.base_url):
            sys.exit("Need CAFESYNK_API_KEY, --tier and --base-url")
        tier = (await db.execute(select(HardwareTier).where(
            HardwareTier.cafe_id == cafe.id, func.lower(HardwareTier.name) == args.tier.lower(),
            HardwareTier.is_active.is_(True)))).scalars().first()
        if not tier:
            sys.exit(f"No active setup named {args.tier} at {cafe.name}")
        row = row or CafeIntegration(cafe_id=cafe.id)
        row.base_url, row.tier_id, row.enabled = check_base_url(args.base_url), tier.id, True
        row.api_key_encrypted = encrypt_secret(key)
        db.add(row)
        await db.commit()
        print(f"Connected {cafe.name}: live PC status shows on {tier.name}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--cafe", required=True, help="café slug")
    p.add_argument("--tier", help="name of the PC setup")
    p.add_argument("--base-url")
    p.add_argument("--disable", action="store_true")
    asyncio.run(main(p.parse_args()))
