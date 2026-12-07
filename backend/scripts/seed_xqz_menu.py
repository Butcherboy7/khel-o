"""Load the XQZ Hyderabad menu into the Counter (counter_menu_items). Safe to re-run: same name = price updated.

    bash scripts/ops/dev_python.sh backend/scripts/seed_xqz_menu.py            (dev)
    bash scripts/ops/prod_python.sh backend/scripts/seed_xqz_menu.py           (prod, only after 'promote' + backup)

Menu supplied by the owner from the café's printed menu. A few fried-rice / noodle variant prices were flagged
as closely packed in the photo: the owner can correct any price in the Counter (Food / sale > Edit my menu).
Only this café gets this menu.
"""
import asyncio
import os

from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.cafe import Cafe
from app.models.counter import CounterMenuItem

CAFE_NAME = os.environ.get("CAFE_NAME", "XQZ Hyderabad")

# (section, name, price, category)  category: food | drinks
M: list[tuple[str, str, int, str]] = []


def add(section: str, name: str, price: int, cat: str = "food") -> None:
    M.append((section, name, price, cat))


def vv(section, name, veg, nonveg, nv="Non-Veg"):
    add(section, f"{name} (Veg)", veg)
    add(section, f"{name} ({nv})", nonveg)


# 1 Soup
S = "Soup"
for n, v, nv in [("Clear Soup", 109, 129), ("Sweet Corn Soup", 129, 149), ("Manchow Soup", 139, 159),
                 ("Wonton Soup", 159, 179), ("Hot & Sour Soup", 169, 189)]:
    vv(S, n, v, nv)
add(S, "Cream of Mushroom Soup", 139)
add(S, "Cream of Chicken Soup", 159)
add(S, "Mushroom Cappuccino Soup", 190)

# 2 Salads
S = "Salads"
for n, v, nv in [("Chickpea Salad", 209, 269), ("Classic Greek Salad", 209, 269), ("Caesar Salad", 249, 299)]:
    vv(S, n, v, nv)

# 3 Veg starters
S = "Veg Starters"
for n, p in [("Crispy Chilli", 169), ("Chilli Garlic Potato", 189), ("Garlic Bread", 189), ("Ricotta Corn Cheese Balls", 199),
             ("Chilli (Gobi)", 209), ("Chilli (Mushroom)", 229), ("Chilli (Paneer)", 259), ("Gobi Manchurian", 209), ("Gobi 65", 209),
             ("Mushroom Manchurian", 229), ("Peri Peri Mushroom Hit", 239), ("Cheese Garlic Bread", 239), ("Paneer Manchurian", 259),
             ("Dragon Paneer", 299)]:
    add(S, n, p)

# 4 Non-veg starters
S = "Non-Veg Starters"
for n, p in [("Egg Chilli Stir-Fry", 219), ("Manchurian Egg Wedges", 219), ("Chicken Manchurian", 269), ("Peri Peri Chicken Tenders", 279),
             ("Fish and Chips", 279), ("Chilli (Chicken)", 279), ("Chilli (Fish)", 289), ("Chilli (Prawn)", 299),
             ("Saucy Chicken Lollipop", 279), ("Honey Chilli (Chicken)", 289), ("Honey Chilli (Fish)", 309), ("Chicken 65", 299),
             ("Butter Garlic Peri Peri Prawns", 299), ("Chicken Nuggets", 299), ("Chicken Croquettes with Mushroom Sauce", 329),
             ("Sri Lankan Chicken", 339), ("Dragon Chicken", 339), ("Raja Chicken Murgh Malai", 399)]:
    add(S, n, p)

# 5 Wings
S = "Wings"
for n, p in [("Honey Chilli Chicken Wings", 279), ("Sriracha Wings", 279), ("Texas BBQ Chicken Wings", 279),
             ("Peri Peri Chicken Wings", 299), ("Ultimate Wings Platter", 479)]:
    add(S, n, p)

# 6 Fries & wedges
S = "Fries & Wedges"
for n, p in [("Classic French Fries", 189), ("Peri Peri French Fries", 209), ("Smoky French Fries", 209), ("Potato Wedges", 189),
             ("Peri Peri Potato Wedges", 219), ("Smoky Wedges", 219), ("Fully Loaded Fries (Veg)", 249),
             ("Fully Loaded Fries (Chicken)", 299), ("Cheese French Fries", 259), ("Rosemary & Sea Salt Potato Wedges", 299)]:
    add(S, n, p)

# 7 Fried rice, 8 Noodles: Veg, Gobi, Mushroom, Paneer, Egg, Chicken, Fish, Prawn
VAR = ["Veg", "Gobi", "Mushroom", "Paneer", "Egg", "Chicken", "Fish", "Prawn"]
for n, row in [("Classic Fried Rice", [189, 219, 229, 249, 239, 259, 269, 279]),
               ("Chilli Garlic Fried Rice", [199, 229, 239, 259, 249, 269, 279, 289]),
               ("Butter Garlic Rice", [199, 229, 239, 259, 249, 269, 279, 289]),
               ("Manchow Fried Rice", [209, 239, 249, 269, 249, 269, 279, 289]),
               ("Schezwan Fried Rice", [239, 269, 279, 299, 289, 309, 319, 329]),
               ("Singapore Fried Rice", [249, 279, 289, 309, 309, 329, 339, 349])]:
    for v, p in zip(VAR, row):
        add("Fried Rice", f"{n} ({v})", p)
for n, row in [("Classic Noodles", [189, 219, 229, 249, 239, 259, 269, 279]),
               ("Chilli Garlic Fried Noodles", [209, 239, 249, 269, 249, 269, 279, 289]),
               ("Butter Garlic Noodles", [209, 239, 249, 269, 249, 269, 279, 289]),
               ("Manchow Fried Noodles", [219, 249, 259, 279, 249, 269, 279, 289]),
               ("Schezwan Fried Noodles", [239, 269, 279, 299, 289, 309, 319, 329]),
               ("Singapore Noodles", [249, 279, 289, 309, 329, 349, 359, 369])]:
    for v, p in zip(VAR, row):
        add("Noodles", f"{n} ({v})", p)

# 9 Pizza
for n, p in [("Margherita Pizza", 369), ("Farmhouse Pizza", 389), ("Paneer Bell Pepper Pizza", 449), ("Keema Pie Pizza", 469),
             ("Smoky Chicken Pizza", 489), ("Love & Spice Chicken Pizza", 499), ("House BBQ Chicken Pizza", 499),
             ("Konganadu Chicken Pizza", 499), ("Grilled Chicken Pizza", 499)]:
    add("Pizza", n, p)

# 10 Pasta
for n, v, c in [("Pink Sauce Pasta", 239, 299), ("Alfredo White Sauce Pasta", 249, 299), ("Arrabbiata Red Sauce Pasta", 249, 299),
                ("Pesto Pasta", 249, 299), ("Aglio e Olio Pasta", 299, 339)]:
    vv("Pasta", n, v, c, "Chicken")
add("Pasta", "Mac & Cheese Pasta (Veg)", 319)
add("Pasta", "Mac & Cheese with Fried Chicken", 369)

# 11 Chop suey
for n, v, c in [("Chinese Chop Suey", 209, 249), ("American Chop Suey", 249, 289), ("Schezwan Chop Suey", 249, 289)]:
    vv("Chop Suey", n, v, c, "Chicken")

# 12 Steak
for n, p in [("Cottage Cheese Steak", 319), ("Phuket Fish Steak", 389), ("Grilled Fish Steak", 389),
             ("Grilled Chicken Steak", 399), ("Peri-Peri Chicken Steak", 420)]:
    add("Steak", n, p)

# 13 Sandwiches
for n, p in [("Creamy Mushroom & Cheese Sandwich", 219), ("Egg & Cheese Breakfast Sandwich", 219),
             ("Garden Fresh Veg Sandwich", 229), ("Classic Chicken Club Sandwich", 289)]:
    add("Sandwiches", n, p)

# 14 Burgers
for n, p in [("Veg Cheese Burger", 269), ("Cottage Cheese Burger", 289), ("Grilled Chicken Burger", 309),
             ("Chick Flix Signature Burger", 329), ("Sriracha Chicken Burger", 330)]:
    add("Burgers", n, p)

# 15 Nachos
add("Nachos", "Veg Nachos Bowl", 219)
add("Nachos", "Chicken Nachos Bowl", 319)

# 16 Stew & rice
vv("Stew & Rice", "Thai Green Curry with Rice", 269, 329, "Chicken")
vv("Stew & Rice", "Thai Red Curry with Rice", 269, 329, "Chicken")
add("Stew & Rice", "Chicken A La King with Herb Rice", 329)

# 17 Mexican
for n, v, c in [("Quesadilla", 229, 279), ("Burrito Roll", 239, 299), ("Chimichanga", 269, 309)]:
    vv("Mexican", n, v, c, "Chicken")

# 18 Shakes, 19 Mojitos (drinks)
for n, p in [("Cold Coffee", 199), ("Chocolate Milkshake", 199), ("Vanilla Milkshake", 199), ("Oreo Milkshake", 219),
             ("Peanut Butter Milkshake", 229), ("KitKat Milkshake", 249), ("Lotus Biscoff Shake", 269)]:
    add("Shakes", n, p, "drinks")
for n in ["Blue Curacao Mojito", "Virgin Mojito", "Lychee Mojito", "Green Apple Mojito"]:
    add("Mojitos", n, 199, "drinks")


async def main() -> None:
    assert all(len(n) <= 60 and len(s) <= 30 for s, n, _, _ in M), "name/section too long"
    async with AsyncSessionLocal() as db:
        cafes = (await db.execute(select(Cafe).where(Cafe.name == CAFE_NAME))).scalars().all()
        if len(cafes) != 1:
            print(f"Expected exactly one café named {CAFE_NAME!r}, found {len(cafes)}. Nothing changed.")
            return
        cafe = cafes[0]
        have = {x.name.lower(): x for x in (await db.execute(select(CounterMenuItem).where(
            CounterMenuItem.cafe_id == cafe.id, CounterMenuItem.is_active.is_(True)))).scalars().all()}
        added = updated = 0
        for section, name, price, cat in M:
            x = have.get(name.lower())
            if x:
                if float(x.price) != price or x.section != section:
                    x.price, x.section, x.category = price, section, cat
                    updated += 1
            else:
                db.add(CounterMenuItem(cafe_id=cafe.id, name=name, price=price, category=cat, section=section))
                added += 1
        await db.commit()
        print(f"{cafe.name}: {len(M)} items in the menu file. Added {added}, updated {updated}.")


asyncio.run(main())
