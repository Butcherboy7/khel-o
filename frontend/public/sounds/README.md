# Alert sounds

`booking-chime.wav` is played by `OwnerAlertProvider` when a booking lands while
an owner dashboard tab is open.

Requirements:
- Short (under 2 seconds) — it repeats until acknowledged.
- Loud and mid-to-high frequency, audible over a room of gaming PCs.
- Distinct from a phone ringtone, so counter staff do not reach for their pocket.

The file is a short synthesised two-note bell; replace it with a louder recording any time.

`booking-confirmed.mp3` is the 8-bit power-up sweep as the green tick pops on
the player's booking-confirmed screen (`BookingWelcome`, played via
`src/lib/confirmSound.ts`). Source: "powerUp1" from Kenney's Digital Audio
pack (https://kenney.nl/assets/digital-audio), CC0 1.0, no credit needed.
Trimmed, mono, peak -6.3 dBFS, 0.95 s.
