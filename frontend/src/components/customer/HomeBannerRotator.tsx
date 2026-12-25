'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { GTA6_ART } from '@/lib/gta6Art';
import { SnowCap } from '@/components/layout/FestiveDecor';
import { LatestResultCard } from '@/components/valorant/LatestResultCard';

const N = 2;

/**
 * GTA 6 first, then the latest champions. Swipe with a thumb (native scroll-snap), tap the arrows, or let it turn
 * by itself; it pauses while a finger or mouse is on it. Slides are exactly as wide as the screen area, so it fits any size.
 */
export function HomeBannerRotator() {
  const strip = useRef<HTMLDivElement>(null);
  const paused = useRef(false);
  const [i, setI] = useState(0);

  function go(n: number) {
    const el = strip.current;
    if (el) el.scrollTo({ left: ((n % N) + N) % N * el.clientWidth, behavior: 'smooth' });
  }

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      const el = strip.current;
      if (!el || paused.current || document.visibilityState !== 'visible') return;
      const cur = Math.round(el.scrollLeft / el.clientWidth);
      el.scrollTo({ left: ((cur + 1) % N) * el.clientWidth, behavior: 'smooth' });
    }, 5500);
    return () => window.clearInterval(id);
  }, []);

  const arrow = 'absolute top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:h-10 sm:w-10';

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Highlights"
      onMouseEnter={() => { paused.current = true; }}
      onMouseLeave={() => { paused.current = false; }}
      onTouchStart={() => { paused.current = true; }}
      onTouchEnd={() => { window.setTimeout(() => { paused.current = false; }, 4000); }}
      className="relative"
    >
      <SnowCap className="-top-[7px] left-3 w-[58%] md:w-[34%]" />
      <div className="relative">
        <div
          ref={strip}
          onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
          className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div className="w-full shrink-0 snap-center" aria-hidden={i !== 0}>
            <Link href="/gta6" tabIndex={i === 0 ? 0 : -1} draggable={false} className="group relative flex h-full items-center gap-3 overflow-hidden rounded-2xl bg-gradient-to-r from-[#2a0f1c] via-[#7a1747] to-[#c2410c] p-2.5 pr-12 text-white shadow-card sm:gap-4 sm:p-3 sm:pr-14 md:p-4">
              {/* eslint-disable-next-line @next/next/no-img-element -- static artwork from /public */}
              <img src={GTA6_ART[0]} alt="GTA 6 artwork" draggable={false} className="h-16 w-20 max-[359px]:w-14 flex-none rounded-xl object-cover sm:h-20 sm:w-28 md:h-24 md:w-36" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-extrabold uppercase tracking-wider text-[#FFD9A8] md:text-caption">GTA 6 · Play it at a café</span>
                <span className="block truncate font-heading text-body-emphasis font-bold md:text-h3">Find a PS5 café for GTA 6</span>
                <span className="block text-caption text-white/80 md:text-body">Cafés that are GTA 6 ready, near you</span>
              </span>
              <ArrowRight className="h-5 w-5 max-[359px]:hidden flex-none text-white/80 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </div>
          <div className="w-full shrink-0 snap-center [&>a]:pr-12 sm:[&>a]:pr-14" aria-hidden={i !== 1}>
            <LatestResultCard />
          </div>
        </div>
        <button type="button" aria-label="Previous highlight" onClick={() => go(i - 1)} className={`${arrow} left-1.5`}><ChevronLeft className="h-5 w-5" aria-hidden /></button>
        <button type="button" aria-label="Next highlight" onClick={() => go(i + 1)} className={`${arrow} right-1.5`}><ChevronRight className="h-5 w-5" aria-hidden /></button>
      </div>
      {/* Dots sit on the banner itself so they take no row of their own; the arrows and a swipe do the turning. */}
      <div aria-hidden className="pointer-events-none absolute bottom-1.5 left-1/2 flex -translate-x-1/2 gap-1">
        {Array.from({ length: N }, (_, n) => (
          <span key={n} className={`h-1 rounded-full bg-white transition-[width,opacity] duration-300 ${i === n ? 'w-4 opacity-90' : 'w-1 opacity-40'}`} />
        ))}
      </div>
    </div>
  );
}
