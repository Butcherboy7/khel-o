'use client';

import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** A review's photos, one at a time: swipe with a thumb, or use the arrows. */
export function ReviewPhotos({ photos, alt }: { photos: string[]; alt: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  if (!photos || photos.length === 0) return null;
  const many = photos.length > 1;

  function go(n: number) {
    const el = strip.current;
    if (el) el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' });
  }
  const arrow = 'absolute top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-opacity hover:bg-black/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white';

  return (
    <div className="relative mt-1 w-full max-w-md" role="group" aria-roledescription="carousel" aria-label={`${photos.length} photo${many ? 's' : ''}`}>
      <div
        ref={strip}
        onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className="flex snap-x snap-mandatory overflow-x-auto rounded-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {photos.map((u, k) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={u} src={u} alt={`${alt}, photo ${k + 1} of ${photos.length}`} loading="lazy" draggable={false} className="aspect-[4/3] w-full shrink-0 snap-center object-cover" />
        ))}
      </div>
      {many && i > 0 && (
        <button type="button" aria-label="Previous photo" onClick={() => go(i - 1)} className={`${arrow} left-2`}><ChevronLeft className="h-5 w-5" aria-hidden /></button>
      )}
      {many && i < photos.length - 1 && (
        <button type="button" aria-label="Next photo" onClick={() => go(i + 1)} className={`${arrow} right-2`}><ChevronRight className="h-5 w-5" aria-hidden /></button>
      )}
      {many && (
        <div className="pointer-events-none absolute bottom-2 left-0 right-0 flex justify-center gap-1.5" aria-hidden>
          {photos.map((u, k) => <span key={u} className={`h-1.5 rounded-full bg-white shadow transition-all ${k === i ? 'w-4' : 'w-1.5 opacity-60'}`} />)}
        </div>
      )}
    </div>
  );
}
