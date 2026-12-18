'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, MessageCircle, Phone } from 'lucide-react';
import { getAdminPriorities, type PriorityItem } from '@/lib/api/admin';

const LEVEL: Record<PriorityItem['level'], { label: string; dot: string; chip: string }> = {
  now: { label: 'Now', dot: 'bg-error', chip: 'bg-error text-white' },
  today: { label: 'Today', dot: 'bg-warning', chip: 'bg-warning/15 text-warning' },
  week: { label: 'This week', dot: 'bg-text-tertiary', chip: 'bg-surface text-text-secondary' },
};
const waNum = (p: string) => `${p.replace(/\D/g, '').replace(/^0+/, '').replace(/^(\d{10})$/, '91$1')}`;
/** A first message already typed for the gamer lists, so the founder only taps Send. */
function opener(key: string, label: string, detail: string): string | null {
  const first = (label.split(' ')[0] || '').replace(/[^a-zA-Z]/g, '');
  const hi = `Hi${first && !/^(visitor|gamer)$/i.test(first) ? ` ${first[0].toUpperCase()}${first.slice(1).toLowerCase()}` : ''}, it's Abdullah from KHEL-O.`;
  const cafe = detail.split(' · ')[0];
  if (key === 'win_back') return `${hi} Thanks for playing at ${cafe}! Want to come back this week with your squad? Tell me a day and time and I'll get a slot confirmed for you.`;
  if (key === 'holds') return `${hi} Saw you wanted to play at ${cafe}. Tell me the day and time and I'll lock the slot for you.`;
  if (key === 'unpaid' || key === 'browsed') return `${hi} Saw you were trying to book${cafe ? ` at ${cafe}` : ''}. Did something stop you? I can help you get the slot.`;
  return null;
}
const wa = (p: string, text?: string | null) => `https://wa.me/${waNum(p)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

/** Where customers and cafés are slipping away, most urgent first. Tap a row to see who. */
export function Priorities() {
  const q = useQuery({ queryKey: ['admin', 'priorities'], queryFn: getAdminPriorities, staleTime: 60_000, refetchInterval: 120_000 });
  const [open, setOpen] = useState<string | null>(null);
  const items = q.data?.items ?? [];
  return (
    <section className="flex flex-col gap-2" aria-labelledby="leaks-title">
      <div>
        <h2 id="leaks-title" className="font-heading text-h3 text-text-primary">Where we&rsquo;re losing people</h2>
        <p className="text-caption text-text-secondary">Most urgent first. Tap one to see the names.</p>
      </div>
      {!q.data ? <div className="h-24 animate-pulse rounded-2xl bg-card" /> : items.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card px-4 py-3.5 text-body text-text-secondary">No leaks found right now.</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {items.map((p) => {
            const l = LEVEL[p.level];
            const isOpen = open === p.key;
            return (
              <li key={p.key}>
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : p.key)}
                  className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                  <span className={`h-2.5 w-2.5 flex-none rounded-full ${l.dot}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold text-text-primary">{p.title}</span>
                    <span className={`mt-0.5 inline-block rounded-full px-2 text-caption font-semibold ${l.chip}`}>{l.label}</span>
                  </span>
                  <span className="rounded-full bg-surface px-2.5 py-0.5 font-data text-caption font-bold tabular-nums text-text-primary">{p.count}</span>
                  <ChevronDown className={`h-4 w-4 flex-none text-text-tertiary transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
                </button>
                {isOpen && (
                  <div className="space-y-2 bg-surface/50 px-4 pb-3 pt-1">
                    <p className="text-body text-text-secondary">{p.why}</p>
                    {p.rows.length > 0 && (
                      <ul className="space-y-1">
                        {p.rows.map((r, i) => (
                          <li key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-card px-3 py-2">
                            <span className="min-w-0 flex-1"><b className="text-body">{r.label}</b><span className="block truncate text-caption text-text-secondary">{r.detail}</span></span>
                            {r.phone && <>
                              <a href={`tel:${r.phone}`} aria-label={`Call ${r.label}`} className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-2 text-caption font-semibold"><Phone className="h-3.5 w-3.5" /> Call</a>
                              <a href={wa(r.phone, opener(p.key, r.label, r.detail))} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${r.label}`} className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-2 text-caption font-semibold"><MessageCircle className="h-3.5 w-3.5" /> WhatsApp</a>
                            </>}
                          </li>
                        ))}
                      </ul>
                    )}
                    {p.count > p.rows.length && p.rows.length > 0 && <p className="text-caption text-text-secondary">Showing {p.rows.length} of {p.count}.</p>}
                    <Link href={p.href} className="inline-flex h-10 items-center rounded-lg bg-primary px-3 text-caption font-semibold text-white">Open the full list</Link>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
