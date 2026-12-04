'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, CirclePlay, Search } from 'lucide-react';
import { getToday } from '@/lib/api/acquisition';
import { GUIDES, type GuideId } from '@/lib/acquisition/guides';
import { inputCls } from '@/components/acquisition/bits';
import { cn } from '@/lib/cn';

/** Where each walkthrough runs. Café steps run on the Practice Café, so nothing real is touched. */
const AREAS: { id: GuideId; where: 'today' | 'cafes' | 'followups' | 'practice' }[] = [
  { id: 'welcome', where: 'today' }, { id: 'cafe', where: 'practice' }, { id: 'call', where: 'practice' },
  { id: 'profile', where: 'practice' }, { id: 'setups', where: 'practice' }, { id: 'photos', where: 'practice' },
  { id: 'checklist', where: 'practice' }, { id: 'send', where: 'practice' }, { id: 'cafes', where: 'cafes' }, { id: 'followups', where: 'followups' },
];

const ALWAYS = [
  { q: 'What must I never ask or write down?', a: 'Never ask for or write passwords, OTPs, card numbers, UPI PINs or bank details. KHEL-O blocks notes that look like payment details.' },
  { q: 'Who puts the café live?', a: 'Your founder. After you tap “Send for review”, they check it and either put it live or tell you exactly what to fix.' },
];

export default function InternHelp() {
  const today = useQuery({ queryKey: ['acq', 'today'], queryFn: getToday, staleTime: 30_000 });
  const practice = today.data?.practiceCafeId;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const href = (id: GuideId, where: (typeof AREAS)[number]['where']) =>
    where === 'today' ? `/intern?tour=${id}` : where === 'cafes' ? `/intern/cafes?tour=${id}` : where === 'followups' ? `/intern/follow-ups?tour=${id}`
      : practice ? `/intern/cafes/${practice}?tour=${id}` : null;

  const doubts = useMemo(() => {
    const all = [...ALWAYS, ...Object.values(GUIDES).flatMap((g) => g.doubts)];
    const seen = new Set<string>();
    const uniq = all.filter((d) => (seen.has(d.q) ? false : (seen.add(d.q), true)));
    const t = q.trim().toLowerCase();
    return t ? uniq.filter((d) => `${d.q} ${d.a}`.toLowerCase().includes(t)) : uniq;
  }, [q]);

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h1 className="text-h1 text-text-primary">Help</h1>
        <p className="text-body text-text-secondary">Watch how something works, or search your question.</p>
      </div>

      <section aria-labelledby="show-me">
        <h2 id="show-me" className="mb-3 text-h3 text-text-primary">Show me how</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {AREAS.map(({ id, where }) => {
            const to = href(id, where);
            const g = GUIDES[id];
            return (
              <li key={id}>
                {to ? (
                  <Link href={to} className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-card p-3 hover:bg-surface">
                    <CirclePlay className="h-6 w-6 flex-shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0"><span className="block text-body font-semibold text-text-primary">{g.title}</span><span className="block truncate text-caption text-text-secondary">{g.steps.length} short step{g.steps.length === 1 ? '' : 's'}</span></span>
                  </Link>
                ) : (
                  <span className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-card p-3 text-text-secondary">
                    <CirclePlay className="h-6 w-6 flex-shrink-0" aria-hidden /><span className="text-body">{g.title}<span className="block text-caption">Needs your Practice Café. Ask your founder.</span></span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="doubts">
        <h2 id="doubts" className="mb-3 text-h3 text-text-primary">Questions</h2>
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-text-secondary" aria-hidden />
          <input aria-label="Search questions" className={cn(inputCls, 'pl-9')} placeholder="Type a word, like price, photo, WhatsApp" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {doubts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-body text-text-secondary">No answer for “{q}”. Message your founder on WhatsApp, they’ll help.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {doubts.map((d) => (
              <li key={d.q}>
                <button type="button" aria-expanded={open === d.q} onClick={() => setOpen(open === d.q ? null : d.q)} className="flex min-h-12 w-full items-center gap-2 px-4 py-3 text-left text-body font-semibold text-text-primary">
                  <span className="flex-1">{d.q}</span><ChevronDown className={cn('h-4 w-4 flex-shrink-0 text-text-secondary transition-transform', open === d.q && 'rotate-180')} aria-hidden />
                </button>
                {open === d.q && <p className="px-4 pb-4 text-body text-text-secondary">{d.a}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-body text-text-secondary">Still stuck? Message your founder on WhatsApp. Or <Link className="text-primary underline" href="/intern">go back to Today</Link>.</p>
    </div>
  );
}
