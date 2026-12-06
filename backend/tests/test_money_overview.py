import pytest

from app.services.admin_money_overview import money_overview


@pytest.mark.asyncio
async def test_empty_database_gives_zeros_not_errors(db_session):
    r = await money_overview(db_session, "all")
    assert r["totals"]["bookings"] == 0
    assert r["totals"]["pocket"] == 0
    assert r["series"], "at least one bucket so the chart has an axis"
    assert r["cash"]["stillOwedToCafes"] == 0


@pytest.mark.asyncio
async def test_ranges_and_bad_dates_do_not_crash(db_session):
    for k in ("7d", "30d", "90d", "all", "custom"):
        r = await money_overview(db_session, k)
        assert r["range"]["start"] <= r["range"]["end"]
