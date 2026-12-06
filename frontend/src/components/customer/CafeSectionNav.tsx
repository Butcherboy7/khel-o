'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';

export interface SectionLink { id: string; label: string }

/**
 * Jump links for a long page (the Amazon way): Setups, Games, Photos, Reviews, Location.
 * Sticks under the top bar, lights up the section you are in, and tapping one scrolls straight there.
 */
export function CafeSectionNav({ sections }: { sections: SectionLink[] }) {
  const [active, setActive] = useState(sections[0]?.id ?? '');
  const [show, setShow] = useState(false);
  const lock = useRef(0);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => {
      setShow(window.scrollY > 360);
      if (Date.now() < lock.current) return;
      let cur = sections[0]?.id ?? '';
      for (const s of sections) {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= 140) cur = s.id;
      }
      setActive(cur);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [sections]);

  // Keep the lit chip in view inside the bar.
  useEffect(() => {
    barRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [active]);

  if (sections.length < 2) return null;
  return (
    <nav
      aria-label="Jump to a section"
      className={cn(
        'fixed inset-x-0 top-0 z-30 border-b border-border bg-surface/95 pt-[env(safe-area-inset-top)] backdrop-blur transition-transform duration-200',
        show ? 'translate-y-0' : 'invisible -translate-y-full',
      )}
    >
      <div ref={barRef} className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 py-1.5 [scrollbar-width:none]">
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-current={active === s.id ? 'true' : undefined}
            onClick={() => {
              lock.current = Date.now() + 700;
              setActive(s.id);
              const el = document.getElementById(s.id);
              if (el) el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
            }}
            className={cn(
              'min-h-[40px] flex-none rounded-full px-4 text-body font-semibold transition-colors',
              active === s.id ? 'bg-secondary text-white' : 'text-text-secondary hover:bg-card',
            )}
          >
            {s.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
