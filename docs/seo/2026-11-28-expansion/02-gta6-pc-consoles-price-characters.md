# 02. GTA VI: PC page, console architecture, price and characters

All statements below were checked on **28 Nov 2026**. They must carry a visible "Last checked" date and be re-checked before each publish. Search snippets were used, not Rockstar's own pages (I could not open them), so **before launch every fact must be re-confirmed against Rockstar's official GTA VI page and Newswire**.

## A. `/gta6/pc` (new route; no existing route serves this intent)

**Intent covered:** GTA 6 PC, PC release date, PC download, for PC, PC requirements, PC price, PC availability, Project Leonida, Leonida PC port.
Neighbours that already exist and must not be duplicated: `/gta6/online` (play without a console) and `/gta6/without-ps5`. `/gta6/pc` links to both and does not repeat their text.

**Title (accurate and clickable):** `GTA 6 PC: Not Out Yet. Play It in Hyderabad Right Now`
**Description:** `Is GTA 6 on PC? Not officially: Rockstar hasn't announced a date. What's confirmed, what Project Leonida was, and how to play GTA 6 on PS5 at a Hyderabad café today. Last checked 28 Nov 2026.`
**H1:** `GTA 6 on PC: what's real and what isn't`
**Top line (second line under H1):** KHEL-O is BookMyShow for gaming cafés. Discover gaming cafés, compare setups and prices, and book your next gaming session through one platform.
**Booking block directly under the intro (one tap to a café, 3 steps to pay):** "PC isn't out. GTA 6 is on PS5 now. Book it in Hyderabad:" followed by live café cards with Book buttons.

### Page structure (your 10 points)

1. **Current official PC availability.** "No. As of 28 Nov 2026 GTA VI is available only on PS5 and Xbox Series X|S. Rockstar has listed no PC version, date, store page or system requirements." Date-stamped box, editable from one constant.
2. **Has Rockstar announced a PC date?** "No." Add the one unconfirmed item, clearly labelled: "A report on 13 Oct 2026 (GamesBeat, citing anonymous sources) said a PC release was planned for early 2027. Rockstar did not comment. Treat it as a rumour." Take-Two's CEO pointed PC questions to Rockstar on the 9 Nov earnings call and gave no date. GTA V launched on consoles in 2013 and reached PC in 2015: context only, not a prediction.
3. **What Project Leonida was.** "An unofficial, fan-led attempt to run the console game on PC. KHEL-O and its venues have nothing to do with it." Keep it to what reputable reports agree on.
4. **What happened.** "Take-Two filed a DMCA notice with GitHub, processed 24 Nov 2026, removing the main repository and, by most reports, about 3,000 repositories including forks. Reports differ on whether the creator has stopped, and no court has ruled. Take-Two said the project was built on stolen console files." Write exactly this level of caution; do not say it was "illegal" or "proven".
5. **Unofficial project vs official PC release.** Short comparison: an official release comes from Rockstar or its listed stores, with a date, a store page and system requirements. Anything else is not an official release.
6. **Warnings.** Fake "GTA 6 PC download", leaked builds, key generators and "installer" files are common malware bait. Do not link to any. Do not name download sites. Advice: only trust Rockstar's own site and Newswire; do not run unknown executables.
7. **Current console availability.** PS5 and Xbox Series X|S, with the official India price from section C (labelled by platform).
8. **Find GTA VI cafés through KHEL-O.** Live Hyderabad café cards and a link to `/gta6/hyderabad` and `/gta6/near-me`.
9. **Get PC release updates on WhatsApp.** Button opens WhatsApp with a prefilled message "Hi KHEL-O! Please tell me if GTA 6 officially comes to PC." Logged as a demand signal of kind `gta6_pc_updates`.
10. **Interest poll.** "Would you play GTA VI on PC?" Yes / Maybe / No, one tap, stored as aggregate counts only.

**Must not:** link to leaks or downloads, say KHEL-O is affiliated with Rockstar, Take-Two or Project Leonida, show Rockstar logos or key art, or promise a PC date.
**Update process:** one constants block (`status`, `lastChecked`, `rumourNote`) read by the page, the meta description and the FAQ schema. A calendar reminder to re-check weekly until Rockstar announces something, and the same day Rockstar posts news.
**Schema:** `WebPage`, `FAQPage` (only for answers on the page), `BreadcrumbList`. No `Product` or `VideoGame` offer for a PC version that does not exist.

### Sources (checked 28 Nov 2026 via search snippets; open each before publishing)
- VGC, GTA 6 PC version: https://www.videogameschronicle.com/guide/gta-6-pc-version/
- Yahoo Tech, GTA 6 PC release date: https://tech.yahoo.com/gaming/articles/gta-6-pc-release-date-150338948.html
- Shattered, "1 build, 0 official dates": https://shattered.io/gta-6-pc-gamers-leak-catch-november-build-no-official-pc-date-nov-26/
- Beebom, Take-Two shuts down the unofficial port: https://beebom.com/gta-6-unofficial-pc-port-project-shut-down-by-take-two/
- ShiftDelete, DMCA and 3,007 repos: https://shiftdelete.net/en/take-two-dmca-gta-6-pc-port-leonida-github
- FMTweak, Leonida, DMCA and fake downloads: https://fmtweak.com/gta-6-fan-made-pc-port/
- Shattered, Leonida DMCA detail: https://shattered.io/leonida-dmca-one-repo-2900-forks-no-gta-6-pc-date-nov-26/
- TechRadar, Take-Two CEO on a PC port: https://www.techradar.com/gaming/consoles-pc/you-might-not-have-to-wait-long-for-gta-6-on-pc-as-take-two-ceo-teases-port
- Primary (must read before launch): Rockstar Games official GTA VI page and Rockstar Newswire.
Discrepancies found between sources: the creator's handle, the repository count (about 2,900 to 3,007), and whether the project "survived". The page states only what all agree on.

## B. Console architecture (no copy-paste pages)

| Page | Intent | Justified because | Status |
|---|---|---|---|
| `/gta6/ps5` | GTA 6 PS5, standard PS5, Slim | One compatibility guide: Standard, Slim and Pro run the same game; explain the real differences | New |
| `/gta6/ps5-pro` | GTA 6 PS5 Pro | Real, distinct content: Pro-specific enhancements | New, only with verified Pro availability at a partner café (see below) |
| `/gta6/xbox` | GTA 6 Xbox, Series X, Series S | One page covering X and S, explaining why S is weaker | New |
| `/gta6/price` | GTA 6 price, price in India, PS5 price, Xbox price, hourly café price | Already earns 14 clicks; extend it | **Existing, improve** |
| `/gta6/pc` | PC searches | Section A | New |
| `/gta6/near-me`, `/gta6/hyderabad`, `/gta6`, `/gta6/india`, city pages, intent pages | Unchanged URLs | | **Existing, kept** |

No separate "Slim" or "standard PS5" pages. A "PS5 Pro" page is built only if (a) a partner café really has a PS5 Pro (owners confirm per setup; today we hold platforms only) and (b) the facts below hold up against Rockstar and Sony sources.

**Verified performance facts (Digital Foundry, 18 Nov 2026; second-hand, confirm in the original):**
- All consoles target 30 fps; no 60 fps mode confirmed. The limit is CPU, not GPU.
- PS5 Pro: PSSR upscaling that Digital Foundry says "convincingly passes for native 4K"; ray-traced shadows.
- Base PS5 and Xbox Series X: 1440p with a softer upscale.
- Xbox Series S: 720p upscaled to about 1080p with FSR 4; the hardest to recommend.
Several outlets report a lower dip (about 20 to 23 fps in heavy scenes); numbers differ by source, so do not quote them.
Sources: https://www.techpowerup.com/355004/gta-6-reportedly-plays-best-on-ps5-pro-xbox-series-s-struggles , https://www.dexerto.com/gta/gta-6s-ps5-pro-upgrade-is-bigger-than-you-might-expect-3429387 , https://www.gtaboom.com/digital-foundry-finds-that-gta-6-indeed-runs-best-on-ps5-pro-b72f , https://games.gg/news/gta-6-console-performance-analysis/ .

**Every console page:** top line, live Hyderabad cafés that have that platform (from the café data, never typed), Book buttons, and a link to price.

## C. GTA VI price (three different numbers, never mixed on one line)

| Number | What it is | Value (28 Nov 2026) | Source |
|---|---|---|---|
| Official game price, India, PS5 | Cost to buy the game | Standard ₹5,999; Ultimate ₹7,499 (US $79.99 / $99.99) | YourStory, Esquire India, Latestly, Business Today (links below) |
| Official game price, Xbox India | Cost to buy the game | **Not confirmed in anything I found**: leave blank until the Microsoft Store page is checked | n/a |
| Console ownership cost | Buying a PS5 or Xbox | **Not researched**: needs separate, current sourcing | TBD |
| Café hourly price | What a player pays at a partner café | Live from our data (e.g. ₹179/hr for a ₹180 setup after the ₹1 drop) | Our database |

Sources: https://yourstory.com/2026/11/gta-6-is-here-everything-indian-players-need-to-know , https://www.esquireindia.co.in/tech-and-auto/gaming/gta-6-price-editions-preorders-release-date-in-india , https://www.latestly.com/gaming/gta-6-pre-orders-live-check-india-price-for-standard-ultimate-editions-and-release-date-7522951.html , https://www.businesstoday.in/latest/trends/photo/gta-6-arrives-at-midnight-on-19-november-india-price-preload-and-editions-565630-2026-11-04 . Verify on the PlayStation India page before publishing. Earlier ₹6,000 to ₹6,499 figures were pre-launch estimates and must not appear.

## D. Characters

- **Start with one guide:** `/gta6/characters`. Not an "everything we know" essay: official facts only.
- **Verified so far:** Rockstar's official character list names **Lucia Caminos** and **Jason Duval** as the two playable leads. Other names reported by several outlets (Raul Batista, Cal Hampton, Boobie Ike, Dre'Quan Priest, the Real Dimez, Brian Heder) must each be checked against Rockstar's own pages before being listed. Counts of "confirmed characters" differ between outlets (6, 10, 13) so do not publish a number.
- **Not verified:** "Mandy": I found nothing. Voice-actor credits: I found no official credit, and one claimed name was explicitly denied by the actor named. **No actor names, no biographies, no story detail.**
- **Individual character pages** only for names with real search demand in Search Console (our 3-month data has no character queries at all yet, so none are justified today) and with unique official content. Spoilers only under a labelled "Spoilers" heading.
- Sources: https://www.gamesradar.com/games/grand-theft-auto/gta-6-characters , https://pcgamer.com/games/action/grand-theft-auto/gta6-characters , https://www.pcgamesn.com/grand-theft-auto-6/characters , https://www.redbull.com/ie-en/gta-6-characters-cast . Primary: Rockstar's GTA VI site.
- Bridge to KHEL-O: "Play as Lucia and Jason at a PS5 café in Hyderabad" with live café cards. Do not use Rockstar images or logos.

## E. Search-data note

Search Console (3 months to 25 Nov) has no queries yet for PC, console models, characters or price beyond a few ("gta 6 price" 1 click). That means this is an opportunity bet, not demand evidence. Sequence the pages by effort and fit: PC first (single, high-intent, news-driven), then console guide, then extend price. Characters last.

## F. Hobby and social expansion (your section H)

Map each topic to experiences we can really book, one hub each, and only after supply is checked: gaming with friends (`/gta6/with-friends` exists), retro gaming, meetups, indoor activities, "chill near college", group gaming, events (Valorant 5v5 shows the pattern), VR and arcade, snooker and pool (`/cafes/hyderabad/snooker` exists and Search Console shows snooker queries). Do not create these as keyword pages until a real venue and a real offer exist for each.
