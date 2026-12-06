# Post-Valorant work: design + build spec

**Date:** 2026-12-06 · **Author:** Uzair + Claude · **Status:** Draft, waiting for "go"
**Tree:** `E:/KHEL-O-release` (HEAD `4b59176d` = origin/main at time of writing). One branch per phase.
**Event:** Valorant 5v5 @ XQZ, Sat 5 Dec 2026. 🥇 Team NHK · 🥈 Code Esports.

Decisions the founder already made (2026-12-06):

| # | Decision |
|---|---|
| D1 | Event album link stays `https://photos.app.goo.gl/JY8Eca1Btg2M2eZf6` |
| D2 | Swear words block the review **before** it is saved; the person edits and resubmits |
| D3 | Anyone can review. No booking needed |
| D4 | Positive / neutral / negative = stars + positive and negative word lists. No AI, no cost per review |

---

## 0. Ground truth (what the code does today)

Checked in the release tree on 2026-12-06. The spec builds on these; nothing here is rebuilt from scratch.

| Area | Today | File |
|---|---|---|
| Challenge pop-up | Hides itself when challenge `status !== 'open'` | `components/customer/ChallengePopup.tsx:123` |
| Valorant entry points | Explore chip + card (`FEATURED_CHALLENGE_SLUG`), Home "Challenges" tab, `ChallengeTeaser`, `/valorant/hyderabad`, search entry | `ExploreHub.tsx:29,187`, `HomeTabs.tsx`, `lib/challenge.ts`, `lib/gameSearch.ts` |
| Champion photos | `public/challenges/valorant-5v5-xqz/champions.jpg`, `runners-up.jpg`, `photos-qr.png` (commit `922f71bf`) | used by `BracketClient.tsx` projector |
| Challenge copy | All words for the event in one file | `src/challenges/valorant-5v5-xqz.ts` |
| Community recap | Hard-coded to Tekken: `RecapCard` text, `/community/recap` with `RECAP_SLUG = 'tekken-01'` | `CommunityPage.tsx:413`, `community/recap/RecapClient.tsx:17` |
| Community photos | Plain `<img>` grid, **not clickable** | `CommunityPage.tsx:656` `PhotosTab` |
| Full-screen photo viewer | Exists and works on the café page | `components/customer/PhotoViewer.tsx` |
| Red dot on Community | **Already exists.** Lights when the newest `CommunityPost` id ≠ the id saved in `localStorage[SEEN_POST_KEY]`, or a challenge nudge is unseen. Browser only | `CustomerShell.tsx:59` `useCommunityDot` |
| "Heads-up when a drop opens?" | Shown to everyone after joining, even with email + phone on file | `CommunityPage.tsx:786` `LeadForm` |
| Home community block | `CommunityPanel` inside `HomeTabs` (tab "Community") | `HomeTabs.tsx:225` |
| Reviews | Need a **gamer account** (`require_gamer`, `reviews.gamer_id NOT NULL`). Booking optional through `PlatformSetting.reviews_require_booking`. Walk-in reviews use a placeholder `booking_id` | `api/v1/reviews.py`, `models/review.py` |
| Review links | `/r/xqz` and `/r/adamsden` are static pages that send to `cafe/<slug>#write-review`. Café review QR exists (`/reviews/cafe/{id}/qr.png`) | `app/r/*` |
| Admin reviews | List with search + visible/hidden filter | `app/(admin)/admin/reviews/page.tsx` (201 lines) |
| City default | Profile falls back to `'Bengaluru'`; Explore has a Bengaluru coordinate fallback | `profile/page.tsx:128`, `ExploreClient.tsx:53` |
| City search | Plain substring match, no aliases, no typo help | `SearchBarWithSuggestions.tsx:112` |
| Compare | `PcCompare` compares one spec at a time; consoles compared by teraflops from `consoleInfo` | `TierCompare.tsx` |
| QR "done" animation | The booking pass "welcome" moment after payment (`?welcome=1`, `printPass`) | `app/(customer)/bookings/[id]/page.tsx:69` |
| Game posters | `GAME_ART` map; unknown games get a generated two-colour poster | `lib/gameArt.ts` |
| Brand tokens | red `--primary #D0463C`, ink `--secondary #18191E`, ground `--surface #F1EFEA`, Space Grotesk (heading), Plus Jakarta (body), JetBrains Mono (data). Spark colours `#D0463C #F2C94C #25D366` | `globals.css`, `tailwind.config.ts`, `CommunityPage.tsx:391` |
| Latest migration | `vis114_career_geo_google` | `backend/migrations/versions/` |

**Two corrections to the prompt, found while checking:**
1. *"Anyone can review"* conflicts with the schema: a review needs a user. See §3.1 for how "anyone" works without spam.
2. *"Put a red dot on Community"*: the dot exists. It didn't light because no new `CommunityPost` was published after the event. Phase 2 publishes one and moves "seen" onto the account for logged-in users.

---

## Design direction (applies to every phase)

KHEL-O's world is already set: warm off-white ground, ink black, one loud red, a little yellow and WhatsApp green for celebration sparks, chunky `btn-depth` buttons, Space Grotesk headlines. Everything below stays inside that world.

- **Operate surfaces** (admin reviews, ask list, compare, search): restraint. Brand shows in the chips, buttons and copy, not decoration.
- **Persuade/Experience surfaces** (Champions page, community results post): this is where the energy goes. A street-poster / spray-paint treatment in KHEL-O colours: ink background, red and yellow, paper-texture photo cards held by tape, stencil display type. **Anton** is loaded via `next/font` only on the Champions route and its OG image, so other pages don't pay for it.
- **Motion budget:** one orchestrated moment per screen. Use `--ease-out` for entrances. Exits are faster than entrances. Every animation has a `prefers-reduced-motion` path that shows the final frame.
- **No Riot or Valorant official art**, no Valorant logo lockups. Game identity comes from words and our red, not their marks.
- **Copy rules:** plain, short, from the gamer's side. No "not X, but Y". Hinglish only where KHEL-O already uses it.
- **Touch:** every tap target ≥ 44×44 px with ≥ 8 px between targets. Errors sit next to the field they belong to (`aria-describedby`).

---

## Phase 1: Wrap up Valorant (today)

Branch `feat/valorant-wrapup`. No migration except §1.3.

### 1.1 Stop every invite to join

| Where | Change |
|---|---|
| Prod data | Set challenge `valorant-5v5-xqz` status to `finished` through the admin desk (Finish already exists; check it has run). This stops `ChallengePopup` |
| `lib/challenge.ts` | `FEATURED_CHALLENGE_SLUG` must not point at a finished event for sign-up purposes. Add `isFinished(ch)`, and make every "Sign up / Join / Find teammates" CTA check it |
| `ExploreHub.tsx:29` | "Valorant" chip goes to `/valorant` (the Champions page) and is labelled "Valorant champions" |
| `ExploreHub.tsx:187` card | Becomes the **Recap card** (see 1.3): "NHK are champions" + 3 photos + "Next tournament?" CTA |
| `HomeTabs.tsx` Challenges tab | Finished state: champions strip + "Count me in for the next one". No "Sign up" |
| `ChallengeTeaser.tsx`, `MyChallengeCard.tsx`, `my-challenges` | No join/teammate prompts for finished events; My Challenges shows "Finished · your place" |
| Reminder jobs | Daily teammate reminders and full-team emails: skip challenges whose status ≠ `open`. Check the cron/job code and stop it at the source |
| `lib/gameSearch.ts` | The Valorant search entry links to `/valorant`, not to registration |
| Sweep | `grep -rn "valorant-5v5-xqz\|find teammates\|join your squad\|register"` across `frontend/src` and backend email templates; every hit is either removed or made conditional on `open` |

**Accept:** with prod data `finished`, no screen offers to join. The pop-up, Home tab, Explore, search, emails and My Challenges have all been checked.

### 1.2 Champions page

**Routes:**
- `/valorant` (new) is the canonical Champions page.
- `/valorant/hyderabad` renders the same page; canonical stays `/valorant/hyderabad` for SEO, since it already ranks.
- `/challenge/valorant-5v5-xqz` and `/challenge/valorant-5v5-xqz/invite/[code]` and `/next` redirect (308) to `/valorant`.
- `/challenge/valorant-5v5-xqz/win/[place]` and `/bracket` keep working unchanged.

Build it as a server component, `app/valorant/ChampionsPage.tsx` + a small client island `ChampionsReveal.tsx`, data from `src/challenges/valorant-5v5-xqz.ts` + the existing leaderboard API (joint places by round).

**Layout (phone first, 390 px):**
1. **Reveal stage** (ink `#18191E` background, about 85 vh, never more than 640 px tall)
   - Eyebrow: `VALORANT 5V5 · XQZ GACHIBOWLI · 5 DEC 2026` (JetBrains Mono, letter-spaced, yellow).
   - `CHAMPIONS` in stencil Anton, red, with a spray-paint edge mask.
   - `TEAM NHK` very large Anton, white, letter by letter.
   - Champions photo as a taped poster card (−2° tilt, paper border, tape strips in yellow).
   - Then `RUNNERS-UP` small + `CODE ESPORTS` + runners-up photo card (+1.5° tilt), smaller.
   - Desktop (≥ 1024 px): champions left 60%, runners-up right 40%, side by side.
2. **Standings** (`--surface` ground): table of joint places by round, team names, members. Rows are tappable to expand the roster.
3. **Photos**: 6-photo grid (opens `PhotoViewer`), `See all photos` button to the album (opens in a new tab), and the album QR (`photos-qr.png`) shown at ≥ 768 px only, captioned "Scan to open the album on your phone".
4. **Next tournament** sign-up block (1.3).
5. **Reviews** of the event (Phase 3 fills this; hidden until there are reviews).

**Reveal timeline** (client island; total ≤ 3.2 s; tap anywhere or a `Skip` button jumps to the end):

| t (ms) | Beat |
|---|---|
| 0–350 | Spray wipe reveals `CHAMPIONS` (clip-path sweep left→right) |
| 350–1100 | `TEAM NHK` letters slam in, 70 ms stagger each: scale 1.6→1, opacity 0→1, a 2 px stage shake on the last letter |
| 900–1400 | Champions photo card drops in (translateY −24 → 0, rotate −6° → −2°), tape strips pop |
| 1100 | One confetti burst in red/yellow/green, 40 pieces, canvas, done by 2.4 s |
| 1800–2600 | `RUNNERS-UP` fades in; `CODE ESPORTS` + photo rise in (translateY 32 → 0) |
| 2600–3200 | Standings and the CTA slide up into place |

- Only `transform`, `opacity` and `clip-path` are animated. Canvas confetti is removed after it finishes.
- **Reduced motion:** render the final frame, no confetti, no shake.
- **No sound autoplay.**
- The reveal plays once per visitor per day (`sessionStorage` flag). On later visits the final frame shows straight away, with a small "Replay" button.

**SEO / sharing:**
- The server-rendered HTML contains: H1 "Valorant 5v5 Champions: Team NHK", the date, café, runner-up and the standings text.
- JSON-LD `SportsEvent` with `eventStatus: EventCompleted`, `location` XQZ, and `winner`-style description text.
- New `opengraph-image.tsx` for `/valorant`: the champions poster (Anton, ink, red, champions photo).
- `sitemap.ts`: add `/valorant`. Remove any registration-only Valorant URLs.

**States:** leaderboard API fails → still render the page from the static config (names and photos are in the config). Photos fail → paper card with the team name.

### 1.3 "Next tournament" sign-up

**Data:** new table `tournament_interest` (migration `vis115_tournament_interest`):
`id, user_id (nullable FK), email (nullable), phone (nullable), game (varchar 40), source (varchar 60, e.g. 'valorant-champions', 'explore-recap'), city (nullable), created_at`. Unique on `(user_id, game)` and on `(lower(email), game)` / `(phone, game)` where not null.

**API:**
- `POST /api/v1/tournaments/interest {game, source, email?, phone?}`. Uses `get_optional_user` and the bot guard (ticket + trap), same as sign-up. A logged-in user needs no body fields.
- `GET /api/v1/tournaments/interest/me?game=valorant` → `{in: boolean}`.
- Admin: `GET /api/v1/admin/tournament-interest?game=` + CSV export.

**UI block** (`components/challenge/NextTournamentBlock.tsx`, used on the Champions page and in the Explore recap card):
- Headline "Want in on the next tournament?" Sub-line "We'll message you first. No spam."
- **Logged in:** one `btn-depth` red button `Count me in` → optimistic → `✓ You're on the list`, which persists through `/me`. If the account is missing a phone, the success state offers an optional "Add WhatsApp for faster updates" input.
- **Logged out:** Google one-tap button (existing) **or** one field `Email or WhatsApp number` (one input that detects which, with inline validation under the field) + `Count me in`.
- Errors next to the field: "That doesn't look like an email or a 10-digit number."
- Admin: new sub-tab under Community → "Next tournament list": count, rows, CSV.

**Phase 1 is done when:** no page invites to the finished event; `/valorant`, `/valorant/hyderabad` and the challenge URLs all show the Champions page; the win links and bracket still work; sign-up works logged in (one tap) and logged out (email or number), and the row shows in admin. Checked on prod at 390 px and 1440 px.

---

## Phase 2: Community

Branch `feat/community-valorant`. Migration `vis116_community_seen` (one column).

### 2.1 Never ask for details we already have
- `LeadForm` gets `me` (from the auth store).
  - Logged in with email **and** `phone_number`: the form is not rendered.
  - Logged in with only one: render only the missing field, with the saved one shown as a read-only chip ("Email ✓ uzair@…").
  - Logged out: unchanged.
- Saving a phone for a logged-in user writes `users.phone_number` (through the existing profile endpoint), not a community lead row.
- The same rule applies to the "Next tournament" block (1.3) and any future ask: build a `useMissingContact()` hook and use it in both.

### 2.2 Valorant results post (and generalised recap)
- Generalise the recap: `/community/recap/[slug]` renders `RecapClient` with data by slug. `/community/recap` → 308 to `/community/recap/tekken-01`, so old shared links keep working.
- `RecapCard` takes the **latest finished challenge**. It shows the last two stacked: Valorant (new) on top, Tekken below.
  - Valorant card: champions photo + 2 event photos, eyebrow `Valorant 5v5 · XQZ · 5 Dec`, headline `Team NHK took the crown.`, line `2nd Code Esports · <N> teams`, CTA `See the photos`.
- Publish a `CommunityPost` (admin → Community) "Valorant 5v5: Team NHK take the crown" with the champions image and a button to `/community/recap/valorant-5v5-xqz`. This lights the existing dot for everyone.
- The Valorant recap page has: the reveal (reused, smaller, no confetti), the photo grid (viewer), the album button + QR (desktop), the Next-tournament block, and event reviews (Phase 3).
- Event photos: the founder picks 12–24 from the album. Import them into `public/community/valorant-5v5-xqz/` as WebP (1600 px long edge + 600 px thumb) with `CommunityPhoto` rows tagged with the event. **I need the picks** (or permission to pick the 18 best myself from the album download).

### 2.3 Every community photo opens full screen
- `PhotosTab`, the recap pages and the Home panel thumbnails become buttons (`aria-label="Open photo 3 of 12"`) that open the existing `PhotoViewer`:
  - Phone: swipe left/right, swipe down to close.
  - Desktop: arrow buttons, ← → keys, Esc.
  - Counter `3 / 12`, caption if any.
  - Focus is trapped inside and returns to the thumbnail on close.
  - Preload the next and previous photos.
- Thumbnails use `loading="lazy"` with fixed aspect boxes (no layout shift).

### 2.4 Red dot
- Keep `useCommunityDot`. Add server memory for logged-in users:
  - Column `users.community_seen_post_id` (nullable UUID).
  - `/community/this-week` returns `seenPostId` for the user.
  - Opening `/community` calls `POST /community/seen {postId}`.
  - Logged-out users keep `localStorage`.
- The dot is a 8 px red dot with a 2 px ring in the nav background colour, on both the phone bottom bar and the desktop nav (both already render `<Dot>`). Screen readers get "Community, new posts" on the link.
- New "This week at KHEL-O" strip at the top of `/community`. A horizontal list of up to 5 chips, built by the server from the last 7 days:
  - newest result ("🏆 NHK won Valorant 5v5")
  - new cafés live (count)
  - drops opened
  - reviews posted (count)
  - members joined (count)
  - Empty week: the strip hides. It is never shown empty.

### 2.5 Home Community panel is never empty
`CommunityPanel` (`HomeTabs.tsx:225`) gets a fixed structure; every slot has a fallback:

| Slot | Content | Fallback |
|---|---|---|
| Result | Latest finished-challenge card (NHK) | Tekken card |
| Photos | 3 latest community photos (open viewer) | event hero image |
| Next | Next announced event, else "Next tournament" one-tap | always has the sign-up |
| Members | "<N> gamers in the community" + 5 avatars/initials | count only |
| Button | `Open Community` (red, `btn-depth`, full width on phone) | |

**Phase 2 is done when:**
- A logged-in user with email + phone is never asked for either.
- Every community photo opens full screen and works with swipe, arrow keys and Esc.
- Publishing the post lights the dot on phone and desktop. Opening Community clears it, and for a logged-in user it stays cleared on a second device.
- The Home Community tab has all five slots filled.

---

## Phase 3: Reviews and feedback

Branch `feat/reviews-ask`. Migration `vis117_review_sentiment_asks`.

### 3.1 How "anyone can review" works
The schema needs a user, and the bot guard protects sign-ups. So:
- **Anyone can open the form and write.** Stars + text, no login wall before writing.
- On **Post**, a logged-out visitor gets the existing one-screen quick join (Google one-tap or email) **inside a sheet**. The draft is kept in `sessionStorage`, using the same pattern as `PendingFinisher` on Community, and is posted automatically after sign-in.
- `reviews_require_booking` must be `false` on prod (admin → Settings). It is checked in the deploy checklist.
- One review per person per café. A second visit to the link opens their review for editing (the edit endpoint exists).

> If you want true guest reviews (no account at all), that means `gamer_id` becomes nullable plus `guest_name` and contact fields, and spam control moves to rate limits. I recommend the sign-in-after-writing flow above: almost no extra effort, and every review is a real, reachable person. **Say if you want true guest reviews instead.**

### 3.2 Review links
- `/r/[slug]` (new dynamic route) replaces the static `/r/xqz` and `/r/adamsden`. Same banner and OG style, generalised: "How was <Café>?"
  - It renders the review form **on the page itself**, so there's no hop to the café page.
  - `robots: noindex`, canonical → café page, because the reviews themselves are indexed on the café page.
- `/r/valorant-5v5-xqz` is the event review: same form, saved as an XQZ review with `challenge_slug = 'valorant-5v5-xqz'`.
- UTM is kept on submit (`utm_source=whatsapp&utm_medium=review_ask&utm_campaign=<slug>`) so admin can see what each ask produced.

**Form:**
- 5 large stars (44 px targets, keyboard ← →, labelled "1 star – Bad" … "5 stars – Loved it").
- Text area "What was it like?" (min 10 characters, max 600), with a live counter.
- Optional "Show my first name" toggle (default on).
- One `Post review` button.
- Success screen: "Thanks, <name>! Your review is live." + share to WhatsApp + "Book again at <Café>".

**Display + SEO:**
- Reviews are server-rendered on the café page and on the Champions/recap page (event reviews only).
- JSON-LD `AggregateRating` + up to 10 `Review` items on the café page, only when there are ≥ 3 visible reviews (Google rules).

### 3.3 Swear filter (block before save)
**Files:**
- `backend/app/services/kindness/wordlists.py`: one editable module with sections `EN`, `HI_LATN`, `HI_DEVA`, `TE_LATN`, `TE_TELU`, `SHORTS` (bc, mc, bsdk, bkl, mf, stfu, wtf, gtfo …) and `ALLOW` (Scunthorpe guard: class, assistant, passport, scunthorpe, cocktail, shitake → shiitake…).
- `backend/app/services/kindness/check.py` → `check(text) -> list[Span]`.

**Normalising (each step keeps a map back to the original characters so the right letters are highlighted):**
1. Unicode NFKC, lowercase, strip zero-width characters.
2. Leet map: `0→o 1→i 3→e 4→a 5→s 7→t 8→b @→a $→s !→i |→i`.
3. Join letters split by space, `.`, `-`, `_` or `*` when they are single letters: `f u c k`, `f.u.c.k` → `fuck`.
4. Squash runs of 3 or more of the same letter to 2, and also test it squashed to 1 (`fuuuck` → `fuuck` / `fuck`).
5. Symbols *inside* a word act as one-character wildcards: `f*ck`, `sh!t` (after step 2), `b**ch`.
6. Match whole words only (Unicode word boundaries, which work for Devanagari and Telugu script), after checking the `ALLOW` list.

**API:**
- `POST /api/v1/reviews` and `PATCH /api/v1/reviews/{id}` run `check()` first.
- On a hit, nothing is written. The server returns `422 {error_code: "REVIEW_NOT_KIND", spans: [{start, end}]}` and increments `review_blocks(cafe_id, day, count)`. The text itself is never stored.
- `POST /api/v1/reviews/check {text}` returns the spans. The form calls it 600 ms after typing stops so the warning shows early. The word list stays on the server only and is never shipped to the browser.

**Form behaviour on a hit:**
- The text stays. Flagged words get a red wavy underline (an overlay behind the textarea).
- Under the field (`aria-describedby`, `role="alert"` on submit): **"Keep it kind 🙏 Please change the underlined words and post again."**
- The Post button stays enabled, and the check re-runs on submit.

**Tests** (`tests/test_kindness.py`): for each language section, plain + every disguise (symbols, digits, repeats, spacing, dots, mixed case), plus each `ALLOW` word must pass, plus Devanagari and Telugu script samples, plus "lmao" passes.

### 3.4 Positive / neutral / negative
- `backend/app/services/kindness/sentiment.py` → `label(stars, text) -> 'positive'|'neutral'|'negative'`.
- Word lists `POS` and `NEG` in the same `wordlists.py`, in English + Hindi + Telugu (romanised and script), single words and short phrases:
  - Positive examples: mast, badhiya, zabardast, super, awesome, chala bagundi, keka, superb, clean, friendly, smooth.
  - Negative examples: bakwas, worst, waste, ghatiya, dirty, lag, rude, overpriced, chetta, bekar, slow, broken.
  - Negation: "not good", "accha nahi", "bagaledu" count as negative, so the "not / nahi / ledu + word" pair is checked before single words.
- **Rule:**
  1. Base from stars: 4–5 → positive, 3 → neutral, 1–2 → negative.
  2. `diff = opposite_hits − same_hits`. If `diff ≥ 2`, move one step toward the opposite side.
  3. A 3-star review moves to positive or negative when one side has 2 or more hits than the other.
- Column `reviews.sentiment varchar(8)`, set on create and edit. A one-off backfill script for existing reviews.
- Tests cover the table of examples in the prompt (4★ + "worst service, bakwas" → neutral).

### 3.5 Admin: reviews per café + ask for reviews
Extend `admin/reviews/page.tsx` into two tabs: **Reviews** and **Ask for reviews**. Both have a café picker at the top (searchable combobox, remembers the last café) and an `Event: Valorant 5v5` option.

**Reviews tab:**
- Header tiles: average ★, total, 😀 positive / 😐 neutral / 😟 negative counts. Colour chips: positive green `--success`, neutral grey, negative red `--error`, always with the word, never colour alone. Plus "Blocked attempts this week: N".
- Newest-first list: stars, chip, text, name, date, source (UTM), hide/unhide (existing).
- `Share review link` button: copies `https://khel-o.com/r/<slug>` + the WhatsApp text, with a toast "Copied". It also shows the QR (existing endpoint) for printing at the counter.

**Ask for reviews tab:**
- **Source:** every booking at that café whose user has a `phone_number` or email, grouped by person, newest visit first.
  - Exclude: test accounts (`@example.com`, dev QA), KHEL-O staff/admin, deleted accounts, the demo café.
  - For the event: every registered player and team member of `valorant-5v5-xqz`.
- **Row:** first name · last visit date · phone/email · status pill (`Not asked` / `Asked 6 Dec` / `Reviewed ★4`).
- **Primary button per row:**
  - Has phone → `WhatsApp` (green, `btn-depth`) opens `https://wa.me/91XXXXXXXXXX?text=<encoded>`. Numbers are normalised to E.164 India (strip `+`, spaces, a leading `0`; add `91` to 10-digit numbers). Invalid numbers show "Fix number" and no button.
  - Email only → `Copy email text`.
- **Message (café):**
  `Hey <first name>! Thanks for playing at <Café> on <6 Dec>. Could you tell us a little about your experience? It takes 30 seconds: <https://khel-o.com/r/<slug>?utm_source=whatsapp&utm_medium=review_ask> — KHEL-O`
- **Message (event):**
  `Hey <first name>! Thanks for playing the Valorant 5v5 at XQZ. How was the day? Tell us in 30 seconds: <https://khel-o.com/r/valorant-5v5-xqz?...> — KHEL-O`
- Tapping marks the row **Asked** (server: `review_asks(id, cafe_id, challenge_slug, user_id, channel, asked_by, asked_at)`). An already-asked row shows a quieter button "Ask again", with a confirm row inside the table (no browser dialog).
- Filters: Not asked · Asked · Reviewed. A counter at the top: "41 people · 12 asked · 5 reviewed".
- Phone layout: rows become cards, and the WhatsApp button is full width.

**Phase 3 is done when:**
- `/r/<slug>` works for every live café, and `/r/valorant-5v5-xqz` works.
- A logged-out person can write first and post after a one-tap sign-in.
- "bc", "f*ck", "f u c k", a Hindi and a Telugu swear (Latin and native script) are refused with underlines. "class" and "assistant" pass.
- A clean review saves with the right label.
- Admin can pick any café, see the counts, copy the link and WhatsApp each past customer in one tap, and the row turns "Asked".

---

## Phase 4: City and search

Branch `feat/city-match`. No migration.

### 4.1 No Bengaluru default
- Remove the `'Bengaluru'` fallback in `profile/page.tsx:128`. An empty city shows "Add your city".
- Explore: delete the Bengaluru coordinate fallback.
- City resolution order: **profile city → city from location (only if permission is already granted; never prompt on load) → ask.**
- "Ask" = the existing `CityAsk` sheet (`components/gta6/CityAsk.tsx`), generalised: "Which city are you in?" + live-city chips (cities with live cafés first) + search with the matcher below. Until answered, Explore shows "All cities", sorted by most-booked.

### 4.2 One matcher everywhere
- `frontend/src/lib/cityMatch.ts` → `matchCity(input) -> {city, how: 'exact'|'alias'|'typo'} | null` and `suggestCities(input, n=3)`.
  1. Normalise: trim, lowercase, remove dots and extra spaces.
  2. Exact match against the canonical list (`lib/constants.ts` + `constants/cities.ts`, merged and de-duplicated).
  3. Alias map: bangalore/bengalore → Bengaluru, bombay → Mumbai, gurgaon → Gurugram, madras → Chennai, calcutta → Kolkata, poona → Pune, mysore → Mysuru, mangalore → Mangaluru, vizag/vishakapatnam → Visakhapatnam, secunderabad/cyberabad → Hyderabad, hubli → Hubballi, belgaum → Belagavi, trivandrum → Thiruvananthapuram, cochin → Kochi, baroda → Vadodara, benaras/banaras → Varanasi, new delhi/ncr → Delhi.
  4. Typo: Damerau-Levenshtein ≤ 1 for inputs of 4–6 letters, ≤ 2 for 7 or more, plus prefix match. Ties are broken by "has live cafés" first.
- **Used in:** `SearchBarWithSuggestions` (city section shows "Bengaluru · you typed Bangalore", or a "Did you mean **Hyderabad**?" row), Explore city picker, profile city field (saves the canonical name), `/gta6/<city>` and `/cafes/<city>` (unknown slug → alias/typo → 308 to the canonical slug, else 404 with "Did you mean…"), and Suggest-a-café.
- Tests: every alias, `hydrabad`, `banglore`, `bengaluru␠`, `MUMBAI`, `chenai`, `pune` (exact), and `xyz` → null.

**Phase 4 is done when:** a new account is never put in Bengaluru; "Bangalore", "banglore" and "Bombay" find the right city in every input; `/cafes/bangalore` redirects to `/cafes/bengaluru`.

---

## Phase 5: Café page and games polish

Branch `feat/cafe-polish`. No migration.

### 5.1 Address and Directions
- The full address block (`CafeDetailClient` ≈ l.482–540) becomes a link: `https://www.google.com/maps/search/?api=1&query=<lat>,<lng>&query_place_id=<placeId if stored>`, falling back to `query=<encoded name + address>`. It gets a small map-pin icon and an underline on hover/focus, and opens in a new tab.
- `Directions` becomes a full-size secondary button: 48 px tall, icon + label, same width as its sibling buttons, placed beside `Call`/`WhatsApp`. It keeps the `directions_click` tracking.

### 5.2 Compare, rebuilt
New logic in `TierCompare.tsx`, kept in one pure function `buildComparison(tiers)`, which is tested:

1. **Group** setups by hardware fingerprint: platform + model + (for PC) GPU/CPU/RAM/Hz. Each group is compared on its differences only.
2. **Same hardware, different setups** (e.g. "PS5 · Sofa" vs "PS5 · Bean bag"):
   - Title: **"Same PS5, different seat."**
   - Columns: setup name, photo thumb, seating, screen size, players, price per hour. Hardware rows are hidden.
3. **Consoles that differ:** model (PS5 / PS5 Pro / Xbox Series X|S), screen size + type, 4K / 120 Hz support (yes/no from `consoleInfo`), seating, controllers, games installed (count + top 3), price per hour. **No teraflops.**
4. **PCs that differ:** GPU, CPU, RAM, monitor size + refresh rate (Hz), FPS in popular games (only when the owner entered it), peripherals (keyboard, mouse, headset), price per hour.
   - Each row marks the best value with a small `Best` chip. For price, lowest wins; for hardware, it uses the existing `performanceRating`/rank.
5. **Hide Compare** when there is one setup, or when all setups are identical in hardware **and** seating **and** price.
6. Phone: the first column stays fixed and the setup columns scroll sideways inside the table container (not the page).
7. Fields we don't have yet (CPU on some setups, FPS, peripherals) show "—" and are not counted for "Best". List those owners in the PR so they can be asked.

### 5.3 Booking pass "done" moment (KHEL-O style)
On `bookings/[id]?welcome=1`, replace the current animation:

| t (ms) | Beat |
|---|---|
| 0–250 | Ink circle scales up behind the pass (0.6 → 1) |
| 150–550 | A red **stamp** "BOOKED" slams onto the pass (scale 1.4 → 1, rotate −8°, a 2 px thud shake), in Space Grotesk bold stencil |
| 400–900 | One spark burst using the Community `VoteBurst` palette and keyframes (`khelo-vote-spark`), so it feels like the same brand |
| 600–1200 | The QR "prints in" (existing `printPass`) and the line "Show this at the counter" fades up |

- No sound unless the page already plays one.
- Reduced motion: the stamp appears with no motion.
- Total ≤ 1.2 s, and the QR is scannable by 1.2 s at the latest.

### 5.4 Game posters
- **Audit:** list every place a game name renders: café "Games available", setup games, search `GameResults`, drops, lead slot sheet, Explore game chips, owner game picker.
  - Each must render through one `GamePoster` component that uses `GAME_ART` → generated poster fallback.
  - Any place that shows a bare name or empty box is the bug.
- Add `GAME_ART` aliases for the common owner spellings that miss today, found by querying prod games lists for unmatched keys.
- Output a "needs art" list (game, how many cafés list it) to `D:\KHEL-O\post-valorant\games-needing-art.csv`, so you can supply art you're licensed to use. No new official art is added without your OK.

### 5.5 Desktop scroll arrows
- One shared `ScrollRow` component: wraps a horizontal list with `scroll-snap-type: x mandatory`, children `scroll-snap-align: start`.
  - On pointer-fine devices (≥ 768 px), it shows ‹ › round buttons (44 px, card background, shadow-float) at the vertical centre of the row.
  - Each button appears only when there is more to scroll that way (IntersectionObserver on the first/last child), and scrolls by 80% of the row width (smooth, instant for reduced motion).
  - A fade mask shows on the edge that has more content.
  - Keyboard: buttons are focusable and labelled ("Scroll games right").
- Phone: no buttons, swipe as today.
- Apply to: café games row, Explore game chips, Home café rows, drops rows, community photo strips, setup photo rows (`SetupPhotosSection`), Instagram reels row.

**Phase 5 is done when:**
- The address opens Google Maps and Directions is a full-size button.
- Compare never shows two identical PS5s on teraflops, and hides itself when nothing differs.
- The pass moment feels like KHEL-O (stamp + sparks) and finishes in 1.2 s or less.
- Every game shows a poster or generated poster, and the needs-art CSV is delivered.
- Every horizontal row on PC can be scrolled with arrows.

---

## Delivery rules (every phase)

1. Branch off the **server HEAD** of main in `E:/KHEL-O-release` (others deploy in parallel). Never touch the uncommitted edits in `E:/KHEL-O`.
2. Locally: `tsc`, `eslint`, **`next build`**, backend `pytest` (new tests named above).
3. Deploy to dev (`qaN`). Check it in a real browser (puppeteer-core + local Chrome) at **390×844** and **1440×900**, light theme, with reduced motion on and off for the animated pieces. Run the Impeccable detector on changed UI files.
4. Promote to prod (`deploy_prod.sh` via SSM), then curl one API URL + check docker health, tag `deploy/prodN`, and fast-forward push main + dev.
5. Report per phase: what changed · dev link(s) · prod tag · anything not done and why.

## Migrations summary

| Phase | Migration | Change |
|---|---|---|
| 1 | `vis115_tournament_interest` | new table `tournament_interest` |
| 2 | `vis116_community_seen` | `users.community_seen_post_id` |
| 3 | `vis117_review_sentiment_asks` | `reviews.sentiment`, `reviews.challenge_slug`, tables `review_asks`, `review_blocks` |

## Open items needing the founder

1. **Event photos for the recap:** pick 12–24 from the album, or OK me picking 18 from a download.
2. **True guest reviews** (no account) vs **write first, sign in to post** (recommended). Default: sign in to post.
3. **Licensed art** for any game on the needs-art list.
