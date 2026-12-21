'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { getDropouts, getWarm, type PersonRow } from '@/lib/api/adminBehaviour';
import { ContactReveal } from '@/components/admin/ContactReveal';
import { Button, SkeletonCard, ErrorState } from '@/components/ui';
import { cn } from '@/lib/cn';

type Tab = 'dropouts' | 'warm';

const when = (iso: string | null | undefined) => {
  if (!iso) return '–';
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
};
const ago = (iso: string | null | undefined) => {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m ago`;
  if (mins < 60 * 36) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
};

function Row({ p, allowed }: { p: PersonRow; allowed: boolean }) {
  return (
    <li className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={`/admin/analytics/people/${p.userId}`} className="font-heading text-body font-bold text-text-primary underline-offset-2 hover:underline">
          {p.name}{p.city ? <span className="font-normal text-text-secondary"> · {p.city}</span> : null}
        </Link>
        <span className="flex flex-wrap items-center gap-2">
          {p.chaseNow && <span className="rounded-full bg-error/10 px-2 py-0.5 text-caption font-bold text-error">Chase now · idle {p.idleDays}d</span>}
          <span className="text-caption text-text-secondary">Last activity {ago(p.lastActivityAt ?? p.signedUpAt)} · {when(p.lastActivityAt ?? p.signedUpAt)}</span>
        </span>
      </div>
      <p className="text-caption text-text-primary">{p.reason}</p>
      <p className="text-caption text-text-secondary">Last step: {p.lastStep ?? '–'}</p>
      <p className="text-caption"><ContactReveal userId={p.userId} phone={p.phone} email={p.email} allowed={allowed} /></p>
    </li>
  );
}

export default function PeoplePage() {
  const [tab, setTab] = useState<Tab>('dropouts');
  const [chaseOnly, setChaseOnly] = useState(false);
  const [order, setOrder] = useState<'recent' | 'idle'>('recent');
  const drop = useQuery({ queryKey: ['admin', 'people', 'dropouts'], queryFn: () => getDropouts(30), enabled: tab === 'dropouts', staleTime: 60_000 });
  const warm = useQuery({ queryKey: ['admin', 'people', 'warm', order, chaseOnly], queryFn: () => getWarm(order, chaseOnly), enabled: tab === 'warm', staleTime: 60_000 });
  const q = tab === 'dropouts' ? drop : warm;
  const data = q.data;

  return (
    <div className="flex flex-col gap-5 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-h2 text-text-primary lg:text-h1">People</h1>
          <p className="max-w-[70ch] text-caption text-text-secondary">Who to talk to. Open a name for their whole timeline and to log what they told you. Phone and email stay hidden unless you are a named admin; every reveal is logged.</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => q.refetch()} aria-label="Refresh" disabled={q.isFetching}>
          <RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border border-border bg-surface p-1" role="tablist">
          {([['dropouts', 'Dropouts'], ['warm', 'Warm users']] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={cn('min-h-[36px] rounded-lg px-3 text-caption font-semibold', tab === k ? 'bg-card text-text-primary shadow-sm' : 'text-text-secondary')}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'warm' && (
          <>
            <button type="button" aria-pressed={chaseOnly} onClick={() => setChaseOnly((v) => !v)}
              className={cn('min-h-[36px] rounded-xl border px-3 text-caption font-semibold', chaseOnly ? 'border-error bg-error/10 text-error' : 'border-border text-text-secondary')}>
              Chase now only
            </button>
            <button type="button" onClick={() => setOrder((o) => (o === 'recent' ? 'idle' : 'recent'))} className="min-h-[36px] rounded-xl border border-border px-3 text-caption font-semibold text-text-secondary">
              {order === 'recent' ? 'Most recent first' : 'Longest idle first'}
            </button>
          </>
        )}
        {data && <span className="text-caption text-text-secondary">{data.total} {data.total === 1 ? 'person' : 'people'}</span>}
      </div>

      {tab === 'dropouts' && <p className="text-caption text-text-secondary">Started a booking and never paid, or signed up and never searched (the second only counts people who joined after the activity notice went in).</p>}
      {tab === 'warm' && <p className="text-caption text-text-secondary">Paid at least one booking. “Chase now” = nothing from them for {warm.data?.chaseAfterDays ?? 14}+ days.</p>}

      {q.isLoading && <SkeletonCard />}
      {q.isError && <ErrorState title="Couldn't load the list" message="Try again in a moment." onRetry={() => q.refetch()} />}
      {data?.note && <p className="rounded-xl border border-border bg-surface p-3 text-caption text-text-secondary">{data.note}</p>}
      {data && data.rows.length === 0 && !data.note && <p className="text-body text-text-secondary">Nobody here right now.</p>}
      {data && <ul className="flex flex-col gap-2">{data.rows.map((p) => <Row key={`${p.kind}-${p.userId}`} p={p} allowed={data.canSeeContact} />)}</ul>}
    </div>
  );
}
