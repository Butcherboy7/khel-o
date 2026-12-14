"""A tournament sign-up fills a blank KHEL-O profile (phone, name) and never changes a filled one."""
from types import SimpleNamespace

import pytest

from app.api.v1.challenge_teams import _remember_on_profile


class FakeDb:
    def __init__(self):
        self.commits = 0

    async def commit(self):
        self.commits += 1

    async def rollback(self):
        pass


@pytest.mark.asyncio
async def test_blank_phone_and_name_are_filled():
    u = SimpleNamespace(phone_number=None, full_name="")
    db = FakeDb()
    await _remember_on_profile(db, u, {"phone": "98765 43210", "fullName": " Asha  Rao "})
    assert u.phone_number == "+919876543210"
    assert u.full_name == "Asha Rao"
    assert db.commits == 1


@pytest.mark.asyncio
async def test_existing_phone_and_name_are_never_changed():
    u = SimpleNamespace(phone_number="+919000000000", full_name="Real Name")
    db = FakeDb()
    await _remember_on_profile(db, u, {"phone": "9876543210", "fullName": "Other"})
    assert u.phone_number == "+919000000000"
    assert u.full_name == "Real Name"
    assert db.commits == 0


@pytest.mark.asyncio
async def test_bad_phone_never_blocks():
    u = SimpleNamespace(phone_number=None, full_name="X")
    await _remember_on_profile(FakeDb(), u, {"phone": "123"})
    assert u.phone_number is None
