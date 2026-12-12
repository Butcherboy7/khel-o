'use client';

import { useEffect, useState } from 'react';
import { fightFont } from '@/components/challenge/ChallengeHero';

/**
 * Desktop first screen, right side: photos from Open #1 roll by themselves, each with one line that says
 * what the room was like. Valorant-style: angled corners, signal-red ticks, big condensed type.
 * Reduced motion: one still photo, no timer.
 */
const SLIDES = [
  { n: '16', line: 'Radiant players were there.', sub: 'Top of the ladder, on a cafe PC.' },
  { n: '07', line: 'Immortals too.', sub: 'Every lobby had someone you know of.' },
  { n: '05', line: 'Tough competition.', sub: 'Every team came to win.' },
  { n: '10', line: 'Insane moments.', sub: 'The whole room reacted.' },
  { n: '08', line: 'Packed room.', sub: 'Everyone watched every round.' },
  { n: '09', line: 'You missed it.', sub: '2.0 is next. 16 spots only.' },
] as const;
const HOLD = 3200;

export function HeroReel() {
  const [i, setI] = useState(0);
  const [still, setStill] = useState(false);

  useEffect(() => {
    try { setStill(window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { /* fine */ }
  }, []);
  useEffect(() => {
    if (still) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') setI((x) => (x + 1) % SLIDES.length);
    }, HOLD);
    return () => window.clearInterval(t);
  }, [still]);

  const s = SLIDES[i];
  return (
    <figure
      className="vx-corner relative ml-auto hidden aspect-[4/5] w-[340px] flex-shrink-0 overflow-hidden bg-[#0F1923] shadow-[0_40px_80px_-30px_rgba(0,0,0,0.9)] ring-1 ring-white/15 md:block lg:w-[380px]"
      aria-label="Photos from KHEL-O × VALO 1.0 at XQZ"
    >
      {SLIDES.map((p, k) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={p.n}
          src={`/community/valorant-5v5-xqz/p${p.n}.webp`}
          alt=""
          loading={k === 0 ? 'eager' : 'lazy'}
          decoding="async"
          className={`vx-fade absolute inset-0 h-full w-full object-cover ${k === i ? 'vx-kb opacity-100' : 'opacity-0'}`}
          style={{ animationName: k === i && !still ? 'vx-kb' : 'none' }}
        />
      ))}
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(15,25,35,0.55)_0%,transparent_28%,transparent_45%,rgba(10,8,9,0.94)_100%)]" aria-hidden />

      {/* Progress ticks */}
      <div className="absolute inset-x-3 top-3 flex gap-1.5" aria-hidden>
        {SLIDES.map((p, k) => (
          <span key={p.n} className="h-[3px] flex-1 overflow-hidden bg-white/25">
            {k < i && <span className="block h-full w-full bg-[#FF4655]" />}
            {k === i && (
              <span
                key={i}
                className="block h-full w-full origin-left bg-[#FF4655]"
                style={still ? undefined : { animation: `vx-reel-fill ${HOLD}ms linear forwards` }}
              />
            )}
          </span>
        ))}
      </div>
      <span className="absolute left-3 top-7 inline-flex items-center gap-2 bg-black/60 px-2.5 py-1 text-[11.5px] font-bold uppercase tracking-[0.14em] text-[#ECE8E1]">
        <span className="vx-live-dot h-2 w-2 rounded-full bg-[#FF4655]" aria-hidden /> KHEL-O × VALO 1.0
      </span>

      {/* Caption: the FOMO line */}
      <figcaption className="absolute inset-x-4 bottom-4" aria-live="off">
        <span className="mb-2 block h-[3px] w-14 bg-[#FF4655]" aria-hidden />
        <span key={i} className={`${fightFont.className} vx-reel-line block text-[clamp(34px,3.4vw,46px)] font-bold uppercase leading-[0.92] text-[#ECE8E1]`}>
          {s.line}
        </span>
        <span key={`s${i}`} className="vx-reel-line mt-1.5 block text-[14px] font-semibold text-[#F2C94C]">{s.sub}</span>
      </figcaption>
      <span className="absolute bottom-4 right-4 text-[12px] font-bold tabular-nums tracking-[0.12em] text-white/60" aria-hidden>
        {String(i + 1).padStart(2, '0')}/{String(SLIDES.length).padStart(2, '0')}
      </span>
    </figure>
  );
}
