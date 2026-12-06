'use client';

import { useEffect, useId, useState } from 'react';
import { Info } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * A short note that pops up beside a setup, then fades away into a small ⓘ you can tap
 * to read it again. Used for "GTA 6 is in high demand, it may be busy".
 */
export function DemandNote({ text, label = 'About this setup', autoOpen = true }: { text: string; label?: string; autoOpen?: boolean }) {
  const [open, setOpen] = useState(autoOpen);
  const [touched, setTouched] = useState(false);
  const id = useId();

  // It says its piece once, then tucks itself away. Tapping the icon keeps it open.
  useEffect(() => {
    if (touched || !open) return;
    const t = window.setTimeout(() => setOpen(false), 5000);
    return () => window.clearTimeout(t);
  }, [touched]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <span className="relative inline-flex align-middle">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => {
          e.stopPropagation();
          setTouched(true);
          setOpen((o) => !o);
        }}
        className="relative z-10 inline-flex h-6 w-6 items-center justify-center rounded-full text-primary hover:bg-primary/10"
      >
        <Info className="h-4 w-4" aria-hidden />
      </button>
      <span
        id={id}
        role="status"
        className={cn(
          'pointer-events-none absolute left-0 top-7 z-20 w-60 rounded-xl bg-secondary px-3 py-2 text-caption font-semibold leading-snug text-white shadow-float transition-all duration-500',
          open ? 'translate-y-0 opacity-100' : 'invisible -translate-y-1 opacity-0',
        )}
      >
        {text}
      </span>
    </span>
  );
}
