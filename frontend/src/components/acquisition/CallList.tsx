'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Phone, Send } from 'lucide-react';
import { getCafes, messageOwner, type CafeRow, type Stage } from '@/lib/api/acquisition';
import type { ApiError } from '@/lib/api/errors';
import { ago } from '@/lib/acquisition/words';
import { cn } from '@/lib/cn';
import { waNumber } from './CallPanel';
import { btnPrimary, btnSoft } from './bits';

const GROUPS: { stage: Stage; title: string; hint: string }[] = [
  { stage: 'not_contacted', title: 'Not contacted yet', hint: 'Start at number 1.' },
  { stage: 'no_answer', title: 'Didn’t pick up', hint: 'Try them again.' },
  { stage: 'info_pending', title: 'Spoke, not finished', hint: 'Call again, or send the form.' },
];
const FIRST = 8;
/** WhatsApp only works on mobiles; many cafés list a landline. */
const isMobile = (p: string) => /^[6-9]\d{9}$/.test(p.replace(/\D/g, '').slice(-10));

function Row({ c, n }: { c: CafeRow; n: number }) {
  const qc = useQueryClient();
  const router = useRouter();
  const number = c.whatsapp || c.phone;
  const send = useMutation({
    mutationFn: async () => {
      const w = window.open('', '_blank');        // open on the tap itself, or the phone blocks it
      try {
        const r = await messageOwner(c.id);
        const to = r.phone ?? number;
        const url = `https://wa.me/${to ? waNumber(to) : ''}?text=${encodeURIComponent(r.message)}`;
        if (w) w.location.href = url; else window.location.href = url;
      } catch (e) { w?.close(); throw e; }
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['acq'] }); },
  });
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" data-testid="call-row">
      <Link href={`/intern/cafes/${c.id}`} className="flex min-w-0 flex-1 basis-52 items-start gap-3">
        <span className="w-6 flex-none text-right text-body font-semibold text-text-secondary">{n}</span>
        <span className="min-w-0">
          <span className="block truncate text-body font-semibold text-text-primary">{c.name}</span>
          <span className="block truncate text-caption text-text-secondary">{[c.area, c.city].filter(Boolean).join(', ')}{c.lastContactedAt ? ` · last contact ${ago(c.lastContactedAt)}` : ''}</span>
        </span>
      </Link>
      <div className="flex w-full gap-2 pl-9 sm:w-auto sm:pl-0">
        {c.phone
          ? <a href={`tel:${c.phone}`} onClick={() => router.push(`/intern/cafes/${c.id}`)} aria-label={`Call ${c.name}`} className={cn(btnPrimary, 'min-h-11 flex-1 whitespace-nowrap sm:flex-none')}><Phone className="h-4 w-4" aria-hidden /> Call</a>
          : <Link href={`/intern/cafes/${c.id}#sec-call`} className={cn(btnSoft, 'min-h-11 flex-1 whitespace-nowrap sm:flex-none')}>Add number</Link>}
        {number && isMobile(number) && <button type="button" disabled={send.isPending} onClick={() => send.mutate()} aria-label={`Send ${c.name} the form on WhatsApp`} className={cn(btnSoft, 'min-h-11 flex-1 whitespace-nowrap sm:flex-none')}><Send className="h-4 w-4" aria-hidden /> Send form</button>}
      </div>
      {send.error && <p className="w-full text-caption text-error" role="alert">{(send.error as unknown as ApiError).message || 'That didn’t work. Try again.'}</p>}
    </li>
  );
}

function Group({ stage, title, hint, start }: { stage: Stage; title: string; hint: string; start: boolean }) {
  const [open, setOpen] = useState(start);
  const [all, setAll] = useState(false);
  const q = useQuery({ queryKey: ['acq', 'cafes', 'today-list', stage], queryFn: () => getCafes({ stage, sort: 'priority', pageSize: 200 }), staleTime: 30_000 });
  // Never contacted first (most important on top), then the ones left alone the longest.
  const items = (q.data?.items ?? []).filter((c) => !c.isPractice).sort((a, b) => (a.lastContactedAt ?? '').localeCompare(b.lastContactedAt ?? ''));
  if (q.isError) return <p className="p-4 text-body">Couldn’t load “{title}”. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Try again</button></p>;
  if (!items.length) return null;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface">
        <span className="min-w-0 flex-1"><span className="block text-h3 text-text-primary">{title} ({items.length})</span><span className="block text-caption text-text-secondary">{hint}</span></span>
        <ChevronDown className={cn('h-5 w-5 flex-none text-text-secondary transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <>
          <ol className="divide-y divide-border border-t border-border">{(all ? items : items.slice(0, FIRST)).map((c, i) => <Row key={c.id} c={c} n={i + 1} />)}</ol>
          {!all && items.length > FIRST && <button type="button" onClick={() => setAll(true)} className="min-h-12 w-full border-t border-border px-4 text-body font-semibold text-primary-dark hover:bg-surface">Show all {items.length}</button>}
        </>
      )}
    </div>
  );
}

/** Every café still to be contacted, in order, on the Today page: call or send the form without opening it. */
export function CallList({ has }: { has: boolean }) {
  if (!has) return null;
  return (
    <section aria-labelledby="call-list-title" data-testid="call-list">
      <h2 id="call-list-title" className="mb-2 text-h2 text-text-primary">Cafés to contact</h2>
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{GROUPS.map((g, i) => <Group key={g.stage} {...g} start={i === 0} />)}</div>
    </section>
  );
}
