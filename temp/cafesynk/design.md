# CafeSynk live PC availability: v1 design (proposal)

Screens: https://claude.ai/artifact/1rqTQvpqcnUo5FPUwaRyiN

## Scope

- Read only. No booking or cancel calls to CafeSynk.
- Café page (`/cafe/[id]`) only. Explore and city lists never call CafeSynk.
- Logged-in users only.
- No caching: one live call each time a logged-in user opens the page.
- First café: XQZ Hyderabad, PC setup only. CafeSynk returns 42 PCs and no PS5s.

## Flow

    Café page (logged in, café has CafeSynk)
      └─ GET /api/v1/cafes/{cafe_id}/pc-status        (auth required)
           └─ GET {base_url}/v1/availability?type=pc   (x-api-key, 4 s timeout, no retry)

The café page renders first. PC status loads on its own and never blocks it.

## Backend

**Storage**, new table `cafe_integrations`: `cafe_id`, `provider` (`cafesynk`),
`base_url`, `api_key` (encrypted, as payout account numbers are in
`core/payout_encryption.py`), `tier_id` (the KHEL-O setup these PCs belong to),
`enabled`. Set by admin or script; no UI in v1.

**Client**, `services/cafesynk_client.py`: one function, `get_availability`.

**Endpoint** response:

    { "status": "ok", "tierId": "…", "total": 42, "free": 39,
      "pcs": [ { "number": 1, "free": true } ], "asOf": "2026-12-25T14:18:00Z" }

- `free` means `available` is true and `currentStatus` is `free`.
- `status` is `ok`, `closed` or `unavailable`. A failed call is `unavailable`, never "0 free".
- No CafeSynk ids, booking data or key reaches the browser.
- Café outside opening hours: return `closed` without calling CafeSynk.
- Per-user limit of about one call per 10 seconds. This is not a cache.
- Log status code and duration of each call, so we learn the real rate limit.

The public café detail response gets one flag, `hasLivePcStatus`, so the page
knows whether to show the block or the log-in prompt.

## Frontend

- `components/customer/LivePcStatus.tsx`, inside the PC setup card.
- `PcStatusSheet.tsx`: the PC grid, in the existing `BottomSheet`.
- React Query: `enabled` only when logged in, `staleTime: 0`, `gcTime: 0`,
  `refetchOnWindowFocus: false`, `retry: false`, no interval.
- For a CafeSynk café, hide the existing "N free now" line on the PC setup. It
  counts only KHEL-O bookings and would contradict the live number.

## Who sees what

| Visitor / state | Shows |
|---|---|
| Logged out | "Log in to see live PCs"; no call |
| Logged in | Count, time checked, PC grid on tap |
| Café closed | Opening time; no call |
| CafeSynk error or timeout | "Not available right now"; booking still works |
| Café without CafeSynk | Page unchanged |

## Known limits

- A KHEL-O booking whose player has not sat down yet is unknown to CafeSynk, so
  the count can be too high by those seats. The proper fix is phase 2: create
  the booking in CafeSynk.
- "Pick a time" still uses KHEL-O's own availability.

## Open decisions

1. Phase 1 shows CafeSynk's count unadjusted (proposed), or subtracts current KHEL-O bookings.
2. Show the PC-by-PC grid (proposed), or only the count.
3. Skip the call outside opening hours (proposed).

## To confirm before release

- With XQZ: permission to show PC status to customers.
- With CafeSynk: rate limits.
