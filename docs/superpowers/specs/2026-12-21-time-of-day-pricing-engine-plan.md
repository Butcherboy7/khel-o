# Option B: the booking engine charges by time of day (plan, not built)

Status: idea only. Option A (shipped with the owner one-door work) records the owner's time-of-day and weekend prices and shows them on the café page. Bookings still charge one price per hour. This note is what it would take to make the engine charge them.

## Why wait
- Production has **no time-of-day prices stored anywhere** today (read-only check, 21 Dec 2026). We do not yet know how many cafés really use them.
- Option A collects exactly that evidence. After a few weeks, count cafés with `cafes.time_prices` set. If it is a handful, keep it as display only.

## What would change if we build it
1. **Data**: turn `cafes.time_prices` (display shape: slots + one row per type) into a rule table the engine reads: `tier_id, days (weekday|weekend|all), start, end, price_per_hour`. Owner edits it in the owner portal Pricing screen, not only in the details form.
2. **Quote**: `pricing_service` quotes by walking the booked window in 30-minute pieces and using the rule that covers each piece, falling back to the tier's normal hourly price. One function, used by the quote, checkout, drops and the owner "new booking" screen.
3. **Package prices** (3 hr, 5 hr, day pass) stay a flat price and win over the walk when set. Short prices (15/30 min) stay flat too.
4. **Cross-midnight slots** (6 PM–2 AM) are split at midnight so the weekday/weekend boundary is right.
5. **Display**: the café card "Starts at" becomes the lowest price across rules, with the table already on the page.
6. **Money paths to re-test**: platform fee base, first-booking-free, offers/discounts, refunds, owner settlement, counter POS rates, drops. Each takes the quoted subtotal; none should read `price_per_hour` directly (grep before starting).

## Risks
- A café that states a slot price but then never keeps it current leads to wrong charges. Owner must be able to see "this changes what gamers pay" and switch it off.
- Any code reading `price_per_hour` directly would disagree with the quote.

## Build order if we go
Read-only audit of every `price_per_hour` read → rule table + migration → pricing_service walk + tests (weekday/weekend, cross-midnight, packages) → owner Pricing screen → dev QA with a real café → promote.
