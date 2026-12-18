"""Where KHEL-O is leaking customers and cafés, in the order an admin should act. Read-only.

Each check returns a count, one plain line on why it matters, where to fix it, and the first few
names behind the number so the admin can act without hunting. Empty checks are left out.
Levels: "now" = someone is waiting or money is slipping; "today" = warm leads cooling; "week" = growth and data.
"""
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

GOOD = "('confirmed','completed','checked_in')"
# Paid bookings, including ones the café never checked in (shown as no_show).
PAID = "('confirmed','completed','checked_in','no_show')"
# Real gamers only: no staff, owner or intern accounts, no test addresses.
REAL = ("not exists (select 1 from user_roles ur where ur.user_id=u.id and ur.role::text not in ('gamer','GAMER'))"
        " and u.email not ilike '%@khel-o.com' and u.email not ilike '%test%' and u.email not ilike '%example.com'")


async def _rows(db: AsyncSession, sql: str) -> list[Any]:
    return list((await db.execute(text(sql))).all())


async def _one(db: AsyncSession, sql: str) -> Any:
    return (await db.execute(text(sql))).first()


def _p(v: Any) -> str:
    s = (v or "").strip()
    return "" if not s or s.startswith("+910000") else s


async def priorities(db: AsyncSession) -> list[dict]:
    """Postgres only (DISTINCT ON, intervals, enum casts). Other databases get an empty list."""
    if db.bind.dialect.name != "postgresql":
        return []
    out: list[dict] = []

    def add(key: str, level: str, title: str, why: str, count: int, href: str, rows: list[dict]) -> None:
        if count:
            out.append({"key": key, "level": level, "title": title, "why": why, "count": int(count), "href": href, "rows": rows[:20]})

    # 1. Gamers waiting for a yes on a slot request.
    reqs = await _rows(db, """
        select u.full_name, coalesce(r.phone, u.phone_number), c.name, r.session_date, r.start_time, r.created_at, 'GTA 6' from gta6_slot_requests r
          join users u on u.id=r.user_id join cafes c on c.id=r.cafe_id where r.status='requested'
        union all
        select u.full_name, coalesce(r.phone, u.phone_number), c.name, r.session_date, r.start_time, r.created_at, 'Booking soon' from lead_slot_requests r
          join users u on u.id=r.user_id join cafes c on c.id=r.cafe_id where r.status='requested'
        order by 6""")
    add("slot_requests", "now", "Gamers waiting for a slot answer",
        "Answer in the app, or send them your own slot link on WhatsApp before the request expires.",
        len(reqs), "/admin/gta6-requests",
        [{"label": r[0] or "Gamer", "detail": f"{r[6]} · {r[2]} · {r[3]:%a %d %b} {str(r[4])[:5]}", "phone": _p(r[1])} for r in reqs])

    # 2. Started paying and did not finish (last 7 days), not counting people who paid later.
    unpaid = await _rows(db, f"""
        select distinct on (u.id) u.full_name, u.phone_number, c.name, b.total_amount, b.created_at from bookings b
          join users u on u.id=b.gamer_id join cafes c on c.id=b.cafe_id
         where b.status::text in ('pending_payment','failed') and b.created_at > now()-interval '7 days' and {REAL}
           and not exists (select 1 from bookings b2 where b2.gamer_id=b.gamer_id and b2.status::text in {GOOD} and b2.created_at >= b.created_at)
         order by u.id, b.created_at desc""")
    add("unpaid", "now", "Started paying, didn't finish",
        "They chose a café and a time. A WhatsApp asking what went wrong often saves the booking.",
        len(unpaid), "/admin/bookings",
        [{"label": r[0] or "Gamer", "detail": f"{r[2]} · ₹{int(r[3] or 0)}", "phone": _p(r[1])} for r in unpaid])

    # 3. Signed in, opened booking, never paid (7 days).
    browsed = await _rows(db, f"""
        select u.full_name, u.phone_number, max(c.name), max(e.created_at) from analytics_events e join users u on u.id=e.user_id
          left join cafes c on c.id=e.cafe_id
         where e.event_type='booking_flow_started' and e.created_at > now()-interval '7 days'
           and not exists (select 1 from bookings b where b.gamer_id=u.id and b.created_at >= e.created_at - interval '1 hour') and {REAL}
         group by u.id, u.full_name, u.phone_number order by max(e.created_at) desc""")
    add("browsed", "today", "Opened booking, never got to pay",
        "Signed-in gamers who looked at slots and left. Ask what stopped them (price, time, café).",
        len(browsed), "/admin/users",
        [{"label": r[0] or "Gamer", "detail": r[2] or "", "phone": _p(r[1])} for r in browsed])

    # 3b. Gamers who tapped "Hold on WhatsApp" / "What's stopping you?" (2 days): the warmest leads after a payment attempt.
    holds = await _rows(db, """
        select distinct on (coalesce(e.user_id::text, e.session_id)) u.full_name, u.phone_number, c.name,
               e.event_metadata->>'action', e.event_metadata->>'reason', e.created_at
          from analytics_events e left join users u on u.id=e.user_id left join cafes c on c.id=e.cafe_id
         where e.event_type='ui_action' and e.event_metadata->>'action' in ('wa_hold','bk_stuck')
           and e.created_at > now()-interval '2 days' and coalesce((e.event_metadata->>'internal')::text,'') not in ('true','1')
         order by coalesce(e.user_id::text, e.session_id), e.created_at desc""")
    holds.sort(key=lambda r: r[5], reverse=True)
    add("holds", "now", "Gamers who asked for help booking",
        "They tapped 'Hold on WhatsApp' or told us what stopped them. Send a slot link while they still want to play.",
        len(holds), "/admin",
        [{"label": r[0] or "Visitor (not signed in)", "detail": f"{r[2] or 'a café'} · {'WhatsApp hold' if r[3] == 'wa_hold' else 'stuck: ' + (r[4] or '?')}", "phone": _p(r[1])} for r in holds])

    # 3d. Why people leave the booking screen (7 days): the last thing they saw, and what they told us.
    left = await _rows(db, """
        select case
                 when e.event_metadata->>'action'='bk_stuck' then 'Told us: ' || coalesce(e.event_metadata->>'reason','?')
                 when coalesce(e.event_metadata->>'blocked','') <> '' then 'Pay was blocked: ' || (e.event_metadata->>'blocked')
                 when coalesce(e.event_metadata->>'error','') <> '' then 'Saw an error: ' || left(e.event_metadata->>'error', 60)
                 when coalesce(e.event_metadata->>'time','') = '' then 'Left before picking a time'
                 when (e.event_metadata->>'signedIn') = 'false' then 'Picked a time, not signed in'
                 else 'Picked a time, signed in, still left' end as why,
               count(distinct e.session_id)
          from analytics_events e
         where e.event_type='ui_action' and e.event_metadata->>'action' in ('bk_left','bk_stuck')
           and e.created_at > now()-interval '7 days'
           and coalesce(e.event_metadata->>'internal','') not in ('true','1') and coalesce(e.event_metadata->>'bot','') not in ('true','1')
         group by 1 order by 2 desc""")
    add("booking_exits", "today", "Why people left the booking screen (7 days)",
        "The last thing each visitor saw before leaving without paying. Fix the biggest line first.",
        sum(r[1] for r in left), "/admin",
        [{"label": r[0].replace("_", " "), "detail": f"{r[1]} visitors", "phone": ""} for r in left])

    # 3c. Win back: paid once, nothing since, 5-30 days ago.
    back = await _rows(db, f"""
        select u.full_name, u.phone_number, max(c.name), max(b.session_date) from bookings b
          join users u on u.id=b.gamer_id join cafes c on c.id=b.cafe_id
         where b.status::text in {PAID} and c.name not ilike 'level up arena%' and {REAL}
         group by u.id, u.full_name, u.phone_number
        having max(b.session_date) < current_date-5 and max(b.session_date) > current_date-30
         order by max(b.session_date) desc""")
    add("win_back", "today", "Played once, never came back",
        "Nobody has booked twice yet. WhatsApp them a slot for this week (a squad or a small 'welcome back' price).",
        len(back), "/admin/bookings",
        [{"label": r[0] or "Gamer", "detail": f"{r[2]} · last played {r[3]:%d %b}", "phone": _p(r[1])} for r in back])

    # 4. Founder asked to call (intern ticked it).
    fc = await _rows(db, """
        select distinct on (c.id) c.name, c.address_line2, coalesce(c.lead_owner_phone, c.phone_number), l.note, u.full_name from lead_call_logs l
          join cafes c on c.id=l.cafe_id join acquisition_records r on r.cafe_id=c.id left join users u on u.id=l.admin_id
         where (l.meta->>'founderCall')='true' and r.review_state not in ('published') and r.stage<>'published' and l.created_at > now()-interval '21 days'
         order by c.id, l.created_at desc""")
    add("founder_call", "now", "Cafés that need you on the phone",
        "The intern says the owner needs the founder to close it.", len(fc), "/admin/acquisition/activity",
        [{"label": r[0], "detail": f"{r[1] or ''} · {r[4] or ''}: {(r[3] or '')[:80]}", "phone": _p(r[2])} for r in fc])

    # 5. Interested cafés not sent for approval yet.
    hot = await _rows(db, """
        select c.name, c.address_line2, coalesce(c.lead_owner_phone, c.phone_number), u.full_name,
               extract(day from now()-coalesce(c.lead_last_contacted_at, r.updated_at))::int, coalesce(json_array_length(r.draft->'photos'),0)
          from acquisition_records r join cafes c on c.id=r.cafe_id left join users u on u.id=r.assigned_to
         where r.interest='interested' and r.review_state in ('none','changes_requested') and not r.is_practice and r.stage<>'published'
         order by c.lead_last_contacted_at nulls first""")
    stale = len([r for r in hot if (r[4] or 0) >= 2])
    add("interested", "today", "Cafés that said yes, not listed yet",
        f"Get photos and the price card while they're warm. {stale} have gone quiet for 2+ days." if stale else "Get photos and the price card while they're warm.",
        len(hot), "/admin/acquisition/activity",
        [{"label": r[0], "detail": f"{r[1] or ''} · {r[3] or ''} · {r[4] or 0}d since contact · {r[5]} photos", "phone": _p(r[2])} for r in hot])

    # 6. Intern follow-ups that are overdue.
    over = await _rows(db, """
        select c.name, t.kind, t.note, u.full_name, extract(day from now()-t.due_at)::int from acquisition_tasks t
          join cafes c on c.id=t.cafe_id left join users u on u.id=t.assigned_to
          join acquisition_records r on r.cafe_id=c.id
         where t.status='open' and t.due_at < now() - interval '3 hours' and not r.is_practice order by t.due_at""")
    add("overdue", "today", "Follow-ups the intern missed",
        "Promised call backs and photo chases that are past due.", len(over), "/admin/acquisition/activity",
        [{"label": r[0], "detail": f"{r[3] or ''} · {r[2] or r[1]} · {r[4]}d late", "phone": ""} for r in over])

    # 7. Owner intros and café tips from gamers, not handled.
    intros = await _rows(db, "select cafe_name, area, owner_name, owner_phone from owner_intros where status='new' order by created_at")
    add("intros", "today", "Gamers who know a café owner",
        "Warm intros are the easiest cafés to sign. Call the owner and say who sent you.", len(intros), "/admin/leads#owner-intros",
        [{"label": r[0], "detail": f"{r[1] or ''} · owner {r[2] or ''}", "phone": _p(r[3])} for r in intros])
    sugg = await _rows(db, "select cafe_name, city, cafe_phone, suggester_name from cafe_suggestions where status='new' order by created_at")
    add("suggestions", "week", "Cafés gamers suggested",
        "Add them to the intern list.", len(sugg), "/admin/cafe-suggestions",
        [{"label": r[0], "detail": f"{r[1] or ''} · from {r[3] or 'a gamer'}", "phone": _p(r[2])} for r in sugg])

    # 8. Support and contact messages waiting.
    sup = await _rows(db, "select subject, created_at from support_tickets where status::text not in ('RESOLVED','CLOSED','resolved','closed') order by created_at")
    msg = await _rows(db, "select name, message from contact_messages where status::text in ('new','NEW','open','OPEN') order by created_at")
    add("support", "now", "Messages nobody answered",
        "Support tickets and contact-form messages.", len(sup) + len(msg), "/admin/support",
        [{"label": r[0], "detail": "Support ticket", "phone": ""} for r in sup] + [{"label": r[0], "detail": (r[1] or "")[:80], "phone": ""} for r in msg])

    # 9. Live cafés with no paid booking in 30 days.
    cold = await _rows(db, f"""
        select c.name, c.address_line2, c.city, (select max(b.created_at)::date from bookings b where b.cafe_id=c.id and b.status::text in {PAID})
          from cafes c where c.is_active and not c.is_lead_listing and c.name not ilike 'level up arena%' and c.name not ilike '%demo%'
           and not exists (select 1 from bookings b where b.cafe_id=c.id and b.status::text in {PAID} and b.created_at > now()-interval '30 days')
         order by 1""")
    live = await _one(db, "select count(*) from cafes where is_active and not is_lead_listing and name not ilike 'level up arena%' and name not ilike '%demo%'")
    add("cold_cafes", "week", "Live cafés with no bookings in 30 days",
        f"{len(cold)} of {live[0] if live else '?'} live cafés got nothing from KHEL-O this month. They will stop answering. Send them gamers or an offer.",
        len(cold), "/admin/cafes",
        [{"label": r[0], "detail": f"{r[1] or r[2] or ''} · last booking {r[3] or 'never'}", "phone": ""} for r in cold])

    # 10. No-shows: either players skip, or cafés never tap check-in (both break the numbers).
    ns = await _rows(db, """
        select c.name, count(*) from bookings b join cafes c on c.id=b.cafe_id
         where b.status::text='no_show' and b.created_at > now()-interval '30 days' group by c.name order by 2 desc""")
    tot = await _one(db, "select count(*) from bookings where created_at > now()-interval '30 days' and status::text in ('no_show','confirmed','completed','checked_in')")
    add("no_shows", "week", "Bookings the café never checked in",
        f"{sum(r[1] for r in ns)} of {tot[0] if tot else '?'} bookings this month show 'no show' because the café didn't scan the QR. Ask cafés to scan it, so you know who really came.",
        sum(r[1] for r in ns), "/admin/bookings",
        [{"label": r[0], "detail": f"{r[1]} no-shows", "phone": ""} for r in ns])

    # 11. Booking soon cafés gamers are waiting for, nobody has called.
    wl = await _rows(db, """
        select c.name, c.address_line2, count(w.id) n from cafe_waitlist w join cafes c on c.id=w.cafe_id
          left join acquisition_records r on r.cafe_id=c.id
         where c.is_lead_listing and w.unsubscribed_at is null and coalesce(r.stage,'not_contacted') in ('not_contacted','no_answer')
         group by c.id, c.name, c.address_line2 order by n desc""")
    add("demand", "week", "Cafés gamers want, nobody called",
        "Gamers asked to be told when these open. Call these first: you can say 'your customers are asking for you'.",
        len(wl), "/admin/acquisition/interns",
        [{"label": r[0], "detail": f"{r[1] or ''} · {r[2]} gamers waiting", "phone": ""} for r in wl])

    # 12. Data we fail to collect on new sign-ups.
    d = await _one(db, """
        select count(*), count(*) filter (where coalesce(phone_number,'')='' or phone_number like '+910000%'),
               count(*) filter (where city is null or city=''), count(*) filter (where acquisition_source is null)
          from users where role::text in ('gamer','GAMER') and created_at > now()-interval '30 days' and deleted_at is null""")
    if d and d[0]:
        n = d[0]
        pct = lambda x: round(100 * x / n)  # noqa: E731
        worst = max(d[1], d[2], d[3])
        add("data", "week", "Missing details on new sign-ups (30 days)",
            f"Of {n} new gamers: {pct(d[1])}% no phone, {pct(d[2])}% no city, {pct(d[3])}% unknown source. Without these you can't follow up or know which ads work.",
            worst, "/admin/users",
            [{"label": "No phone number", "detail": f"{d[1]} of {n}", "phone": ""}, {"label": "No city", "detail": f"{d[2]} of {n}", "phone": ""},
             {"label": "Don't know where they came from", "detail": f"{d[3]} of {n}", "phone": ""}])

    # 13. The untouched pipeline.
    pipe = await _one(db, "select count(*), count(*) filter (where lead_last_contacted_at is null) from cafes where is_lead_listing")
    if pipe and pipe[1]:
        add("pipeline", "week", "Booking soon cafés never contacted",
            f"{pipe[1]} of {pipe[0]} cafés on the list have never been called. Assign the ones with gamers waiting first.",
            pipe[1], "/admin/acquisition/interns", [])

    order = {"now": 0, "today": 1, "week": 2}
    out.sort(key=lambda x: order[x["level"]])
    return out
