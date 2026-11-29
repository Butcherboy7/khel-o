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
