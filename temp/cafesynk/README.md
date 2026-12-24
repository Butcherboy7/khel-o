# CafeSynk integration: work in progress (temporary folder)

Saved 25 Dec 2026. No application code has been written yet.

## Files

- `openapi.yaml`: CafeSynk API, written from their email, checked with GET calls only.
- `design.md`: proposed backend and frontend design.
- `screens/preview.html`: all six screens; open in a browser.
- `screens/*.dc.html`, `canvas.json`, `gen.py`: canvas sources. Counts and busy PCs are sample data.
- Canvas: https://claude.ai/artifact/1rqTQvpqcnUo5FPUwaRyiN

The API key is **not** in this folder. It is in the CafeSynk email.

## Decided

- Show a gaming centre's live availability on its own page, not in the list, to stay clear of rate limits.
- Logged-in users only.
- No caching in this build: a live request each time a user opens the page.

## Proposed, not yet confirmed

1. Show CafeSynk's count unadjusted (the last question asked), or subtract current KHEL-O bookings.
2. PC-by-PC grid on tap, or only the count.
3. No CafeSynk call outside opening hours (a small exception to "every page open").
4. Light per-user limit of about one call per 10 seconds.
5. Hide the existing "N free now" line on the CafeSynk-backed PC setup.
6. New `cafe_integrations` table with the key encrypted.

## What we know about CafeSynk

- One key, one venue: XQZ Hyderabad (listed on KHEL-O as XQZ Hyderabad, Gachibowli).
- 42 PCs with gaps in numbering (highest 56), no consoles returned.
- Live GET responses matched the email's fields. POST and cancel are untested.
- `/v1/slots` ignores opening hours. Calls took about 0.7 to 2.3 s.
- No temporary hold: a booking is confirmed as soon as it is created (matters for phase 2).
- Premium is cloud-run per their site; how the booking API sits behind it is inference.

## Ask CafeSynk / XQZ

- Rate limits, and whether a booking hold can be added.
- Whether PS5s can be enabled.
- How a second venue gets access.
- XQZ's permission to show PC status to customers.
