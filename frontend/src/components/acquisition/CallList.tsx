'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { getCafes, type Stage } from '@/lib/api/acquisition';
import { cn } from '@/lib/cn';
import { CafeListRow } from './CafeListRow';
import { Pager } from './bits';

const GROUPS: { stage: Stage; title: string; hint: string }[] = [
  { stage: 'not_contacted', title: 'Not contacted yet', hint: 'Start at number 1.' },
  { stage: 'no_answer', title: 'Didn’t pick up', hint: 'Try them again.' },
  { stage: 'info_pending', title: 'Interested, not finished', hint: 'Call again, or WhatsApp them the form.' },
  { stage: 'neutral', title: 'Neutral', hint: 'Not a yes, not a no. Call them again later.' },
];
const PAGE = 6;

function Group({ stage, title, hint, start }: { stage: Stage; title: string; hint: string; start: boolean }) {
  const [open, setOpen] = useState(start);
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['acq', 'cafes', 'today-list', stage], queryFn: () => getCafes({ stage, sort: 'priority', pageSize: 500 }), staleTime: 30_000 });
  // Never contacted first (most important on top), then the ones left alone the longest.
  const items = (q.data?.items ?? []).filter((c) => !c.isPractice).sort((a, b) => (a.lastContactedAt ?? '').localeCompare(b.lastContactedAt ?? ''));
  if (q.isError) return <p className="p-4 text-body">Couldn’t load “{title}”. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Try again</button></p>;
  if (!items.length) return null;
  // A café moves to another group once she logs a call, so the last page can disappear under her.
  const at = Math.min(page, Math.ceil(items.length / PAGE));
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface">
        <span className="min-w-0 flex-1"><span className="block text-h3 text-text-primary">{title} ({items.length})</span><span className="block text-caption text-text-secondary">{hint}</span></span>
        <ChevronDown className={cn('h-5 w-5 flex-none text-text-secondary transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <>
          <ol className="divide-y divide-border border-t border-border">{items.slice((at - 1) * PAGE, at * PAGE).map((c, i) => <CafeListRow key={c.id} c={c} n={(at - 1) * PAGE + i + 1} />)}</ol>
          <Pager page={at} size={PAGE} total={items.length} onPage={setPage} />
        </>
      )}
    </div>
  );
}

/** Every café still to be contacted, in order, on the Today page: call or WhatsApp without opening it. */
export function CallList({ has }: { has: boolean }) {
  if (!has) return null;
  return (
    <section aria-labelledby="call-list-title" data-testid="call-list" data-tour="next">
      <h2 id="call-list-title" className="mb-2 text-h2 text-text-primary">Cafés to contact</h2>
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{GROUPS.map((g, i) => <Group key={g.stage} {...g} start={i === 0} />)}</div>
    </section>
  );
}
