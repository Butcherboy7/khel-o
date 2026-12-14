/**
 * The one soft confirmation bell heard when a booking is confirmed.
 *
 * Phones only let a page make sound after the person has tapped it, and iOS
 * Safari wants the audio unlocked inside that tap. So checkout calls
 * primeConfirmSound() synchronously in the Pay click: it opens a Web Audio
 * context, plays one silent frame to unlock it, and loads the clip. Minutes
 * later, after Razorpay (or a UPI app) returns, playConfirmSound() can play it.
 * Every step fails quietly: no sound is never an error. On iPhone the ringer
 * switch still mutes it.
 *
 * Clip: "soft notifications bell ding" by LegitCheese (Freesound 571513, CC0), see public/sounds/README.md.
 */
const SRC = '/sounds/booking-confirmed.mp3';
const VOLUME = 0.6;

let ctx: AudioContext | null = null;
let buffer: AudioBuffer | null = null;
let loading: Promise<void> | null = null;

function load(c: AudioContext): Promise<void> {
  loading ??= fetch(SRC)
    .then((r) => r.arrayBuffer())
    .then((data) => c.decodeAudioData(data))
    .then((b) => {
      buffer = b;
    })
    .catch(() => {
      loading = null;
    });
  return loading;
}

export function primeConfirmSound(): void {
  try {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const unlock = ctx.createBufferSource();
    unlock.buffer = ctx.createBuffer(1, 1, 22050);
    unlock.connect(ctx.destination);
    unlock.start(0);
    void load(ctx);
  } catch {
    /* no audio on this device */
  }
}

export async function playConfirmSound(): Promise<void> {
  try {
    // Not primed (e.g. the pass was opened from a fresh tab): try anyway. Chrome
    // allows it once the person has tapped the site; elsewhere it stays silent.
    if (!ctx) primeConfirmSound();
    const c = ctx;
    if (!c) return;
    if (c.state !== 'running') await c.resume().catch(() => {});
    if (!buffer) await load(c);
    if (!buffer || c.state !== 'running') return;
    const gain = c.createGain();
    gain.gain.value = VOLUME;
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.connect(gain).connect(c.destination);
    src.start();
  } catch {
    /* silent is fine */
  }
}
