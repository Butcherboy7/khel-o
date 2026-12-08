'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { GTA6_ART } from '@/lib/gta6Art';
import { LatestResultCard } from '@/components/valorant/LatestResultCard';

/** GTA 6 first, then the latest champions. Turns by itself, pauses while a finger or mouse is on it, and swipes. */
export function HomeBannerRotator() {
  const [i, setI] = useState(0);
  const paused = useRef(false);
  const startX = useRef<number | null>(null);
  const N = 2;

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      if (!paused.current && document.visibilityState === 'visible') setI((n) => (n + 1) % N);
    }, 5500);
    return () => window.clearInterval(id);
  }, []);

  const slide = (n: number) => `col-start-1 row-start-1 transition-[opacity,visibility] duration-500 ${i === n ? 'visible opacity-100' : 'invisible opacity-0'}`;

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Highlights"
      onMouseEnter={() => { paused.current = true; }}
      onMouseLeave={() => { paused.current = false; }}
      onTouchStart={(e) => { paused.current = true; startX.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        paused.current = false;
        const x0 = startX.current; startX.current = null;
        if (x0 === null) return;
        const dx = e.changedTouches[0].clientX - x0;
        if (Math.abs(dx) > 40) setI((n) => (n + (dx < 0 ? 1 : N - 1)) % N);
      }}
      className="flex flex-col gap-1.5"
    >
      <div className="grid">
        <div className={slide(0)} aria-hidden={i !== 0}>
          <Link href="/gta6" className="group relative flex items-center gap-3 overflow-hidden rounded-2xl bg-gradient-to-r from-[#2a0f1c] via-[#7a1747] to-[#c2410c] p-2.5 text-white shadow-card">
            {/* eslint-disable-next-line @next/next/no-img-element -- static artwork from /public */}
            <img src={GTA6_ART[0]} alt="GTA 6 artwork" className="h-16 w-20 flex-none rounded-xl object-cover" />
            <span className="min-w-0 flex-1">
              <span className="block text-[10.5px] font-extrabold uppercase tracking-wider text-[#FFD9A8]">GTA 6 · Play it at a café</span>
              <span className="block truncate font-heading text-body-emphasis font-bold">Find a PS5 café for GTA 6</span>
              <span className="block text-caption text-white/80">Cafés that are GTA 6 ready, near you</span>
            </span>
            <ArrowRight className="h-5 w-5 flex-none text-white/80 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </div>
        <div className={slide(1)} aria-hidden={i !== 1}>
          <LatestResultCard />
        </div>
      </div>
      <div className="flex justify-center gap-1.5">
        {[0, 1].map((n) => (
          <button key={n} type="button" aria-label={n === 0 ? 'Show GTA 6' : 'Show the champions'} aria-current={i === n} onClick={() => setI(n)} className="flex h-6 w-6 items-center justify-center">
            <span className={`h-1.5 rounded-full bg-text-tertiary transition-all ${i === n ? 'w-5 opacity-100' : 'w-1.5 opacity-40'}`} />
          </button>
        ))}
      </div>
    </div>
  );
}
