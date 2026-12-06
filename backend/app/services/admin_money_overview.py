"""Admin 'what did we really make' overview: any date range, all time included.

Per paid booking (REDEEMED_STATUSES), from what was recorded when it was booked:
  Customer paid        total_amount            session price + booking fee
  Café share           owner_settlement_amount what the café is owed (its own price, after offers)
  Rewards KHEL-O funds discount_amount         only on KHEL-O-funded challenge rewards; KHEL-O pays the café that back
  Razorpay cut         total_amount x rate     an ESTIMATE (rate is a parameter): the real fee is not stored per booking
  In your pocket       paid - café share - rewards - Razorpay cut
which equals: booking fees collected - the Rs 1 price drops KHEL-O pays - Razorpay cut - rewards.

Read-only. Nothing here changes a booking, a payout or a setting.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.demo import not_demo_booking, not_demo_user
from app.models.booking import REDEEMED_STATUSES, Booking, BookingStatus
from app.models.cafe import Cafe
from app.models.cafe_payout import CafePayout, CafePayoutStatus
from app.models.platform_fee import PlatformFee
from app.models.promotion import OfferCampaign, Promotion
from app.models.user import User

IST = timezone(timedelta(hours=5, minutes=30))
DEFAULT_RAZORPAY_RATE = 2.36  # 2% + 18% GST on the fee, the standard card/UPI-QR rate


def _d(ts: datetime) -> date:
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    return ts.astimezone(IST).date()


def _bucket(d: date, g: str) -> date:
    if g == "week":
        return d - timedelta(days=d.weekday())
    if g == "month":
        return d.replace(day=1)
    return d


def _next(d: date, g: str) -> date:
    if g == "day":
        return d + timedelta(days=1)
    if g == "week":
        return d + timedelta(days=7)
    return date(d.year + (d.month // 12), d.month % 12 + 1, 1)


def _label(d: date, g: str) -> str:
    if g == "month":
        return d.strftime("%b %y")
    return f"{d.day} {d.strftime('%b')}"


def _r(x: float) -> float:
    return round(float(x), 2)


async def money_overview(
    db: AsyncSession, range_key: str = "30d", start: Optional[date] = None, end: Optional[date] = None,
    granularity: str = "auto", razorpay_rate: float = DEFAULT_RAZORPAY_RATE,
) -> dict:
    today = datetime.now(IST).date()
    rows = (await db.execute(
        select(
            Booking.created_at, Booking.gamer_id, Booking.total_amount, Booking.gateway_fee, Booking.base_amount,
            Booking.discount_amount, Booking.khelo_discount, Booking.first_booking_offer,
            Cafe.id, Cafe.name, Cafe.city,
            PlatformFee.owner_settlement_amount, PlatformFee.fee_percentage_applied, PlatformFee.settlement_status,
            OfferCampaign.khelo_funded,
        )
        .select_from(Booking)
        .join(Cafe, Cafe.id == Booking.cafe_id)
        .outerjoin(PlatformFee, PlatformFee.booking_id == Booking.id)
        .outerjoin(Promotion, Promotion.id == Booking.promotion_id)
        .outerjoin(OfferCampaign, OfferCampaign.id == Promotion.campaign_id)
        .where(not_demo_booking(), Booking.status.in_(REDEEMED_STATUSES))
    )).all()

    recs = []
    for (created, gamer, total, gfee, base, disc, kdisc, first, cid, cname, ccity, share, pct, settle, funded) in rows:
        total = float(total or 0)
        share_f = float(share) if share is not None else float(base or 0) - float(disc or 0)
        addback = float(disc or 0) if funded else 0.0
        rz = total * razorpay_rate / 100
        waived = (total * float(pct or 0) / 100) if first else 0.0
        recs.append({
            "d": _d(created), "gamer": gamer, "paid": total, "fee": float(gfee or 0), "share": share_f, "add": addback,
            "rz": rz, "drop": float(kdisc or 0), "waived": waived, "cafe": str(cid), "name": cname, "city": ccity,
            "pocket": total - share_f - addback - rz, "settled": settle == "settled",
        })

    first_day = min((r["d"] for r in recs), default=today)
    if range_key == "all":
        s, e = first_day, today
    elif range_key == "custom" and start and end:
        s, e = start, min(end, today)
    else:
        days = {"7d": 7, "30d": 30, "90d": 90}.get(range_key, 30)
        s, e = today - timedelta(days=days - 1), today
    if s > e:
        s = e
    span = (e - s).days + 1
    g = granularity if granularity in ("day", "week", "month") else ("day" if span <= 31 else "week" if span <= 200 else "month")

    cur = [r for r in recs if s <= r["d"] <= e]

    def tot(rs):
        paid = sum(r["paid"] for r in rs)
        return {
            "bookings": len(rs), "customerPaid": _r(paid), "bookingFees": _r(sum(r["fee"] for r in rs)),
            "priceDrops": _r(sum(r["drop"] for r in rs)), "razorpay": _r(sum(r["rz"] for r in rs)),
            "rewards": _r(sum(r["add"] for r in rs)), "cafeShare": _r(sum(r["share"] for r in rs)),
            "pocket": _r(sum(r["pocket"] for r in rs)), "waivedFees": _r(sum(r["waived"] for r in rs)),
        }

    t = tot(cur)
    t["pocketPerBooking"] = _r(t["pocket"] / t["bookings"]) if t["bookings"] else 0.0
    t["avgBooking"] = _r(t["customerPaid"] / t["bookings"]) if t["bookings"] else 0.0
    gamers = {}
    for r in cur:
        gamers[r["gamer"]] = gamers.get(r["gamer"], 0) + 1
    t["payingPlayers"] = len(gamers)
    t["repeatRate"] = _r(sum(1 for c in gamers.values() if c > 1) / len(gamers) * 100) if gamers else 0.0

    # The period just before this one, same length, for "up/down from".
    prev = None
    if range_key != "all":
        ps, pe = s - timedelta(days=span), s - timedelta(days=1)
        pt = tot([r for r in recs if ps <= r["d"] <= pe])
        prev = {"bookings": pt["bookings"], "customerPaid": pt["customerPaid"], "pocket": pt["pocket"]}

    # Time series, every bucket present so gaps show as zero.
    users = (await db.execute(select(User.created_at).where(not_demo_user(), User.created_at.is_not(None)))).scalars().all()
    udays = [_d(u) for u in users]
    series = []
    b = _bucket(s, g)
    while b <= e:
        nb = _next(b, g)
        inb = [r for r in cur if b <= r["d"] < nb]
        series.append({
            "bucket": b.isoformat(), "label": _label(b, g), "bookings": len(inb),
            "customerPaid": _r(sum(r["paid"] for r in inb)), "pocket": _r(sum(r["pocket"] for r in inb)),
            "newPlayers": sum(1 for u in udays if b <= u < nb and s <= u <= e),
        })
        b = nb

    cafes: dict[str, dict] = {}
    for r in cur:
        c = cafes.setdefault(r["cafe"], {"cafe": r["name"], "city": r["city"], "bookings": 0, "customerPaid": 0.0, "pocket": 0.0})
        c["bookings"] += 1
        c["customerPaid"] += r["paid"]
        c["pocket"] += r["pocket"]
    top = sorted(cafes.values(), key=lambda c: (-c["pocket"], -c["bookings"]))[:8]
    for c in top:
        c["customerPaid"], c["pocket"] = _r(c["customerPaid"]), _r(c["pocket"])

    # What happened to bookings that did not go through, in this period.
    lost = (await db.execute(
        select(Booking.status, func.count(Booking.id)).where(not_demo_booking(), Booking.status.in_([BookingStatus.CANCELLED, BookingStatus.NO_SHOW]),
                                                              func.date(Booking.created_at) >= s - timedelta(days=1), func.date(Booking.created_at) <= e + timedelta(days=1))
        .group_by(Booking.status)
    )).all()
    cancelled = sum(n for st, n in lost if st == BookingStatus.CANCELLED)

    # Cash picture, all time: what cafés are still owed, and what Razorpay still has to send.
    paid_out = float((await db.execute(select(func.sum(CafePayout.amount)).where(CafePayout.status == CafePayoutStatus.PAID))).scalar() or 0)
    all_share = sum(r["share"] + r["add"] for r in recs)
    players_total = (await db.execute(select(func.count(User.id)).where(not_demo_user()))).scalar() or 0
    new_players = sum(1 for u in udays if s <= u <= e)

    # Cafés are paid the same day out of KHEL-O's own pocket, before Razorpay settles. So:
    #   in bank now      = money Razorpay has settled, less its cut, less EVERY café share already handed over
    #   waiting on Razorpay = money players paid that is not yet settled, less Razorpay's cut
    #   in bank now + waiting on Razorpay = In your pocket (all time)
    settled_net = sum(r["paid"] - r["rz"] for r in recs if r["settled"])
    waiting_net = sum(r["paid"] - r["rz"] for r in recs if not r["settled"])
    handed_over = sum(r["share"] + r["add"] for r in recs)
    cash = {
        "inBankNow": _r(settled_net - handed_over),
        "waitingOnRazorpay": _r(waiting_net),
        "fronted": _r(sum(r["share"] + r["add"] for r in recs if not r["settled"])),
        "handedToCafes": _r(handed_over),
        "payoutsNotLogged": _r(max(handed_over - paid_out, 0)),
        "loggedPayouts": _r(paid_out),
        "pocketAllTime": _r(sum(r["pocket"] for r in recs)),
    }

    return {
        "range": {"key": range_key, "start": s.isoformat(), "end": e.isoformat(), "days": span, "granularity": g, "firstDay": first_day.isoformat()},
        "razorpayRatePct": razorpay_rate,
        "totals": t,
        "previous": prev,
        "series": series,
        "topCafes": top,
        "players": {"total": players_total, "newInRange": new_players, "cancelledInRange": cancelled},
        "cash": cash,
    }
