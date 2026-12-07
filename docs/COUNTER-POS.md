# Counter (point of sale)

Owner page `/owner/counter`: floor, Today's list, Close day, Excel, lessons. Built 2026-11-30 on `feat/counter-pos`.

## How it fits with the rest of KHEL-O
- **One seat maths.** Walk-ins live in `counter_sessions` (not `bookings`, so no gamer account is needed). `BookingRepository.get_overlapping_bookings_count` adds `counter_service.online_pressure`, so Khelo, drops and the Counter all count the same seats. A café's walk-in machines (`total_seats - app_bookable_seats`) are used first; only the overflow reduces what customers can book online.
- **Starting a walk-in** locks the tier row (same lock as online booking), then refuses when the peak load in that window (online + drops + other walk-ins + this one) would pass the physical machines. A machine can never carry two overlapping walk-ins.
- **Machines.** `hardware_tier_units` are used when the owner made them; otherwise machines are numbered `1..total_seats`. The Counter never creates units (that would flip the tier's pooled-vs-individual tracking).
- **Khelo bookings on the floor** are projected onto free machines (first free by label) when due within 60 minutes. It is a hint, not a lock. Check-in uses the existing `/owner/bookings/{id}/checkin`.
- **Money.** `total = sum(bills) + sales`; `collected = cash + upi + card + khelo online`; `still_to_collect = bills - paid`; the tally difference must be 0 (tests assert it). Prepaid then discounted/shorter stay writes a negative `refund` payment so it still balances. Advance taken for a future hold is in the drawer but not in today's sales.
- **Excel** (`counterExcel.ts`) is a clone of the café's own HYD DAY SHEET workbook: exact sheet names, headers (quirks included), date/time formats, and Day Sheet SUMIF formulas. It writes only sales sheets.

## Edge cases handled
midnight crossover (a session that started before midnight keeps its machine and seat), a held entry that cannot start on a machine in use, group start is all-or-nothing, 5-minute overstay grace then 15-minute steps, extend on a time-up session, undo for start/end/delete (soft delete), phone cleaning (+91, spaces), another café's staff cannot touch a session, close day refused while someone is playing.

## Known gaps / next
- Excel "Khelo" money is placed in UPI and the MODE text `Khelo`; the Day Sheet `CASH SHORTAGE` ignores the café's separate expense sheet. Confirm with the owner.
- Walk-in sessions are not in the admin analytics or payouts (money is the café's own; KHEL-O only guards seats).
- Editing a finished entry's times is not supported: delete and re-add.
- Alembic: `101` chains after `100`. If another branch also adds a revision after 100, add a merge revision.


## Set aside for later (alembic 102)

**The rule: Khelo stays the front door.** The Counter fills the gaps around online booking. It never competes with it.

### Reservations (free, for people the café knows)
- Tap a free machine, pick **Tomorrow** or any day up to 30 days ahead. The sheet then asks **Who is it for?** (owner, friend, regular, other). A name is required unless it is the owner.
- No money is taken for a later day (the server refuses `NO_ADVANCE_PAY`). The sheet explains this and has a **Copy my Khelo link** button, so a customer who wants to pay ahead books on Khelo.
- At most half of a setup's machines can be reserved at the same moment (`TOO_MANY_RESERVED`). To close a whole setup, use an event hold, where customers see the reason.
- A held walk-in or reservation nobody came for stops blocking 15 minutes after its start time (`held_released`), so the seat goes back to Khelo booking. It stays in the list as "Did not come".
- They use the same seat maths as every other walk-in (a paid Khelo booking always wins).

### Event holds (customers see the reason)
- Counter > **Hold for an event**, or the ⋯ menu on a setup. Pick the day, from/until, the setups (or only some machines), a reason, and whether customers see why.
- Table `counter_holds`. Holds feed `counter_intervals`, so online booking (`online_pressure`), the slot strip ("Event"), the start guard and the floor all respect them. Online seats are lost only past the machines kept for walk-ins, same as any walk-in.
- A hold never cancels anyone. If a paid Khelo booking or a customer is in the way, it refuses (`HOLD_CONFLICT`) and says who. Cancel from the **Upcoming** tab.
- Customer side: `GET /cafes/{id}/availability` adds `keptForEvents` (only holds with "tell customers why") and counts all holds in `bookedSlots`. The booking screen shows "Tekken night: 4 PS5 are kept for this, 4 PM to 9 PM".

### Floor
- Setup header = icon (same family as the customer side) + name + price per hour + ⋯ menu (Rename, Change price, Hold for an event).
- Rename is `PATCH /owner/counter/setups/{id}`: one name everywhere, customers included. Different seating or price = separate setups (PS5 Sofa, PS5 Bean bags), each with its own price.
- Free tiles show **Free until** the next held customer or event on that machine, and the length buttons that would overrun it are greyed out.
- New tab **Upcoming**: event holds and reservations, with cancel/remove.

### Known gaps
- A hold covers one day. A multi-day event needs one hold per day.
- "Free until" knows about holds and reservations on that machine, not about a Khelo booking (those are not tied to one machine). The server still refuses an overlap.
- The lessons do not cover reservations or holds yet.
