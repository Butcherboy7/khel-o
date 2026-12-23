"""Single source of truth for what a booking costs before any offer is
applied. Used by BookingService.create_booking, the /bookings/quote
endpoint, and PromotionService (to derive a fixed-price deal's "regular
price"). Keeping this in one place is what fixes the customer-side/
server-side price mismatch — see docs/superpowers/specs/
2026-09-28-duration-pricing-offer-safety-design.md.
"""
from decimal import Decimal, ROUND_HALF_UP
from types import SimpleNamespace
from typing import Any, Optional

from app.core.duration import PACKAGE_LENGTHS


def _d(value) -> Decimal:
    return Decimal(str(value))


def length_prices_of(tier) -> dict[int, Decimal]:
    """The tier's package prices as {minutes: price}. Stored as JSON, so the
    keys come back as strings; anything malformed is ignored, not fatal."""
    out: dict[int, Decimal] = {}
    for key, value in (getattr(tier, 'length_prices', None) or {}).items():
        try:
            minutes, price = int(key), _d(value)
        except (TypeError, ValueError, ArithmeticError):
            continue
        if minutes >= 60 and price > 0:
            out[minutes] = price
    return out


def game_key(game: Optional[str]) -> Optional[str]:
    """One key per game however it is typed ("GTA VI", "gta 6" -> "gta6"; "FC 26" -> "fc 26")."""
    from app.core.game_platforms import _norm, rule_for
    rule = rule_for(game)
    return rule["key"] if rule else (_norm(game or "")[:40] or None)


def clean_game_prices(raw: Any) -> dict[str, dict]:
    """The game prices as stored. Raises ValueError in plain words; a game with no hourly price is refused."""
    out: dict[str, dict] = {}
    for given, row in (raw or {}).items():
        row = row if isinstance(row, dict) else {}
        name = " ".join(str(row.get("name") or given).split())[:40]
        key = game_key(name)
        if not key:
            continue
        if key == "gta6":
            name = "GTA 6"

        def price(v, what):
            try:
                n = float(v)
            except (TypeError, ValueError):
                raise ValueError(f"{name}: type the price for {what}.")
            if not 0 < n <= 100000:
                raise ValueError(f"{name}: the price for {what} must be more than \u20b90.")
            return n
        hour = price(row.get("hour"), "1 hour")
        half = price(row["half"], "30 minutes") if row.get("half") not in (None, "") else None
        if half and half > hour:
            raise ValueError(f"{name}: 30 minutes can't cost more than 1 hour.")
        lengths = {}
        for m, v in (row.get("lengths") or {}).items():
            if v in (None, ""):
                continue
            if not str(m).isdigit() or int(m) not in PACKAGE_LENGTHS:
                raise ValueError(f"{name}: package prices go from 1 hr 30 to 12 hours, in 30-minute steps.")
            lengths[str(int(m))] = price(v, f"{int(m) / 60:g} hours")
        out[key] = {"name": name, "hour": hour, "half": half, "lengths": dict(sorted(lengths.items(), key=lambda x: int(x[0])))}
    if len(out) > 10:
        raise ValueError("At most 10 games can have their own price.")
    return out


def has_game_price(tier, game: Optional[str]) -> bool:
    prices = getattr(tier, "game_prices", None) or {}
    return bool(prices) and game_key(game) in prices


def tier_for_game(tier, game: Optional[str]):
    """The setup with its prices swapped for this game's own prices, or the setup itself when the game has none.
    A friend sharing the console still costs the setup's extra-player price."""
    if not has_game_price(tier, game):
        return tier
    g = tier.game_prices[game_key(game)]
    return SimpleNamespace(price_per_hour=g["hour"], price_15m=None, price_30m=g.get("half"), coop_price_30m=None,
                           coop_extra_player_price=getattr(tier, "coop_extra_player_price", 0), length_prices=g.get("lengths") or {})


def base_price_for_minutes(
    tier,
    minutes: int,
    players: int = 1,
    is_coop: bool = False,
    seats: int = 1,
) -> Decimal:
    """The price for one booking of this length, before any offer.

    - Under 60 min: the setup's own 15/30-min price, or hourly/4 and
      hourly/2 when the owner hasn't set one.
    - 60 min and above: the owner's package price for that length when set
      (tier.length_prices, e.g. 3 hr = 400). Otherwise the nearest shorter
      package plus the hourly rate for the extra time (3 hr 30 = 400 + half
      an hour), or hourly * minutes/60 when there's no shorter package.
    - Co-op: coop_extra_player_price is charged per extra player, scaled
      by the same minutes/60 factor as the hourly rate. Exception: a 30-min
      co-op session uses the owner's coop_price_30m (2 players) when set,
      plus the scaled extra for each player past the second.
    - Solo with multiple consoles: multiplied by `seats`.
    """
    hourly = _d(tier.price_per_hour)
    minutes_d = _d(minutes)

    if minutes == 15 and getattr(tier, 'price_15m', None) is not None:
        unit_price = _d(tier.price_15m)
    elif minutes == 30 and getattr(tier, 'price_30m', None) is not None:
        unit_price = _d(tier.price_30m)
    elif minutes == 15:
        unit_price = (hourly / Decimal('4'))
    elif minutes == 30:
        unit_price = (hourly / Decimal('2'))
    else:
        packages = length_prices_of(tier)
        shorter = [m for m in packages if m < minutes]
        if minutes in packages:
            unit_price = packages[minutes]
        elif shorter:
            base_len = max(shorter)
            unit_price = packages[base_len] + hourly * _d(minutes - base_len) / Decimal('60')
        else:
            unit_price = hourly * minutes_d / Decimal('60')

    coop_30 = getattr(tier, 'coop_price_30m', None)
    if is_coop and minutes == 30 and players >= 2 and coop_30 is not None:
        extra = _d(getattr(tier, 'coop_extra_player_price', 0) or 0)
        total = _d(coop_30) + extra * _d(players - 2) * minutes_d / Decimal('60')
    elif is_coop:
        extra = _d(getattr(tier, 'coop_extra_player_price', 0) or 0)
        extra_total = extra * _d(max(players - 1, 0)) * minutes_d / Decimal('60')
        total = unit_price + extra_total
    else:
        total = unit_price * _d(seats)

    return total.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def base_price(
    tier,
    duration_hours,
    players: int = 1,
    is_coop: bool = False,
    seats: int = 1,
) -> Decimal:
    """Same as base_price_for_minutes, taking hours (as create_booking's
    duration_hours does) instead of minutes."""
    minutes = round(float(duration_hours) * 60)
    return base_price_for_minutes(tier, minutes, players=players, is_coop=is_coop, seats=seats)
