# CafeSynk: live free PCs on a café page

CafeSynk is the software some cafés use to manage their PCs. KHEL-O reads from it
to show how many PCs are free right now. It never books or cancels anything there.

## Behaviour

| Visitor / state | What the café page shows |
|---|---|
| Logged out | "Log in to see live PCs". No call to CafeSynk. |
| Logged in | "18 of 21 PCs free now", and a grid of PC numbers on tap. |
| Café closed | A closed message. No call to CafeSynk. |
| CafeSynk fails or takes over 4 s | "Not available right now". Booking still works. |
| Café not connected | Unchanged. |

Only the café page asks, never a list. Nothing is cached. One user can cause at
most 6 calls a minute per server process.

## Connect a café

Run where the backend runs. The key is stored encrypted with `PAYOUT_ENCRYPTION_KEY`
and must never be committed.

    CAFESYNK_API_KEY=... python -m scripts.connect_cafesynk \
      --cafe <cafe slug> --tier "<PC setup name>" --base-url https://<name>.cafesynk.com

Add `--disable` with `--cafe` to switch it off.

## Files

- Backend: `services/cafesynk_client.py`, `services/pc_status.py`,
  `models/cafe_integration.py`, `GET /api/v1/cafes/{id}/pc-status`
- Frontend: `components/customer/LivePcStatus.tsx`
- Their API: [openapi.yaml](openapi.yaml), written from their email. POST and cancel are untested.
