"""DEV ONLY: an intern to click through the acquisition desk with.

Creates intern@test.com / khelo@test (with a Practice Café) and assigns the first 3 lead cafés to them.
Running it again changes nothing.

    CONFIRM=anonymize-dev python scripts/dev_seed_acquisition.py
"""
import asyncio
import importlib.util
from pathlib import Path

from sqlalchemy import select, text

EMAIL, PASSWORD = "intern@test.com", "khelo@test"


def _guard():
    path = Path(__file__).resolve().parent / "anonymize_dev_db.py"
    if not path.exists():
        path = Path("/app/scripts/anonymize_dev_db.py")
    spec = importlib.util.spec_from_file_location("anonymize_dev_db", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


async def main() -> None:
    from app.config import settings
    from app.database import AsyncSessionLocal
    from app.models.cafe import Cafe
    from app.models.user import User
    from app.services import acquisition_admin as adm
    from app.services import acquisition_service as svc

    _guard().guard_settings(settings.ENVIRONMENT, settings.DATABASE_URL, settings.FRONTEND_URL)
    async with AsyncSessionLocal() as db:
        if "dev" not in (await db.execute(text("SELECT current_database()"))).scalar_one():
            raise SystemExit("REFUSED: not the dev database")
        intern = (await db.execute(select(User).where(User.email == EMAIL))).scalars().first()
        if intern is None:
            admin = (await db.execute(select(User).where(User.email == "admin@test.com"))).scalars().first() \
                or (await db.execute(select(User).where(User.role == "admin"))).scalars().first()
            if admin is None:
                raise SystemExit("No admin on dev to attribute the audit entry to")
            made = await adm.create_intern(db, admin, "Intern Test", EMAIL, PASSWORD)
            print("created", made["email"])
            intern = await db.get(User, __import__("uuid").UUID(made["id"]))
        await svc.ensure_lead_records(db)
        cafes = (await db.execute(select(Cafe).where(Cafe.is_lead_listing == True, Cafe.is_active == True).order_by(Cafe.name).limit(3))).scalars().all()  # noqa: E712
        n = 0
        for c in cafes:
            rec = await svc.ensure_record(db, c)
            if rec.assigned_to is None:
                rec.assigned_to = intern.id
                n += 1
        await db.commit()
        print(f"assigned {n} cafés to {EMAIL}  (password {PASSWORD})")


if __name__ == "__main__":
    asyncio.run(main())
