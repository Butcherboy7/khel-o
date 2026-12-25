'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { trackAction } from '@/lib/api/analyticsEvents';
import { nextQuick, QUIET_AFTER_ANSWER, QUIET_AFTER_CLOSE, type QuickQuestion, type QuickState } from '@/lib/quickAsk';

const KEY = 'khelo_quick_ask';

function read(): QuickState | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return v && Array.isArray(v.done) && typeof v.at === 'number' ? v : null;
  } catch {
    return null;
  }
}

/**
 * One question, one tap, no sign-in and no pop-up: it sits in the list and is easy to scroll past.
 * Two quiet days after an answer, two quiet weeks after a close. Totals show in Admin → Behaviour.
 */
export function QuickAsk({ where }: { where: string }) {
  const [q, setQ] = useState<QuickQuestion | null>(null);
  const [thanks, setThanks] = useState(false);

  useEffect(() => {
    try {
      // No storage (private window) means we could not remember a "no", so don't ask at all.
      localStorage.setItem(`${KEY}_t`, '1');
      localStorage.removeItem(`${KEY}_t`);
      setQ(nextQuick(read(), Date.now()));
    } catch {
      /* stay hidden */
    }
  }, []);

  if (!q) return null;

  const remember = (wait: number) => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ done: [...(read()?.done ?? []), q.key], at: Date.now() + wait }));
    } catch {
      /* it may ask again, that's fine */
    }
  };

  if (thanks) {
    return <p role="status" className="px-1 py-2 text-center text-caption font-semibold text-success-dark">Thanks, that helps.</p>;
  }

  return (
    <section aria-label="Quick question" className="relative rounded-2xl border border-border bg-card px-4 py-3">
      <button
        type="button"
        aria-label="Close this question"
        onClick={() => { remember(QUIET_AFTER_CLOSE); trackAction('quick_close', { q: q.key, where }); setQ(null); }}
        className="absolute right-0.5 top-0.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary hover:bg-surface"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
      <p className="pr-9 text-body font-bold text-text-primary">{q.text}</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {q.options.map((o) => (
          <button
            key={o.key}
            type="button"
            onClick={() => { remember(QUIET_AFTER_ANSWER); trackAction('quick_answer', { q: q.key, a: o.key, where }); setThanks(true); }}
            className="min-h-[44px] rounded-full border border-border bg-surface px-3.5 text-caption font-semibold text-text-primary transition-colors hover:border-primary/50"
          >
            {o.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-text-secondary">Optional. Cafés and brands only ever see totals, never you.</p>
    </section>
  );
}
