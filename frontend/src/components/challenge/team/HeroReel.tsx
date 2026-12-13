'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { sfx } from '@/lib/vxSound';

/**
 * Desktop first screen, right side: Polaroids from Open #1 get slapped down one after another.
 * Each one lands with a hard slam (drops in big, hits, settles), a flash and a red shock ring, the stack
 * jolts, and the impact sound plays when the page sound is on. Older prints stay underneath, turned.
 * Reduced motion: one still print, no timer.
 */
const SLIDES = [
  { n: '16', line: 'Radiant players were there.', sub: 'Top of the ladder, on a cafe PC.' },
  { n: '07', line: 'Immortals too.', sub: 'Every lobby had someone you know of.' },
  { n: '05', line: 'Tough competition.', sub: 'Every team came to win.' },
  { n: '10', line: 'Insane moments.', sub: 'The whole room reacted.' },
  { n: '08', line: 'Packed room.', sub: 'Everyone watched every round.' },
  { n: '09', line: 'You missed it.', sub: '2.0 is next. 16 spots only.' },
] as const;
const HOLD = 1300;
// A fixed set of tilts so prints look thrown, not placed. Same every load: no layout surprise.
const TILTS = [-5, 4, -3, 6, -6, 3];

type Card = { id: number; k: number };

export function HeroReel({ variant = 'side' }: { variant?: 'side' | 'band' }) {
  const box = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  const [cards, setCards] = useState<Card[]>([{ id: 0, k: 0 }]);
  const [still, setStill] = useState(false);
  const [jolt, setJolt] = useState(false);
  const idRef = useRef(0);

  useEffect(() => {
    try { setStill(window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { /* fine */ }
    // Load every print up front so each slap lands with its photo already there.
    SLIDES.forEach((s) => { const im = new Image(); im.src = `/community/valorant-5v5-xqz/p${s.n}.webp`; });
  }, []);

  // Only the copy that is on screen runs (the other is display:none), so sound and battery are not wasted.
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Slap down the next (or previous) print. A tap or an arrow restarts the timer, so people go at their own pace.
  const [kick, setKick] = useState(0);
  const step = useCallback((dir: 1 | -1, byHand = false) => {
    idRef.current += 1;
    const id = idRef.current;
    setCards((prev) => {
      const k = (prev[prev.length - 1].k + dir + SLIDES.length) % SLIDES.length;
      return [...prev.slice(-3), { id, k }];
    });
    setJolt(true);
    window.setTimeout(() => setJolt(false), 300);
    // The print lands about 0.19 s into its drop: the shutter waits for that. By hand it fires at once.
    window.setTimeout(() => sfx('hit'), byHand ? 0 : 185);
    if (byHand) setKick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (still || !seen) return;
    const t = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      step(1);
    }, HOLD);
    return () => window.clearInterval(t);
  }, [still, seen, step, kick]);

  const top = cards[cards.length - 1];
  const s = SLIDES[top.k];

  return (
    <div className={`flex-shrink-0 ${variant === 'side' ? 'mx-auto hidden md:block' : 'md:hidden'}`}>
    <figure
      ref={box}
      onClick={() => step(1, true)}
      className={`relative cursor-pointer select-none ${variant === 'side'
        ? 'mx-auto h-[min(500px,54vh)] min-h-[380px] w-[min(500px,34vw)]'
        : 'mx-auto h-[400px] w-[min(300px,82vw)]'} ${jolt ? 'vx-jolt' : ''}`}
      aria-label="Photos from KHEL-O × VALO 1.0 at XQZ. Tap for the next photo"
    >
      {cards.map((c, idx) => {
        const depth = cards.length - 1 - idx; // 0 = on top
        const tilt = TILTS[c.id % TILTS.length];
        const isTop = depth === 0;
        const p = SLIDES[c.k];
        return (
          <div
            key={c.id}
            className={`absolute left-1/2 top-1/2 w-[84%] bg-[#ECE8E1] p-[3.5%] pb-0 shadow-[0_18px_34px_-10px_rgba(0,0,0,0.85)] ${isTop && !still ? 'vx-slap' : ''}`}
            style={{
              ['--r' as string]: `${tilt}deg`,
              ['--r0' as string]: `${tilt * -2.2}deg`,
              transform: `translate(-50%, -50%) rotate(${tilt}deg) scale(${1 - depth * 0.035})`,
              opacity: depth > 2 ? 0 : 1,
              filter: depth === 0 ? 'none' : `brightness(${1 - depth * 0.2})`,
              zIndex: idx,
              transition: 'transform .35s cubic-bezier(.16,1,.3,1), filter .35s, opacity .35s',
            }}
          >
            <div className="relative aspect-[4/3.3] w-full overflow-hidden bg-[#0F1923]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/community/valorant-5v5-xqz/p${p.n}.webp`} alt="" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
              <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(15,25,35,0.25),transparent_30%,rgba(15,25,35,0.35))]" aria-hidden />
              <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 bg-black/65 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#ECE8E1]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#FF4655]" aria-hidden /> VALO 1.0
              </span>
            </div>
            <div className="relative flex min-h-[86px] flex-col justify-center px-1 pb-2.5 pt-2">
              <span className="absolute left-1 top-0 h-[3px] w-10 bg-[#FF4655]" aria-hidden />
              <span className={`${fightFont.className} text-[clamp(26px,2.5vw,32px)] font-bold uppercase leading-[0.95] text-[#0F1923]`}>{p.line}</span>
              <span className="mt-0.5 text-[12.5px] font-semibold leading-tight text-[#5A4A44]">{p.sub}</span>
            </div>
            {isTop && !still && (
              <>
                <span className="vx-flash pointer-events-none absolute inset-0 bg-white" aria-hidden />
                <span className="vx-ring pointer-events-none absolute left-1/2 top-1/2 h-[120%] w-[120%] rounded-full border-[3px] border-[#FF4655]" aria-hidden />
              </>
            )}
          </div>
        );
      })}
      <span className="sr-only" aria-live="polite">{s.line} {s.sub}</span>
    </figure>
    <div className="mt-3 flex items-center justify-center gap-3">
      <button
        type="button"
        onClick={() => step(-1, true)}
        aria-label="Previous photo"
        className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-black/40 text-white backdrop-blur transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        <ChevronLeft className="h-5 w-5" aria-hidden />
      </button>
      <span className="min-w-[52px] text-center text-[13px] font-bold tabular-nums tracking-[0.12em] text-white/75" aria-hidden>
        {String(top.k + 1).padStart(2, '0')}/{String(SLIDES.length).padStart(2, '0')}
      </span>
      <button
        type="button"
        onClick={() => step(1, true)}
        aria-label="Next photo"
        className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FF4655] text-white transition-colors hover:bg-[#E63E4C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        <ChevronRight className="h-5 w-5" aria-hidden />
      </button>
    </div>
    </div>
  );
}
