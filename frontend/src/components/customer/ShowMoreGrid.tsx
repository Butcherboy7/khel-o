'use client';

import { Children, useState, type ReactNode } from 'react';
import { trackAction } from '@/lib/api/analyticsEvents';

/** Shows the first few cards; the rest stay in the page's HTML (search still sees their links) until "Show more". */
export function ShowMoreGrid({ children, first, more, className }: { children: ReactNode; first: number; more: number; className: string }) {
  const items = Children.toArray(children);
  const [visible, setVisible] = useState(first);
  return (
    <>
      <div className={className}>
        {items.map((c, i) => <div key={i} className={i < visible ? 'contents' : 'hidden'}>{c}</div>)}
      </div>
      {items.length > visible && (
        <button
          type="button"
          onClick={() => { trackAction('city_show_more', { visible }); setVisible((v) => v + more); }}
          className="min-h-[48px] w-full rounded-2xl border border-border bg-card text-body font-bold text-text-primary shadow-card transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          Show {Math.min(more, items.length - visible)} more
        </button>
      )}
    </>
  );
}
