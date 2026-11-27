# KHEL-O search expansion: plan for review (28 Nov 2026)

Status: **design and content only. Nothing is built, committed or deployed.** Every item needing your approval is in section 6.

Files here:
- `01-localities.md`: the 66-locality plan, data, page spec, two drafts.
- `02-gta6-pc-consoles-price-characters.md`: PC page brief with sources, console architecture, price and character plans.
- `03-conversion-whatsapp-linking-phases.md`: the 3-step rule, titles, WhatsApp flow, linking, URLs, phases.
- `_locality_table.md`: generated table used by file 01.

## 1. What I changed in my approach after your clarification

- **Nothing existing is removed or de-indexed.** I have now switched off, in the local working tree, the three changes that conflicted with your rule A: the `noindex` on empty GTA 6 cities, their removal from the sitemap, and the "2 bookable cafés" locality rule (code flags `GTA6_NOINDEX_EMPTY_CITIES = false` and `MIN_INDEXABLE_BOOKABLE_AREA = 0`; tests updated and passing). Kept: the honest "no café here yet" view, which stops Hyderabad cafés being shown as local. `docs/seo/2026-11-28-seo-execution.md` describes the earlier version and is superseded on those points.
- **Hyderabad cafés on every GTA 6 page, clearly labelled.** Your order is compatible with the honest approach: on a Pune page the block reads "Live in Hyderabad: book these now". It is a separate, labelled block. It is never called local, never listed as nearby, never placed in structured data as available in Pune.
- **Every GTA 6 and PC page ends in a booking path.** PC pages say plainly "not released on PC, but you can play GTA 6 on PS5 in Hyderabad now".

## 2. Facts I verified today (sources in file 02)

- GTA VI released **19 Nov 2026 on PS5 and Xbox Series X|S**. No official PC version, date, store page or requirements.
- One unconfirmed report (GamesBeat, 13 Oct, anonymous sources) says a PC release is planned in Q1 2027. Rockstar did not comment. **We must not state it as fact.**
- Project Leonida (unofficial) was removed from GitHub after a Take-Two DMCA notice processed 24 Nov 2026 (about 3,007 repos incl. forks). Take-Two says it was built on stolen console files. No court has ruled. Reports differ on whether the creator has stopped.
- India standard price on PS5: ₹5,999, Ultimate ₹7,499 (retail reports). **No confirmed Xbox rupee price.**
- Digital Foundry (18 Nov): all consoles 30 fps; PS5 Pro looks closest to native 4K (PSSR, ray-traced shadows); base PS5 and Series X render 1440p; Series S 720p upscaled with FSR 4 and is the weakest.
- Characters: Rockstar's official list names Lucia Caminos and Jason Duval. **I found no official cast credit for the actors, and nothing for "Mandy"**: not usable until verified.

## 3. Data gaps that block the plan

1. **None of the 6 bookable Hyderabad cafés has coordinates** (latitude/longitude are empty). Radius search and "nearest café" cannot work until they are set. My distances in this pack are **provisional**: I geocoded each café to its locality centre, so DG and Rockstar (both Bowenpally) show identical points. Real distances need owner-confirmed pins.
2. The `city` field is dirty for some cafés (values "Kukatpally" and "Afzal Nagar" appear where a locality was typed as the city).
3. We have no locality table. I built one (66 localities, OpenStreetMap centres): `locality_centres.json` in this folder, to be turned into a seed list.
4. Hardware claims ("PS5 Pro", "Slim", "Series S") need per-setup data. Today we know platforms only. Do not claim a model until owners confirm it.

## 4. Principle

Every search ends in a relevant café, a clearly labelled nearby alternative, an enquiry, or a demand signal. No dead ends, no false locality claims.

## 5. Titles

I will write punchy titles that make a person want to click. They must stay true: Google rewrites titles it finds misleading, and a title that over-promises (free, leaked, available near you, PC download) raises bounce and risks the site's standing. See file 03 for examples.

## 6. Approvals I need (nothing proceeds without these)

1. **Confirm the revert above** (done locally; nothing was ever live). Any future noindex, redirect or sitemap removal comes to you as a separate proposal.
2. **Geocode the 6 bookable cafés** (needs your or the owners' confirmation of each pin, and a production data write).
3. **Create `/gta6/pc`** as a new route (no existing route covers it).
4. **Build the locality system** (seed table of ~60, page template, radius filter, demand table). Needs a database migration.
5. **WhatsApp flow**: extend the existing request form and add the three states (submitted, opened, received). "Received" can only be known if a message hits the WhatsApp number or the WhatsApp Business API is connected: a decision for you (file 03).
6. **A 3-step booking audit on dev** before any promise of "three steps".
