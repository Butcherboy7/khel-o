'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * A row that scrolls sideways: swipe on a phone, arrow buttons on a computer (a mouse cannot swipe), and items
 * snap into place. The arrows only show when there is more to see in that direction.
 */
export function ScrollRow({ children, className, label, as = 'div', bleed = true }: { children: React.ReactNode; className?: string; label?: string; as?: 'div' | 'ul'; bleed?: boolean }) {
  const ref = useRef<HTMLElement | null>(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    measure();
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [measure, children]);

  const by = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * Math.max(240, (ref.current?.clientWidth ?? 0) * 0.8), behavior: 'smooth' });
  const Tag = as as 'div';
  const arrow = 'absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card/95 text-text-primary shadow-card backdrop-blur transition-opacity hover:bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary md:flex';

  return (
    <div className="relative">
      <Tag
        ref={ref as React.RefObject<HTMLDivElement>}
        onScroll={measure}
        aria-label={label}
        tabIndex={0}
        onKeyDown={(e: React.KeyboardEvent) => {
          if (e.key === 'ArrowRight') { e.preventDefault(); by(1); }
          if (e.key === 'ArrowLeft') { e.preventDefault(); by(-1); }
        }}
        className={cn('flex snap-x snap-proximity gap-3 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline-none', bleed && '-mx-4 scroll-px-4 px-4 sm:mx-0 sm:px-0', className)}
      >
        {children}
      </Tag>
      {edge.left && (
        <button type="button" onClick={() => by(-1)} aria-label="Scroll left" className={cn(arrow, 'left-1')}>
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </button>
      )}
      {edge.right && (
        <button type="button" onClick={() => by(1)} aria-label="Scroll right" className={cn(arrow, 'right-1')}>
          <ChevronRight className="h-5 w-5" aria-hidden />
        </button>
      )}
    </div>
  );
}
