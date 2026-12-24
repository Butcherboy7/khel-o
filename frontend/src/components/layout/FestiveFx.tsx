'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { festiveGreetings, festivePhase } from '@/lib/festive';
import { trackAction } from '@/lib/api/analyticsEvents';

const SEEN = 'khelo-festive-snow';
const COLORS = { christmas: ['#ffffff', '#a9c8e8', '#c9dcf0'], newyear: ['#d0453c', '#fabe32', '#269654', '#a9c8e8'] } as const;

interface Burst {
  id: number;
  bits: { left: number; size: number; delay: number; time: number; drift: number; color: string }[];
}

/**
 * Easter egg, 24 Dec to 3 Jan. Home gets one short fall of pixel snow (confetti from 28 Dec) per visit, and
 * tapping the logo on Home drops more with a greeting. Never blocks a tap, never moves anything on the page,
 * and stays off for people who ask their phone for less motion (they still get the greeting).
 */
export function FestiveFx() {
  const pathname = usePathname();
  const [burst, setBurst] = useState<Burst | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const taps = useRef(0);
  const timers = useRef<number[]>([]);
  const later = useCallback((fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); }, []);

  const fall = useCallback((count: number) => {
    const phase = festivePhase();
    if (!phase || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const colors = COLORS[phase];
    const id = Date.now();
    setBurst({ id, bits: Array.from({ length: count }, (_, i) => ({
      left: Math.random() * 100, size: 5 + Math.round(Math.random() * 2) * 3, delay: Math.random() * 1.6,
      time: 3 + Math.random() * 2, drift: Math.random() * 80 - 40, color: colors[i % colors.length],
    })) });
    later(() => setBurst((b) => (b?.id === id ? null : b)), 7000);
  }, [later]);

  useEffect(() => {
    const held = timers.current;
    return () => held.forEach((t) => window.clearTimeout(t));
  }, []);

  useEffect(() => {
    if (pathname !== '/' || !festivePhase()) return;
    try {
      if (!sessionStorage.getItem(SEEN)) {
        sessionStorage.setItem(SEEN, '1');
        later(() => fall(26), 1200);
      }
    } catch { /* private window: no snow, nothing else changes */ }
    const onTap = (e: MouseEvent) => {
      if (!(e.target as Element | null)?.closest?.('[data-brand-home]')) return;
      const lines = festiveGreetings();
      if (!lines.length) return;
      fall(40);
      setNote(lines[Math.min(taps.current, lines.length - 1)]);
      if (taps.current === 0) trackAction('festive_logo_tapped', { phase: festivePhase() ?? '' });
      taps.current += 1;
      const mine = taps.current;
      later(() => { if (taps.current === mine) setNote(null); }, 4000);
    };
    document.addEventListener('click', onTap);
    return () => document.removeEventListener('click', onTap);
  }, [pathname, fall, later]);

  return (
    <>
      {burst && (
        <div key={burst.id} aria-hidden className="pointer-events-none fixed inset-0 z-nav overflow-hidden">
          {burst.bits.map((b, i) => (
            <span
              key={i}
              className="festive-bit"
              style={{ left: `${b.left}%`, width: b.size, height: b.size, background: b.color, animationDelay: `${b.delay}s`, animationDuration: `${b.time}s`, ['--drift' as string]: `${b.drift}px` }}
            />
          ))}
        </div>
      )}
      <div role="status" className="pointer-events-none fixed inset-x-0 top-20 z-nav flex justify-center px-4">
        {note && <p className="rounded-xl bg-text-primary px-4 py-3 text-center text-body font-semibold text-white shadow-float">{note}</p>}
      </div>
    </>
  );
}
