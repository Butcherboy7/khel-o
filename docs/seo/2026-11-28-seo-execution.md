# SEO execution, 28 Nov 2026

Local only, in `E:\KHEL-O-fast`. Nothing committed, pushed or deployed.

## 1. What changed

**Brand**
- Homepage title, Open Graph title, Twitter title and site default are one line: `KHEL-O: Gaming Café Discovery & Booking in Hyderabad`.
- Description says KHEL-O is a gaming café discovery and booking platform.
- The hidden 150-character H1 is now a short visible H1 (`ExploreClient.tsx`).
- New visible "What is KHEL-O?" block under the café list: not a café, independent partner venues, not Khelo India (`HomeSections.tsx`).
- WebSite JSON-LD: `alternateName: ['Khelo','KHELO']`, `@id`, publisher link. Organization JSON-LD: `@id`, `alternateName` adds `Khelo`, `disambiguatingDescription` (not Khelo India). The six `sameAs` profiles are unchanged; none added.

**Empty GTA 6 city pages**
- A city with no live GTA 6 café now renders `Gta6NoCafePage`: says plainly there is no listed café, no café list, no café JSON-LD, the suggest-a-café form, and a link to the city that does have cafés. URL unchanged, no redirect.
- `robots: noindex, follow` for those cities; removed from the sitemap.
- Exceptions kept indexable pending individual review (Search Console: 2 or more clicks in 3 months): bengaluru, mumbai, chennai, pune, rajkot, delhi, kolkata. They are also out of the sitemap. List: `GTA6_CITY_INDEX_REVIEW` in `constants/gta6.ts`.
- Policy in code: `isGta6CityIndexable(slug, liveCafeCount)`.

**Technical and metadata**
- `/cafes/:city/ps5` 301 to `/cafes/:city/playstation`.
- GTA 6 title and description wording only on the PlayStation facet. PC and Valorant facet pages no longer say "Book GTA 6 & PS5".
- GTA 6 pages show `customerPrice()` (₹180 configured is ₹179 paid, as checkout charges). Café page adds a separate "PS5 from ₹X/hr" next to "Cheapest setup ₹Y/hr".
- `/delete-account` removed from the sitemap.
- Sitemap `lastmod` for café pages is the café's real `updated_at` (new field on the public list API). Landing and GTA 6 pages carry none rather than a made-up date.
- "First booking has no booking fee" copy in guides and GTA 6 pages now goes through `withFirstBookingFee()` and vanishes after 30 Nov 2026 11:59 pm IST with no redeploy.
- `/valorant/hyderabad` is rendered per request and switches to past tense after 5 Dec 2026 8 pm IST. Event JSON-LD drops its offer once the first match has passed.
- `robots.txt` names Googlebot, Applebot and Claude-User too; all bots stay allowed.
- Private routes send `X-Robots-Tag: noindex, nofollow, noarchive` (admin, owner, profile, notifications, achievements, bookings, auth pages, debug), independent of robots.txt. Login still protects the data.

**Locality**
- An area page needs 2 bookable cafés (an active, priced setup). Search Console shows zero impressions for every existing area page, so nothing is grandfathered (`AREA_INDEX_GRANDFATHERED` is empty). Today only Bowenpally meets the rule.

**Internal linking**
- Homepage "Explore KHEL-O" links: GTA 6 Hyderabad, GTA 6 India, Valorant event, guides, community.

## 2. Locality inventory (public data, Hyderabad, 28 Nov 2026)

| Locality | Listed | Bookable | Platforms (bookable) | Lowest price | Onboarding priority |
|---|---|---|---|---|---|
| Gachibowli | 7 | 1 (XQZ) | PC, PlayStation | ₹200 | Keep. One more bookable café makes it a real page |
| Kompally | 3 | 1 (Wild Gaming Cafe) | PC, PlayStation | ₹150 | One more bookable café |
| Bowenpally | 2 | 2 (DG, Rockstar) | PlayStation | ₹140 | Ready: the only locality that meets the new rule |
| Kukatpally | 2 | 0 | none yet | n/a | AdamsDen is bookable but filed as "Kukatpally Housing Board Colony", a separate area string. Merge the two names |
| Madhapur | 1 | 0 | none | n/a | Onboard (priority) |
| HITEC City | 1 | 0 | none | n/a | Onboard (priority) |
| Kondapur | 0 | 0 | none | n/a | No listing at all: find cafés first |
| Maisammaguda | 0 | 0 | none | n/a | No listing at all: find cafés first |

Not collected from the public API: opening hours per locality, upcoming events, distances and nearby localities. The page data and `getCafeLinks` already hold them; build the locality page from those only once the bookable count is 2. Games per locality come from the `supported_games` facet.

Note: the list call returned the first 50 cafés. Re-run with all pages before using these counts for outreach.

## 3. GTA 6 aggregate analysis (first-party analytics, 28 days to 28 Nov, aggregates only)

- GTA 6 sessions: peaked 20 Nov (116), 42 on 27 Nov. 524 sessions touched a `/gta6` page.
- Landing sessions by channel: Google/Bing organic 219, direct 37, AI assistants 10, Instagram 1, Meta ads 1.
- Top pages (sessions): `/gta6/hyderabad` 134, `/gta6/near-me` 107, `/gta6` 73, `/gta6/bengaluru` 35, `/gta6/mumbai` 32, `/gta6/gaming-cafe` 29, `/gta6/price` 26, `/gta6/india` 19.
- 136 of the 524 sessions went on to open a café page; 92 fired `venue_viewed`.
- Actions: city-ask opened 36 times (Mumbai 5, price 5, near-me 5), WhatsApp taps 3, café suggested 1 (Mumbai), `gta6_request_sent` 2.
- Stored enquiries: 9 slot requests, 1 café suggestion.
- Bookings created in 28 days: 2 confirmed, 2 pending, 4 failed, 2 no-show (all bookings, not GTA 6 only); 8 offline and 5 expired-online drop reservations. Conversion from GTA 6 page to paid booking is too small to rate: a handful of bookings from 524 sessions.
- Whole site, landing sessions: direct 387, organic 304, Meta ads 265, Instagram 182, other tagged links 75, WhatsApp 64, AI assistants 31.
- Caveat: this is first-party analytics (bots and internal sessions excluded where flagged). Search Console shows 16k impressions in 10 days, which these sessions do not contradict: impressions are not visits.

## 4. Search Console findings (3 months to 25 Nov 2026) and GTA 6 consolidation

**Shape of the data**
- Impressions were 50 to 450 a day until 17 Nov, then 1,400 to 3,100 a day from GTA 6's launch (18 to 25 Nov). Clicks went from 0 to 3 a day to 19 to 58 a day. CTR about 1.3% to 2.5%, average position about 7 to 8.
- **Brand is absent.** No query containing "khelo", "khel-o" or "khel o" appears except "khelo hyper gaming hyderabad" and "khel destination" (1 click each). Nobody finds KHEL-O by name yet, so the brand work fixes a real gap but will not show quickly.
- Demand is "gta 6 ... near me" (19 + 11 + 6 + 5 + 4 clicks on the top variants) and café names (Zega, LXG, MNG, RM7, 1VX, Rockstar). Café pages in Bengaluru get a lot of impressions (zega: 1,636; cafes/bengaluru: 931).
- Locality pages: **no impressions at all** for `/cafes/hyderabad/gachibowli`, `kompally`, `kukatpally`, `bowenpally`, `dilsukhnagar`. Applying the 2-bookable rule costs nothing.

**GTA 6 pages (clicks / impressions / avg position)**
| Page | Clicks | Impr. | Pos. | Decision |
|---|---|---|---|---|
| /gta6/hyderabad | 80 | 1,147 | 4.6 | Keep, main page |
| /gta6/near-me | 68 | 3,669 | 8.5 | Keep. Biggest impression pool, CTR 1.85%: improve the title and snippet. Still verify it is nearest-first before leaning on it |
| /gta6/gaming-cafe | 19 | 1,746 | 7.5 | Keep (not on your list; it earns clicks) |
| /gta6 | 16 | 232 | 6.0 | Keep as national hub |
| /gta6/price | 14 | 1,041 | 5.0 | Keep; must keep real per-café prices |
| /gta6/india | 12 | 1,267 | 8.0 | Do not fold into /gta6 yet: it earns as many clicks as the hub |
| /gta6/cities | 7 | 334 | 5.6 | Keep |
| /gta6/free | 2 | 26 | 6.2 | Keep while the offer exists |
| /gta6/alone | 2 | 85 | 7.3 | Low; review |
| /gta6/with-friends | 1 | 108 | 8.6 | Low; review |
| /gta6/at-night | 0 | 74 | 7.1 | Consolidation candidate |
| /gta6/without-ps5, /today, /online, /with-college-friends | 0 to 1 | 3 to 34 | | Consolidation candidates, one by one |

Empty-city pages with clicks (kept indexable for review): bengaluru 10, mumbai 10, chennai 5, rajkot 5, pune 4, kolkata 3, delhi 2. Cities with at most 1 click (ahmedabad 1, amritsar 1, madurai 1, nagpur 0, and the rest) are `noindex`.

I have not merged or redirected any GTA 6 page. The candidates have 0 to 2 clicks in 3 months; consolidating them is low risk but also low gain, so do it after the café-page and brand work.

## 5. Data you need to pull

**Google Search Console** (property `khel-o.com`; use the domain property if you have one)
1. Performance > Search results. Set the date range three times: Last 28 days, Last 3 months, Last 16 months.
2. For each range, open each tab (Queries, Pages, Countries, Devices) and press Export > Download CSV (or Google Sheets). Keep "Search type: Web".
3. Pages > Indexing > Page indexing: Export, then click "Discovered, currently not indexed" and export; then "Crawled, currently not indexed" and export.
4. Also export the Sitemaps report status for `sitemap.xml`.
Received and used (3-month Pages, Queries, Chart). Still useful: the 28-day and 16-month ranges, Countries and Devices, and the Page indexing exports (Discovered and Crawled, not indexed).

**Bing Webmaster Tools** (bing.com/webmasters)
1. Sign in, Add a site, "Import from Google Search Console" (verifies and imports sitemaps). Otherwise verify with the DNS CNAME or meta tag.
2. Sitemaps > submit `https://khel-o.com/sitemap.xml`.
3. URL Inspection for `/`, `/gta6/hyderabad`, `/cafes/hyderabad`.
4. Search Performance: export 3 months of queries and pages.
5. AI Performance (Copilot citations), where it exists in your account: export cited pages and queries.

**Ahrefs** (backlinks for khel-o.com, district.in, gamersguild.in): open this link in your browser and approve. Do not send credentials.
https://app.ahrefs.com/web/oauth/authorize?response_type=code&client_id=FVCZQBpwX4khMRJhs91Hsg%3D%3D&code_challenge=OtR-KiN6lKcNd11BNjnroLu3RqGOKNw6N6KPsSWY1VI&code_challenge_method=S256&redirect_uri=http%3A%2F%2Flocalhost%3A46854%2Fcallback&state=F-dBMCMdOa0XUbvmqRG67tIdDdmMHJ4qYg6j9cYEKDA&resource=https%3A%2F%2Fapi.ahrefs.com%2F
If the page after approval shows an error, copy the full address-bar URL and paste it here.

## 6. AI crawler policy (documented)

| Purpose | Bots | Status |
|---|---|---|
| Search and retrieval (cite and link KHEL-O) | Googlebot, bingbot, Applebot, OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot | Allowed |
| Model training | GPTBot, ClaudeBot, Google-Extended, Applebot-Extended | Allowed (decision 28 Nov 2026) |

Training access is a data-use choice. Nothing here claims it improves rankings. Opting out of training later (disallow those four) does not affect the search bots.

## 7. Tests

- `tsc --noEmit`: clean. ESLint on changed files: clean.
- Vitest: 24 files, 161 tests pass (new `src/lib/seoPolicy.test.ts`).
- Backend `tests/test_seo_service.py`: 9 pass (one test updated, one added for the bookable rule).
- `next build`: FAILED twice here with a `next/font` Google Fonts error (`JetBrains_Mono` loader, `reading '1'` of null) although fonts.googleapis.com is reachable from this machine. Not caused by a source change I made, but not proven either: run `next build` on a machine or branch where it works before any deploy.
- Not done: browser click-through of the changed pages (needs a built app).

## 8. Changed files

Backend: `app/repositories/cafe_repository.py`, `app/schemas/cafe.py`, `app/services/seo_service.py`, `tests/test_seo_service.py`.
Frontend modified: `next.config.js`, `src/app/layout.tsx`, `src/app/robots.ts`, `src/app/sitemap.ts`, `src/app/(customer)/(home)/page.tsx`, `src/app/(customer)/cafe/[id]/page.tsx`, `src/app/(customer)/cafes/[city]/[activity]/page.tsx`, `src/app/challenge/[slug]/page.tsx`, `src/app/gta6/[slug]/page.tsx`, `src/app/valorant/hyderabad/page.tsx`, `src/components/customer/ExploreClient.tsx`, `src/components/customer/HomeSections.tsx`, `src/constants/gta6.ts`, `src/constants/gta6Intents.ts`, `src/constants/guides.ts`, `src/lib/gta6Live.ts`, `src/lib/pricing.ts`, `src/types/cafe.ts`.
Added: `src/components/gta6/Gta6NoCafePage.tsx`, `src/lib/seoPolicy.test.ts`, this document.

## 9. Production deployment plan (not started)

1. You approve; commit on a feature branch (`feat/seo-brand-and-city-cleanup`).
2. Run `next build` where it works. Fix anything it finds.
3. Deploy to dev (`deploy_qa*.sh`). Check in a browser: homepage H1 and "What is KHEL-O?", `/gta6/jaipur` (lead capture, `noindex` in page source, no Hyderabad cafés), `/gta6/hyderabad` (indexable, ₹179), `/cafes/hyderabad/ps5` redirect, `/cafes/hyderabad/pc-gaming` and `/valorant` titles, `/sitemap.xml` (no `delete-account`, no empty cities, café `lastmod`), a private path header (`curl -I /admin` shows `X-Robots-Tag`).
4. Backend change is additive (a new `updatedAt` field): deploy backend first, then frontend.
5. After "promote dev to prod": `deploy_prod.sh`, then curl an API URL and check docker health (the deploy script's 200s are frontend only). Tag, ff-push main and dev.
6. After deploy: request indexing for `/` and `/gta6/hyderabad`; resubmit the sitemap in GSC and Bing; ping IndexNow.
7. Rollback: the previous release tag.
8. Calendar: the fee copy self-expires on 30 Nov; the Valorant page flips on 5 Dec evening; neither needs a redeploy.
