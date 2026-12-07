"""DEV ONLY: AdamsDen Gaming Lounge for the Counter trial. Setups and prices copied from the real café (read-only prod query),
menu from their printed card, a simple owner login. Safe to re-run.

    bash scripts/ops/dev_python.sh backend/scripts/seed_adamsden_dev.py PW=khelo@test
Only creates a NEW dev café; the old dev "AdamsDen" test café is not touched. Refuses to run anywhere but dev.
"""
import asyncio
import os
import uuid
from datetime import time

from sqlalchemy import select, text

OWNER_EMAIL = "adamsden@test.com"
CAFE_NAME = "AdamsDen Gaming Lounge"

TIERS = [
 {
  "name": "AMD Radeon RX 7600",
  "description": None,
  "specs": {
   "gpu": "AMD Radeon RX 7600"
  },
  "total_seats": 15,
  "app_bookable_seats": 11,
  "reserved_walkin_seats": 0,
  "preset_category": None,
  "price_per_hour": 180.0,
  "platform": "pc",
  "model": "AMD Radeon RX 7600",
  "tier_type": "gaming",
  "activity_kind": None,
  "coop_enabled": False,
  "coop_max_players": 2,
  "coop_extra_player_price": 0.0,
  "min_booking_minutes": 60,
  "default_booking_minutes": None,
  "price_15m": None,
  "price_30m": None,
  "taxonomy_key": "pc-gaming",
  "attributes": {},
  "coop_price_30m": None,
  "length_prices": {},
  "max_booking_minutes": None,
  "is_room": False,
  "refresh_rate_hz": None,
  "fps_overrides": {}
 },
 {
  "name": "AMD Radeon RX 9060xt",
  "description": None,
  "specs": {
   "gpu": "AMD Radeon RX 9060xt"
  },
  "total_seats": 2,
  "app_bookable_seats": 1,
  "reserved_walkin_seats": 1,
  "preset_category": None,
  "price_per_hour": 140.0,
  "platform": "pc",
  "model": "AMD Radeon RX 9060xt",
  "tier_type": "gaming",
  "activity_kind": None,
  "coop_enabled": False,
  "coop_max_players": 2,
  "coop_extra_player_price": 0.0,
  "min_booking_minutes": 60,
  "default_booking_minutes": None,
  "price_15m": None,
  "price_30m": None,
  "taxonomy_key": "pc-gaming",
  "attributes": {},
  "coop_price_30m": None,
  "length_prices": {
   "180": 350.0,
   "300": 550.0
  },
  "max_booking_minutes": None,
  "is_room": False,
  "refresh_rate_hz": 180,
  "fps_overrides": {}
 },
 {
  "name": "PlayStation 5 Pro",
  "description": None,
  "specs": {
   "console": "PlayStation 5 Pro"
  },
  "total_seats": 2,
  "app_bookable_seats": 1,
  "reserved_walkin_seats": 0,
  "preset_category": None,
  "price_per_hour": 200.0,
  "platform": "playstation",
  "model": "PS5 Pro",
  "tier_type": "gaming",
  "activity_kind": None,
  "coop_enabled": True,
  "coop_max_players": 3,
  "coop_extra_player_price": 100.0,
  "min_booking_minutes": 60,
  "default_booking_minutes": None,
  "price_15m": None,
  "price_30m": None,
  "taxonomy_key": "console.playstation",
  "attributes": {},
  "coop_price_30m": None,
  "length_prices": {},
  "max_booking_minutes": None,
  "is_room": False,
  "refresh_rate_hz": None,
  "fps_overrides": {}
 },
 {
  "name": "Racing Simulator",
  "description": None,
  "specs": {},
  "total_seats": 1,
  "app_bookable_seats": 1,
  "reserved_walkin_seats": 0,
  "preset_category": None,
  "price_per_hour": 300.0,
  "platform": None,
  "model": None,
  "tier_type": "activity",
  "activity_kind": "Racing Simulator",
  "coop_enabled": False,
  "coop_max_players": 2,
  "coop_extra_player_price": 0.0,
  "min_booking_minutes": 60,
  "default_booking_minutes": None,
  "price_15m": None,
  "price_30m": None,
  "taxonomy_key": "racing-simulator",
  "attributes": {},
  "coop_price_30m": None,
  "length_prices": {},
  "max_booking_minutes": None,
  "is_room": False,
  "refresh_rate_hz": None,
  "fps_overrides": {}
 },
 {
  "name": "Xbox Series S",
  "description": None,
  "specs": {
   "console": "Xbox Series S"
  },
  "total_seats": 1,
  "app_bookable_seats": 1,
  "reserved_walkin_seats": 0,
  "preset_category": None,
  "price_per_hour": 110.0,
  "platform": "xbox",
  "model": "Series S",
  "tier_type": "gaming",
  "activity_kind": None,
  "coop_enabled": True,
  "coop_max_players": 2,
  "coop_extra_player_price": 70.0,
  "min_booking_minutes": 60,
  "default_booking_minutes": None,
  "price_15m": None,
  "price_30m": None,
  "taxonomy_key": None,
  "attributes": {},
  "coop_price_30m": None,
  "length_prices": {},
  "max_booking_minutes": None,
  "is_room": False,
  "refresh_rate_hz": None,
  "fps_overrides": {}
 }
]

# (section, name, price, category)
MENU = [
    ("Snacks", "Nachos", 100, "food"), ("Snacks", "French Fries", 170, "food"), ("Snacks", "Peri Peri Fries", 190, "food"),
    ("Snacks", "Cheese Shots", 150, "food"), ("Snacks", "Chicken Popcorn", 200, "food"), ("Snacks", "Wings", 200, "food"),
    ("Snacks", "C-Nuggets", 200, "food"),
    ("Sandwiches", "Grilled Cheese Sandwich", 150, "food"), ("Sandwiches", "Paneer Grilled Sandwich", 150, "food"),
    ("Sandwiches", "Egg Sandwich", 150, "food"), ("Sandwiches", "Chicken Grilled Sandwich", 180, "food"),
    ("Hot drinks", "Hot Chocolate", 150, "drinks"), ("Hot drinks", "Coffee", 150, "drinks"),
]


async def main() -> None:
    from app.config import settings
    from app.core.security import get_password_hash
    from app.database import AsyncSessionLocal
    from app.models.cafe import Cafe, VerificationStatus
    from app.models.counter import CounterMenuItem
    from app.models.hardware_tier import HardwareTier, PlatformType
    from app.models.user import User, UserRole
    from app.models.user_role import UserRoleMapping

    password = os.environ.get("PW") or raise_("Set PW")
    async with AsyncSessionLocal() as db:
        live = (await db.execute(text("SELECT current_database()"))).scalar_one()
        if "dev" not in live.lower() or settings.ENVIRONMENT == "production":
            raise SystemExit(f"Refusing: this is not the dev database ({live!r}).")
        hashed = get_password_hash(password)
        owner = (await db.execute(select(User).where(User.email == OWNER_EMAIL))).scalars().first()
        if owner is None:
            owner = User(id=uuid.uuid4(), email=OWNER_EMAIL, full_name="AdamsDen Owner", role=UserRole.CAFE_OWNER,
                         password_hash=hashed, is_active=True)
            db.add(owner)
            await db.flush()
            for r in (UserRole.GAMER, UserRole.CAFE_OWNER):
                db.add(UserRoleMapping(id=uuid.uuid4(), user_id=owner.id, role=r))
        else:
            owner.password_hash, owner.is_active = hashed, True
        cafe = (await db.execute(select(Cafe).where(Cafe.owner_id == owner.id, Cafe.name == CAFE_NAME))).scalars().first()
        if cafe is None:
            cafe = Cafe(owner_id=owner.id, name=CAFE_NAME, slug="adamsden-gaming-lounge-trial", description="Counter trial copy of AdamsDen (dev only).",
                        address_line1="Dev copy: Hyderabad", city="Hyderabad", state="Telangana", pincode="500001",
                        phone_number="0000000000", opening_time=time(10, 0), closing_time=time(23, 0),
                        verification_status=VerificationStatus.VERIFIED, is_active=True,
                        total_seats=sum(t["total_seats"] for t in TIERS), app_bookable_seats=sum(t["app_bookable_seats"] for t in TIERS))
            db.add(cafe)
            await db.flush()
        have = {t.name for t in (await db.execute(select(HardwareTier).where(HardwareTier.cafe_id == cafe.id))).scalars().all()}
        made = 0
        for t in TIERS:
            if t["name"] in have:
                continue
            d = dict(t)
            d["platform"] = PlatformType(d["platform"]) if d.get("platform") else None
            db.add(HardwareTier(cafe_id=cafe.id, is_active=True, **d))
            made += 1
        items = {x.name.lower(): x for x in (await db.execute(select(CounterMenuItem).where(
            CounterMenuItem.cafe_id == cafe.id, CounterMenuItem.is_active.is_(True)))).scalars().all()}
        added = 0
        for section, name, price, cat in MENU:
            x = items.get(name.lower())
            if x:
                x.price, x.section, x.category = price, section, cat
            else:
                db.add(CounterMenuItem(cafe_id=cafe.id, name=name, price=price, category=cat, section=section))
                added += 1
        await db.commit()
        print(f"{cafe.name} ({cafe.id}) owner {OWNER_EMAIL}: {made} setups made, {added} menu items added.")


def raise_(m):
    raise SystemExit(m)


asyncio.run(main())
