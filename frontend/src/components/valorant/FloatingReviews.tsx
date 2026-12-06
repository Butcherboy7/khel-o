'use client';

import { Star } from 'lucide-react';
import css from './reveal.module.css';

export interface FloatReview { id: string; name: string; rating: number; comment: string | null }

/** Comments from people at the tournament, drifting up the stage one by one. Decorative: the real list is on the page. */
export function FloatingReviews({ reviews }: { reviews: FloatReview[] }) {
  const items = reviews.slice(0, 8);
  if (items.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 top-0 overflow-hidden" aria-hidden>
      {items.map((r, i) => (
        <div
          key={r.id}
          className={css.float}
          style={{
            left: `${[4, 38, 18, 52, 8, 44, 24, 56][i % 8]}%`,
            ['--delay' as string]: `${1.6 + i * 1.3}s`,
            ['--dur' as string]: `${8 + (i % 3)}s`,
          }}
        >
          <div className="rounded-2xl bg-white/95 px-3.5 py-2.5 text-[#17181C] shadow-float">
            <div className="flex items-center justify-between gap-3">
              <span className="text-caption font-extrabold">{r.name}</span>
              <span className="flex">{Array.from({ length: r.rating }, (_, k) => <Star key={k} className="h-3 w-3 fill-amber-400 text-amber-400" />)}</span>
            </div>
            {r.comment && <p className="mt-0.5 text-body leading-snug">{r.comment}</p>}
          </div>
        </div>
      ))}
    </div>
  );
}
