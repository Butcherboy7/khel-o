'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { VALORANT_PHOTOS } from '@/challenges/valorant-5v5-xqz-result';

/** Photos from the day, crossfading on their own, so people remember it before they rate it. Still for reduced motion. */
export function EventPhotoRotator({ caption }: { caption: string }) {
  const photos = VALORANT_PHOTOS.slice(0, 10);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const startX = useRef<number | null>(null);
  const go = (d: number) => { setPaused(true); setI((n) => (n + d + photos.length) % photos.length); };
  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % photos.length), 2600);
    return () => window.clearInterval(t);
  }, [paused, photos.length]);

  return (
    <figure className="flex flex-col gap-2">
      <div
        className="relative aspect-[16/10] w-full touch-pan-y select-none overflow-hidden rounded-2xl bg-secondary shadow-card"
        onTouchStart={(e) => { startX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (startX.current == null) return;
          const dx = e.changedTouches[0].clientX - startX.current;
          startX.current = null;
          if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
        }}
      >
        {photos.map((p, k) => (
          // eslint-disable-next-line @next/next/no-img-element -- static event photos
          <img
            key={p.full}
            src={p.full}
            alt={k === i ? p.alt : ''}
            aria-hidden={k !== i}
            loading={k < 2 ? 'eager' : 'lazy'}
            className="absolute inset-0 h-full w-full object-cover transition-opacity duration-700"
            style={{ opacity: k === i ? 1 : 0 }}
          />
        ))}
        <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className="absolute left-2 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/65 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
          <ChevronLeft className="h-6 w-6" aria-hidden />
        </button>
        <button type="button" onClick={() => go(1)} aria-label="Next photo" className="absolute right-2 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/65 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
          <ChevronRight className="h-6 w-6" aria-hidden />
        </button>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-4 pb-3 pt-10">
          <p className="text-caption font-bold text-white">{caption}</p>
          <div className="mt-2 flex gap-1" aria-hidden>
            {photos.map((p, k) => (
              <span key={p.full} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
                <span className="block h-full rounded-full bg-white transition-all duration-500" style={{ width: k === i ? '100%' : k < i ? '100%' : '0%' }} />
              </span>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}
