# Alert sounds

`booking-chime.wav` is played by `OwnerAlertProvider` when a booking lands while
an owner dashboard tab is open.

Requirements:
- Short (under 2 seconds) — it repeats until acknowledged.
- Loud and mid-to-high frequency, audible over a room of gaming PCs.
- Distinct from a phone ringtone, so counter staff do not reach for their pocket.

The file is a short synthesised two-note bell; replace it with a louder recording any time.

`booking-confirmed.mp3` is a plain soft notification-bell ding as the green tick
pops on the player's booking-confirmed screen (`BookingWelcome`, played via
`src/lib/confirmSound.ts`). Source: "soft notifications bell ding" by LegitCheese
(https://freesound.org/people/LegitCheese/sounds/571513/), CC0 1.0, no credit
needed. Trimmed, mono, 0.69 s.
