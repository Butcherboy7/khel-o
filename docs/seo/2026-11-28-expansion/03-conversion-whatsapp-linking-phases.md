# 03. Conversion, WhatsApp, linking, URLs and phases

## 1. The 3-step booking rule

Definition I will hold us to: from the search result to a paid booking in **no more than 3 taps or screens**:
1. Land on the page and tap **Book** on a café card (cards sit directly under the top line, above the fold on a phone).
2. Choose the time (a one-screen checkout, with sign-in as a sheet on that same screen, not a separate page).
3. Pay.

What I know: the one-screen checkout and sign-in sheet already exist (shipped earlier). What I do **not** know: how many taps the real flow takes today from each landing page, especially for a first-time visitor who must sign in. **Before promising "3 steps" I will walk the real flow on dev with a browser, count the taps, and report the number.** Where it is more than 3, the fix list comes to you first.

Rule for every GTA 6, PC and console page: the live Hyderabad café block with Book buttons is the first thing after the heading and the one-line explanation. On PC pages the line reads "PC isn't out yet. You can play GTA 6 on PS5 in Hyderabad today." On a non-Hyderabad city page the block is headed "Live in Hyderabad" and is never labelled local or nearby.

## 2. Titles that earn the click without lying

You asked for titles that make people click without a second thought. I agree with the goal and will write them that way. The limit is that they stay true: Google rewrites titles it judges misleading, and a promise the page does not keep sends people straight back, which hurts rankings and trust. What works honestly: a specific number, a live fact, a clear benefit, urgency that is real.

| Page | Proposed title (≤ 60 chars where possible) | Why it is true |
|---|---|---|
| /gta6/hyderabad | `GTA 6 in Hyderabad: PS5 Cafés You Can Book Now` | Live bookable cafés |
| /gta6/near-me | `GTA 6 Near Me: Book a PS5 Café in 3 Taps` | Only after the 3-tap audit passes; otherwise "Book a PS5 Café Today" |
| /gta6/price | `GTA 6 Price India: ₹5,999 to Buy vs ₹{price}/hr to Play` | ₹5,999 is PS5 Standard; ₹{price} is live; add platform in the body |
| /gta6/pc (new) | `GTA 6 PC: Not Out Yet. Play It in Hyderabad Right Now` | PC is unreleased; PS5 is bookable now |
| /gta6/xbox (new) | `GTA 6 on Xbox Series X vs S: Which One Wins?` | Based on Digital Foundry; page must give a verdict |
| /gta6/ps5 (new) | `GTA 6 on PS5, Slim or Pro: What Actually Differs` | Real comparison |
| /gta6/gaming-cafe | `GTA 6 Gaming Cafés: Compare Prices, Book in a Minute` | Existing page, real comparison |
| Locality (e.g. Madhapur) | `Gaming Cafés in Madhapur: Nearest PS5 & PC, Book Online` | Names the real gap if there is no local café |
| Empty city (Pune) | `GTA 6 in Pune: Ask for a Café, Play in Hyderabad Now` | States there is no Pune café |

Words I will not use: free (unless the free-play offer exists on that page), leaked, download, "near you" when the café is in another city, "available" for a PC version, "official" on anything not official.

Existing live titles are not changed until you approve each rewrite.

## 3. WhatsApp demand capture

**Primary action on any page where the visitor has no suitable café:** "Can't find a gaming café near you? Talk to KHEL-O on WhatsApp." It uses the existing configured official contact (`constants/contact.ts`, already used by `CityAsk` and the support page). No number is invented or typed here.

**Prefilled message** (built from what the page knows):
`Hi KHEL-O! I'm from {locality or city}, {state}. I'm looking for {platform} gaming cafés{ where I can play {game}} within {radius} km. There's no café near me yet. Please tell me when KHEL-O becomes available here. Ref {code}`
Example: `Hi KHEL-O! I'm from Pune, Maharashtra. I'm looking for PS5 gaming cafés where I can play GTA 6. You don't currently have a café near me. Please let me know when KHEL-O becomes available here. Ref KH7F2Q`
State comes from our city table (Pune is Maharashtra). Locality only where the visitor chose one. No name, phone or email goes into the message; WhatsApp supplies their number when they send it.

**Three states, kept separate** (never merged into one "enquiry" count):
| State | Meaning | How it is known |
|---|---|---|
| 1. Request submitted | They completed our form | Row in the request table |
| 2. WhatsApp opened | They tapped the WhatsApp button | Event on tap, linked to the same request by the Ref code. A tap is **not** an enquiry |
| 3. Message received | A message with that Ref actually arrived | **Needs a decision.** Option A (cheap): an admin screen where the team marks a Ref as received when it shows up in the WhatsApp inbox. Option B: connect the WhatsApp Business API so receipt is automatic. Recommend A now, B when volume justifies it |

**After a request is submitted:** a short confirmation explaining what KHEL-O does ("We list independent gaming cafés and let you book and pay online. We're asking cafés near you to join"), then **WhatsApp as the next step**, then, smaller, joining the community and following on Instagram as optional extras. The community is no longer the only or default action for unmet demand.

**Fields stored per request** (extend the existing gta6 request and cafe-suggestion tables rather than create a parallel system): locality or city, state, platform, game, radius, kind (suggest, request, notify, whatsapp), source page, Ref code, timestamps. Contact details stay in the protected request table; the admin sees **aggregates only**: requests per locality, per platform, per game, per radius, and the most requested experiences. That aggregate is the owner-pitch number ("240 requests for Madhapur").

**Safeguards:** the existing bot guard and rate limits apply; no fake counters (a number is shown publicly only when real and above a minimum); data deletion follows the existing account-deletion rules.

## 4. Exact internal linking

| From | To | Anchor style |
|---|---|---|
| Homepage | /cafes/hyderabad, /gta6/hyderabad, /gta6/pc, /valorant/hyderabad, /guides, Hyderabad areas directory | Descriptive ("Gaming cafés in Hyderabad") |
| /cafes/hyderabad (directory) | every locality guide | "Gaming cafés in {locality}" |
| Locality | its 3 closest localities (centre distance); `/cafes/hyderabad/{playstation,pc-gaming,xbox}` where a venue has that; the nearest bookable café profiles; `/gta6/hyderabad` | Locality names; café names |
| Café profile | its locality guide; its platform and game pages | "More gaming in {locality}" |
| /gta6/hyderabad, /gta6/near-me, price, console and PC pages | live Hyderabad café cards; each other where intent differs (PC → price, PS5, online, without-ps5) | Intent words |
| /gta6/{city} (no café) | /gta6/hyderabad (as "Live in Hyderabad"), /gta6/cities, request form | Plain |
| Guides | the matching booking page and locality guide | Descriptive |
| Event pages (Valorant 5v5) | the venue's café profile, its locality guide, the Valorant games page | Venue, locality, game |
| Characters guide | /gta6/ps5, /gta6/hyderabad | Descriptive |
No links added for their own sake; a link appears only where the destination answers the next question.

## 5. Proposed URL architecture (existing URLs are all kept)

- Keep: `/gta6`, `/gta6/{city}`, `/gta6/{intent}`, `/cafes/{city}`, `/cafes/{city}/{facet}`, `/cafe/{slug}`.
- New (proposals): `/gta6/pc`, `/gta6/ps5`, `/gta6/xbox`, `/gta6/ps5-pro` (conditional), `/gta6/characters`.
- Localities: **reuse** `/cafes/hyderabad/{locality}`. The area-page mechanism already exists, so we enrich those pages instead of making a second URL family. For localities the system has no page for today (no listed café there, e.g. Kondapur, Maisammaguda) the same URL pattern is created. No redirects, no canonical changes.
- Radius: a query-less in-page filter. If it must be shareable, `?r=10` with a canonical pointing at the base URL, so it creates no indexable duplicates.
- Sitemap: add pages as they are approved. Nothing removed.

## 6. Phases and dependencies

| Phase | Work | Needs | Approval |
|---|---|---|---|
| 0 | Café coordinates for the 6 bookable cafés; fix the dirty `city` values; confirm locality seed list | Owner pins, a data write | Yes |
| 1 | `/gta6/pc` and the WhatsApp request flow (states 1 and 2, Ref code) | Request table extension (migration); contact constant | Yes |
| 2 | "Live in Hyderabad" block on every GTA 6 and PC page; 3-step audit on dev and fixes | Dev deploy | Yes |
| 3 | Locality system: seed table, nearest-café and radius, demand table, admin aggregates; wave 1 of 12 guides | Phase 0, migration | Yes |
| 4 | `/gta6/ps5`, `/gta6/xbox`, price extension, characters guide | Verified facts; per-setup hardware data | Yes |
| 5 | Locality waves 2 and 3; hobby and social hubs where supply exists | Search Console review of wave 1 | Yes |
| 6 | New titles for existing pages, one by one | Your sign-off on each | Yes |

Each phase goes to dev first, gets a real-browser check, and only then to you for the promote decision. Nothing is committed or deployed without your explicit approval.
