'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { answerNudge, getNextNudge } from '@/lib/api/nudge';
import { trackAction } from '@/lib/api/analyticsEvents';
import { useAuthStore } from '@/store/authStore';
import { cn } from '@/lib/cn';

/**
 * One short, skippable question right after a paid booking ("What are you playing?").
 * Never a survey: one question, one tap or a few chips, Skip always there. The server
 * decides what to ask and only ever offers one per booking. `onActive` lets the page
 * hold back other asks while this one is on screen.
 */
export function PostBookingNudge({ bookingId, onActive }: { bookingId: string; onActive?: (active: boolean) => void }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [picked, setPicked] = useState<string[]>([]);
  const [state, setState] = useState<'ask' | 'saving' | 'thanks' | 'gone'>('ask');

  const { data: q } = useQuery({
    queryKey: ['nudge', bookingId],
    queryFn: () => getNextNudge(bookingId),
    enabled: isAuthenticated && Boolean(bookingId),
    staleTime: Infinity,
    retry: false,
  });

  const active = Boolean(q) && state !== 'gone';
  useEffect(() => { onActive?.(active); }, [active, onActive]);
  useEffect(() => {
    if (state !== 'thanks') return;
    const t = setTimeout(() => setState('gone'), 2200);
    return () => clearTimeout(t);
  }, [state]);

  if (!q || state === 'gone') return null;
  if (state === 'thanks') {
    return <p role="status" className="w-full rounded-2xl bg-success/10 px-4 py-3 text-left text-caption font-semibold text-success-dark">Nice. Noted 🎮</p>;
  }

  const send = async (answer: string[]) => {
    setState('saving');
    trackAction(answer.length ? 'nudge_answered' : 'nudge_skipped', { key: q.key });
    try {
      await answerNudge(bookingId, q.key, answer);
    } catch {
      /* a lost answer is fine: it is optional, and it will be asked again next time */
    }
    setState(answer.length ? 'thanks' : 'gone');
  };

  const tap = (key: string) => {
    if (state === 'saving') return;
    if (q.kind === 'single') return void send([key]);
    setPicked((p) => (p.includes(key) ? p.filter((x) => x !== key) : [...p, key]));
  };

  return (
    <section aria-labelledby="nudge-q" className="relative w-full rounded-2xl border border-border bg-card p-4 text-left">
      <button type="button" onClick={() => send([])} aria-label="Skip" className="absolute right-1.5 top-1.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary hover:bg-surface">
        <X className="h-4 w-4" aria-hidden />
      </button>
      <h2 id="nudge-q" className="pr-10 font-heading text-body font-bold text-text-primary">{q.text}</h2>
      <p className="mt-0.5 text-caption text-text-secondary">{q.why}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {q.options.map((o) => {
          const on = picked.includes(o.key);
          return (
            <button key={o.key} type="button" onClick={() => tap(o.key)} aria-pressed={q.kind === 'multi' ? on : undefined}
              className={cn('min-h-[40px] rounded-full border px-3 text-caption font-semibold transition-colors',
                on ? 'border-primary bg-primary text-white' : 'border-border bg-surface text-text-primary hover:border-primary')}>
              {o.label}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex items-center gap-3">
        {q.kind === 'multi' && (
          <button type="button" disabled={picked.length === 0 || state === 'saving'} onClick={() => send(picked)}
            className="min-h-[40px] rounded-xl bg-primary px-4 text-caption font-bold text-white disabled:opacity-40">Done</button>
        )}
        <button type="button" onClick={() => send([])} className="min-h-[40px] px-1 text-caption font-semibold text-text-secondary">Skip</button>
      </div>
    </section>
  );
}
