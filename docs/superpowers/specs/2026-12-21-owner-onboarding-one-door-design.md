# Owner onboarding: one door, one form, one loop

Date: 2026-12-21
Status: design, awaiting the founder's review. Do not build until he says so.
Branch base: `release/intern-areas` (details form v3, dev qa417).

## 1. Why

Prod today (read-only queries, 2026-12-21):

- 31 cafés have a real owner account (not test or KHEL-O). Every one applied through the old Profile → "Own a gaming café?" → `/partner` → `/owner/onboarding` wizard (6 steps, bank and business verification first). **None of them has an acquisition record**, so interns and the admin acquisition pages never see them.
  - 3 wait for approval: SAGE MODE, Saleems, Zoltrex.
  - 4 are stuck drafts with 0 setups (GAMERS DOMAIN, Nyrez and 2 junk/test names).
  - 8 verified, 8 rejected, 8 suspended.
- 16 cafés are "interested" after an intern call; the details form was sent to 0 of them.
- The details form (`/details/<token>`) needs no login, so we cannot push to the owner, and nobody is locked to the café.
- Real price shapes on live cafés (Level Up Arena excluded, it is the fake demo café):
  - Co-op extra per player: 8 of 9 console cafés, +₹50 to +₹120; max players 2, 3 or 4.
  - Rockstar: a 30-min price for 2 players (₹180).
  - 15/30-min prices: Rockstar, XQZ F1.
  - Bundles: AdamsDen PCs 3 hr ₹350 / 5 hr ₹550; XQZ PCs 3 hr ₹550 / 5 hr ₹800; XQZ PS5 11 hr ₹1,499 / ₹1,699.
  - AMD cards: AdamsDen RX 9060 XT and RX 7600 at different prices.
  - Snooker Syndicate: French pool, French snooker, English snooker.
  - Time-of-day or weekday/weekend prices: **none recorded**, and the booking engine cannot charge them.

## 2. Goals and success

1. Every café owner, whoever brought them in, fills the **same** details form.
2. Every application shows in admin (Interested list and Review queue) within seconds of submitting.
3. Owner, intern and admin always know whose move it is, and get told on their phone.
4. On approval, the owner's own account becomes the café's owner login. Nobody types a password for them.
5. Works on a 360×640 phone with no overlapping text, no sideways scroll, every tap target 44 px or more.

Measures (from data we already store, no new tracking):

- Form sent → submitted rate, per intern.
- Submitted → approved time, in hours.
- Number of change rounds per café.

## 3. Out of scope

- UPI ID, payment QR, bank details. These move to "Get paid" in the owner dashboard after approval (it exists: `PaymentQrField`).
- Sending WhatsApp messages automatically. Interns send from their own WhatsApp with a ready message, as today.
- Phone OTP sign-in.
- Charging bookings by time of day (option B, section 11 is only a sketch).

## 4. People and words

| Word | Meaning |
|---|---|
| Owner | Person filling the form for the café. May be owner, manager or partner. |
| Claimant | The signed-in account that submitted the form. Becomes the café owner on approval. |
| Intern | Assigned to the café's acquisition record (`assigned_to`). |
| Admin | Founder or anyone with the admin role. |
| Lead café | `cafes.is_lead_listing = true`, owned by a placeholder `@khel-o.com` user. |
| Self-applied | Café that came in through "Own a gaming café?" rather than an intern. |

## 5. Flow overview

```
Intern path                               Self path
intern logs "interested"                  Profile "Own a gaming café?" / /partner / /list-your-cafe
  -> Send form (WhatsApp, link)             -> sign in (Google, email fallback)
owner opens /details/<token> (no login)     -> name + city (+ area) -> café + record created
                     \                     /
                      details form (shared)
                      step 0 "Who do we call?"  ... step 7 hours
                      Review -> Submit (sign-in required here if not signed in)
                      -> "Get updates on your phone" (install + alerts)
                                |
             intern told -> checks -> Send to admin   (no intern: admins told, café shows "No intern")
                                |
             admin: Approve & publish  |  Ask for changes  |  Reject
                                |                 |
        ownership moves to claimant      owner told (push + bell), intern told,
        owner told "You're approved"     form reopens on the steps to fix
        admin "Go live" stays separate   24 h no fix -> intern task "Nudge owner"
                                         owner resubmits -> intern told -> loop
```

## 6. Data model

One migration (next revision after `vis127_player_about`). No new tables.

`acquisition_records`:

| Column | Type | Notes |
|---|---|---|
| `source` | `String(12)`, default `'intern'` | `'intern'` or `'self'`. Backfill `'intern'`. |
| `claimant_user_id` | FK `users.id`, nullable, indexed | Set at submit. |
| `claimed_at` | timestamptz, nullable | |
| `handed_over_at` | timestamptz, nullable | Set when ownership moves. |

`research.ownerForm` (JSON, existing) gains:

- `contact`: `{ name, role: owner|manager|partner, whatsapp, phone, phoneSameAsWhatsapp }`.
- `fixSteps`: list of step keys the admin's notes point at (derived, for the owner's screen).
- `installedAt`, `alertsOnAt`: last time the owner said yes, for the intern's card.

Prices: no column changes. Everything maps onto existing `hardware_tiers` fields:

| Form answer | Tier field |
|---|---|
| `lengths["15"]`, `lengths["30"]` | `price_15m`, `price_30m` |
| `lengths["120"]`, `["180"]`, `["300"]`, full day | `length_prices` (`{"<minutes>": price}`); full day also sets `max_booking_minutes` if it is the longest length |
| `coop.mode = same` | `coop_enabled = true`, `coop_extra_player_price = 0` |
| `coop.mode = each` | `coop_enabled = true`, `coop_extra_player_price = price_per_hour` |
| `coop.mode = extra` | `coop_enabled = true`, `coop_extra_player_price = coop.extra` |
| `coop.max` (2–4) | `coop_max_players` |
| `coop.price30` | `coop_price_30m` |
| time bands (section 9.4) | `attributes["timePrices"]` (JSON, exists) |

## 7. Backend

### 7.1 Self-apply: `POST /api/v1/owner-form/self-apply` (signed-in user)

Body: `{ cafeName, city, area?, mapsUrl? }`.

1. If the user already has a record as claimant (any state but rejected), return that record's token. No duplicates per person.
2. Run the existing duplicate check (`acquisition_actions`, same matcher interns use).
   - Match is a **lead café** with no claimant: attach to that record (its `source` is kept), set the claimant, return its token.
   - Match is a lead café **with another claimant**: 409 "Someone already applied for this café. We'll call you." and alert admins.
   - Match is a **live café**: 409 "This café is already on KHEL-O. Ask its owner, or tell us if that's wrong." with a WhatsApp help link.
3. Otherwise create the café exactly like the intern "Add café" path (placeholder owner, `is_lead_listing = true`, `is_active = false`, `lead_sources = ["self"]`) and a record with `source = 'self'`, `assigned_to = null`, `interest = 'interested'`, and the claimant set to this user right away (they are already signed in).
4. Return `{ token, url }`. Frontend goes straight to `/details/<token>`.

Rate limit: 3 self-applies per user per day (new check on records where `claimant_user_id = user`, created in the last 24 h).

### 7.2 Submit needs a signed-in claimant

`POST /owner-form/{token}/submit` takes an optional bearer token.

- No account: 401 `SIGN_IN_TO_SUBMIT`. Answers are saved first (the frontend calls save before submit), so nothing is lost.
- Signed in:
  - If the record has no claimant: set `claimant_user_id`, `claimed_at`.
  - If it has a **different** claimant: still save, but add a note "Second person submitted: <email>" to the record and alert admins. Claimant does not change silently.
- Strict validation adds the contact step: name required, WhatsApp must be a valid Indian mobile (`_good_phone`), calling number required unless `phoneSameAsWhatsapp`.
- `to_draft_patch` writes contact to `ownerContact` in the draft (owner name, role, phones). On publish, the publisher sets `cafes.phone_number` to the calling number when the café still has the placeholder phone.

### 7.3 Who is told, and how

One helper, `onboarding_notify.tell(db, user_ids, title, body, link, dedupe_key)`. It writes a `Notification` row (bell) and calls `PushService.send_to_users`. It replaces the two near-duplicate `_tell_intern` / `tell_intern` helpers.

| Event | To | Title | Link |
|---|---|---|---|
| Owner submits (first time) | intern, or all admins if no intern | "{café} filled the form" | intern café page |
| Owner resubmits after changes | intern / admins | "{café} fixed it" | intern café page |
| Intern sends to admin | admins (exists) | unchanged | review page |
| Admin asks for changes | claimant | "KHEL-O needs {n} small fixes" | `/details/<token>` |
| Admin asks for changes | intern (exists) | unchanged | café page |
| 24 h after changes, no resubmit | intern | "Nudge {owner}: not fixed yet" | café page |
| Admin approves | claimant | "You're approved! Your café dashboard is ready" | `/owner/dashboard` |
| Admin approves | intern (exists) | unchanged | |
| Admin rejects | claimant | "We can't list {café} right now" + reason | `/details/<token>` |
| Second claimant submits | admins | "Two people applied for {café}" | review page |

The 24 h nudge is a task (`acquisition_tasks.kind = 'nudge_owner'`, due +24 h), created by `request_changes` and closed by resubmit. Overdue tasks today only show in the intern's list; nothing pushes them. So a new script `scripts/run_owner_nudges.py` runs every 15 minutes from a new `deploy/cron/khelo-owner-nudges` (same pattern as `khelo-reminders`: `flock`, `docker exec`). It finds open `nudge_owner` tasks past due with no alert sent yet, notifies the intern (7.3 row), and marks `meta.alerted`. Installing the cron on prod is a manual step in the rollout (14).

### 7.4 Admin asks for changes → owner sees exactly what

`review_notes[].field` already exists. Map field to form step:

| Note field starts with | Step |
|---|---|
| `contact`, `owner` | contact |
| `setups`, `activities`, `price` | prices |
| `pricingExtras`, `offers` | specials |
| `gpu`, `games`, `controllers` | setup |
| `photos` | photos |
| `location`, `address`, `maps`, `description`, `amenities` | place |
| `hours` | hours |
| anything else | review screen |

`open_form` returns `{ reviewState, notes: [{step, message}], fixSteps }` when `review_state = 'changes_requested'`.

### 7.5 Approval hands over the café

New step inside `acquisition_review.publish`, after the listing publishes. A checkbox in the admin publish dialog, "Give this café to {claimant email}", is on by default when there is a claimant.

1. Refuse with 409 `CLAIMANT_OWNS_CAFE` if the claimant already owns another active café (`cafes.owner_id`). Admin sees "{email} already runs {other café}" and can publish without handover.
2. `cafes.owner_id = claimant`. Add `UserRoleMapping(cafe_owner)` if missing. Keep the gamer role. Do not change the user's active role; the owner switches to café owner from the "Open your café dashboard" button.
3. Placeholder user: `is_active = false` (kept, not deleted, so it can be reversed).
4. `cafes.email` ← claimant email if it is still the placeholder. Phone from contact (7.2).
5. `handed_over_at = now`, audit log `acq.handed_over`, notify (7.3).
6. **Not** done here: `is_lead_listing = false`. That stays on the admin "Go live" button (existing `go_live_cafe`), which also checks seats.

Undo: admin action "Take café back" sets owner back to the placeholder, re-activates it, and removes the role mapping if the user owns nothing else. Audit logged.

Self-applied cafés from before this change (not lead listings, real owners): see 7.7.

### 7.6 Old wizard retired

- `/partner` "Become a partner", Profile card, Home "Own a gaming café?", `/list-your-cafe` → all go to the new self-apply start (`/list-your-cafe`, rebuilt: sign in → café name, city, area → `/details/<token>`).
- `/owner/onboarding`: if the user has a record as claimant, redirect to their `/details/<token>`. Otherwise redirect to `/list-your-cafe`. The page file stays one release, then is deleted.
- `/owner/onboarding/submit` and `/draft` endpoints stay (owners mid-application), but nothing new links to them.

### 7.7 Bringing in the old applicants (prod data write: needs the founder's yes)

Script `scripts/ops/backfill_self_applied.py`, **dry run by default**, prints what it would do:

- 3 pending (SAGE MODE, Saleems, Zoltrex): create a record, `source='self'`, claimant = current owner, `review_state='submitted'`, draft built from their live tiers. They appear in the Review queue tagged "Applied before the new form". Their ownership is already real; approval uses the existing verify button, handover skipped.
- 4 drafts: create a record, `source='self'`, claimant = owner, `review_state='none'`, so they show in Interested with "Started, never finished". The intern can send them the new form link.
- Junk names ("re", "test_cafe"): listed for the founder to mark; not touched.

Run order: dry run on prod (read-only) → founder reads output → founder says yes → run with `--apply`.

## 8. Frontend: owner side

All screens: 360×640 baseline, sticky Back/Next bar, 16 px body text minimum, 44 px taps, no sideways scroll, no animation that moves text under a finger. Labels always visible above inputs, never placeholder-only.

### 8.1 Start (self path only), `/list-your-cafe`

- Signed out: one card. "Get your café on KHEL-O. Free. Takes 4 minutes." Google button (primary), "Use email instead" link. Inside WhatsApp or Instagram's own browser, Google sign-in is blocked, so show "Open in Chrome" with a copy-link button (the `GoogleSignInButton` `inAppKeeps` path already detects this).
- Signed in: café name, city (chips for our 6 cities + "Other"), area (optional). One button "Start". Duplicate answers from 7.1 shown inline under the name field, never as a popup.
- Already has an application: "Continue your application" with its status.

### 8.2 Intro (both paths)

Unchanged from v3 (their café card as gamers will see it), plus one line under the card for the intern path: "Filled by you, checked by {intern first name} from KHEL-O."

### 8.3 New step 0: "Who do we call?"

```
Who do we call?
We call or WhatsApp this person about bookings. Never shown to gamers.

Your name            [ Imran Khan               ]
You are              ( Owner ) ( Manager ) ( Partner )
WhatsApp number      [+91][ 98765 43210         ]
Calling number       [x] Same as WhatsApp
                     (unchecked -> [+91][          ])
```

- Phone inputs: `inputMode="tel"`, 10 digits, auto-strip +91/0/spaces, inline "Type all 10 digits" only after blur.
- Pre-filled from the intern's call log when present (`ownerName`, `ownerPhone`).
- Preview card does not show phones (private), so this step's preview highlights nothing; the hint says why.

Steps become: contact, have, prices, specials, setup, photos, place, hours (8 + review). Progress reads "Step 1 of 8".

### 8.4 Prices step additions

Per type card, below the hourly price:

```
Also sell for        [15 min] [30 min] [2 hr] [3 hr] [5 hr] [Full day]
 (tapped chips open a row each)
 30 min   ₹ [  89 ]
 3 hr     ₹ [ 350 ]   (₹117/hr)          <- live per-hour, warns if dearer than hourly x hours
 Full day [11 hr v]  ₹ [1499]
```

- Cheaper-per-hour check is a warning, never a block (same rule as owner length prices today).
- "2 friends on one PS5?" segmented control stays (Same / Each pays / + Extra). Choosing **+ Extra** opens: "Extra per player ₹[ ]", "Up to [2][3][4] players", and if 30 min is sold, "30 min for 2 ₹[ ]".
- Only on console kinds (PS5, PS4, Xbox, Switch, other console) and racing sims.

### 8.5 Specials step: "Price changes by time or day?"

Replaces the Happy hours and Weekend price chips.

1. Toggle "Yes, my price changes". Off by default.
2. Time slots, up to 4. Each slot is a row with two clock pickers (the same picker as Hours) and a delete. "Add a time slot". Slots may cross midnight (6 PM–2 AM). Overlapping slots show an inline error on the second slot.
3. "Weekends are different?" switch.
4. Prices: **one card per type** (no wide table on phones):

```
PS5 (Bean bag)                      normal ₹200/hr
10 AM - 4 PM     Mon-Fri ₹[150]   Sat-Sun ₹[200]
5 PM - 11 PM     Mon-Fri ₹[200]   Sat-Sun ₹[250]
```

When weekends are not different, the Sat-Sun column is hidden. Empty box means the normal price.

5. One plain line under the section: "Bookings on KHEL-O charge your normal price for now. These show on your page so players know."

### 8.6 Setup step

- Popular GPUs: RTX 3060, RTX 4060, RTX 5060 Ti, RTX 4070, RX 6600, RX 7600, RX 9060 XT, GTX 1650.
- Search matches "amd", "radeon", "rx", "nvidia", "geforce", "intel", "arc" as brand words; normalises "9060xt" → "RX 9060 XT".
- Two cards at different prices: each PC type picks its own GPU (already per type in v3; verify).

### 8.7 Have step

- Pool types: American, English, French (carom), Billiards (exists).
- Snooker types: English snooker, French snooker. Add taxonomy keys `snooker.english`, `snooker.french` if missing; map to names otherwise.

### 8.8 Submit and sign-in

- Review screen button: "Send to KHEL-O".
- Not signed in: a bottom sheet "Last step: sign in so this café is yours." Google button, email link. After sign-in, submit runs automatically. Same in-app browser handling as 8.1.
- Different claimant already on the café: submit succeeds; screen says "We'll call you to confirm you run {café}."

### 8.9 After submit: "Get updates on your phone"

One screen, two numbered steps, each a big button. Each step turns into a green tick when done.

1. **Install KHEL-O.**
   - Already installed (`display-mode: standalone`): ticked.
   - Android Chrome with `beforeinstallprompt` saved: native prompt (`lib/pwa/install.ts`).
   - iPhone Safari: sheet with 3 pictures: Share → Add to Home Screen → Add. Note: "On iPhone, alerts only work from the installed app."
   - In-app browser (WhatsApp, Instagram): "Open in Chrome first" + copy link.
2. **Turn on alerts.** Uses `enablePush`. On iPhone in Safari (not installed): disabled, with "Install first (step 1)". Denied before: steps to allow in browser settings.

"Skip for now" is a plain text link. Skipping is fine; the bell still works on the site.

Below: status card "What happens next: {intern or KHEL-O} checks your details, usually the same day. We'll tell you here and on your phone."

### 8.10 Coming back to the link

`/details/<token>` shows status first, form second:

| State | Owner sees |
|---|---|
| Submitted, waiting | "With KHEL-O for checking" + submitted time + "Edit answers" (edits save; resubmit button appears) |
| Changes asked | Red card at top: "{n} things to fix" with each note and a "Fix" button jumping to its step. Steps with notes get a red dot in the progress bar. Resubmit on review screen. |
| Approved | "You're approved" + "Open your café dashboard" (switches role to café owner) + "Get paid: add UPI later in Settings". Form read-only. |
| Rejected | Reason + "Talk to us on WhatsApp". |

### 8.11 Profile card

Profile "Own a gaming café?" card becomes the application's status once one exists: "{café}: With KHEL-O" / "2 things to fix" / "Approved, open dashboard". Tapping opens the link.

## 9. Frontend: intern and admin

### 9.1 Intern café page (NextStep)

New states after "form sent":

| State | Card |
|---|---|
| Owner opened, not submitted | "Owner opened the form {time ago}. Remind?" + Remind (WhatsApp) |
| Owner submitted | "Owner filled it. Check and send to admin" + "Check answers" + "Send to admin" |
| Changes asked, < 24 h | "Waiting for the owner to fix {n} things" + "Send the list on WhatsApp" (ready message listing the notes and the link) |
| Changes asked, ≥ 24 h | Red: "Not fixed in a day. Nudge {owner}" + Nudge (WhatsApp) + Call |
| Owner fixed | "Owner fixed it. Check and send to admin again" |
| Approved | "Approved. Owner has their login. Next: Go live" (admin action) |

Each card also shows a small "Alerts on / off" and "App installed" chip so the intern knows whether the owner will see a push.

### 9.2 Admin

- Interested list (built in v3): add a "Self-applied" tag, "No intern" with a "Take it" (assign to me) and "Give to intern" menu.
- Review page: contact block at top (name, role, WhatsApp, call, claimant email, "signed in with Google"). Tag "Applied before the new form" for backfilled cafés.
- Publish dialog: "Give this café to {email}" checkbox (7.5), "already owns {café}" warning.
- Café admin page: "Take café back" (7.5 undo), and the time-price table read-only.

## 10. Public café page

Under prices, only when `attributes.timePrices` exists on any tier: "Prices at the café by time". One small table per type (rows = time slots, columns = Mon–Fri / Sat–Sun), and the line "Book on KHEL-O at ₹{hourly}/hr". Server-rendered, no layout shift.

Bundles (`length_prices`) and short sessions already show from the existing price code; check they render for 15 min / full day.

## 11. Option B sketch (not in this build)

Charging bookings by time and day touches every price path. Before any code, a separate spec must decide:

- Rule shape: per tier, `{days: Mon..Sun mask, from, to, hourly}`; first match wins; base hourly is the fallback.
- Booking that spans two slots: charge per minute in each slot (fair) vs the start slot's price (simple, gameable).
- How it stacks with: length prices and full-day bundles, co-op extra, offers and promo codes, first-booking free fee, ₹-1 rounding, Counter POS walk-ins, drops, slot-link holds, refunds.
- Quote API: `PricingService.base_price` returns a breakdown; checkout, owner slot manager and Counter show it.
- Owner controls: turn rules on per tier; preview "a 2 hr booking at 3 PM Saturday costs ₹X".
- Tests: boundary minutes, midnight crossing, IST vs UTC, DST-free but server UTC.
- Migration: rules come from `attributes.timePrices` captured by this build, so owners do not re-enter.

## 12. Errors and edge cases

| Case | Behaviour |
|---|---|
| Link opened in WhatsApp's browser | Form works; sign-in and install show "Open in Chrome" with copy link. |
| Owner signs in with a different Google account than expected | Allowed; admin sees the email and decides. Second claimant rule (7.2). |
| Claimant already owns a café | Handover blocked with a clear admin message (7.5). |
| Self-applier's café already live | 409 with help link, no record made (7.1). |
| Two tabs editing | Existing `draft_version` conflict; form reloads answers. |
| Owner edits after submit, before intern sends | Saves; intern card shows "Owner changed answers {time ago}". |
| Owner edits while admin is reviewing | Edits save; admin review shows "changed since sent" banner (existing draft version check). |
| Push permission denied | Bell + intern WhatsApp still work; intern chip shows "Alerts off". |
| iPhone not installed | Alerts button disabled with reason (8.9). |
| Time slots overlap / zero length | Inline error on the slot; not saved as strict until fixed. |
| Longer bundle cheaper per hour | Warning only. |
| Link token leaked | Anyone can fill answers, but only the approved claimant gets the café; admin sees the email. |
| Rejected owner reapplies | Self-apply returns 409 "Talk to us" for 30 days. |

## 13. Testing

Backend (pytest), one test per row:

- self-apply: new café; duplicate lead (attach); duplicate lead with claimant (409); live café (409); second call returns same token.
- submit: 401 without account and answers kept; claimant set; second claimant noted + admins told; contact validation.
- notify table 7.3: each event writes a bell row and calls push once (dedupe key).
- request_changes → owner told, `fixSteps` mapped, nudge task due +24 h, resubmit closes it.
- publish handover: ownership moves, role added, placeholder deactivated; blocked when claimant owns a café; publish without handover; undo.
- price mapping: lengths, co-op modes, time bands → tier fields; bad bands rejected under strict.
- backfill script: dry run writes nothing (assert no flush), apply creates the expected records.

Frontend:

- `tsc`, `eslint`, **`next build`** (server/client boundary).
- Phone audit script (`phone_audit.js`) extended to the contact step, time-price card, install screen, status screens, intern card states, admin publish dialog: 0 overlaps, 0 sideways, 0 clipped at 360×640 and 390×664.
- Real-browser click-through on dev with two accounts: owner (test@example.com) and qa-admin: link → sign in at submit → intern told → send to admin → ask changes → owner sees notes on the right step → fix → approve → owner opens dashboard as café owner.

## 14. Rollout

1. Build on `release/intern-areas`, deploy to dev, push dev.
2. Founder tests on his phone.
3. "promote" → prod deploy, check `api_OK`. Install `deploy/cron/khelo-owner-nudges` on the prod box (same way as `install_career_cron.sh`).
4. Backfill dry run on prod → founder's yes → apply.
5. Watch: forms sent vs submitted per intern for a week, in the admin Interns page.

## 15. Open questions for the founder

1. Self-applied cafés with no intern: should they go to a specific intern automatically (by city), or wait in "No intern" for admin?
2. Rejected owners: 30-day wait before reapplying OK?
3. Should approval also send the owner an email, or push + bell only?
