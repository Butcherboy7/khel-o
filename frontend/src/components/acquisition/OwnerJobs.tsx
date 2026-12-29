'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getOwnerJobs, type OwnerJob } from '@/lib/api/acquisition';
import { popupQueue, seenKey, shortLine, messageLine } from '@/lib/acquisition/ownerGaps';
import { cn } from '@/lib/cn';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Skeleton, btnSoft } from './bits';
import { OwnerActions, OwnerCafe } from './OwnerCafe';

export const useOwnerJobs = () => useQuery({ queryKey: ['acq', 'owner-jobs'], queryFn: getOwnerJobs, staleTime: 15_000, refetchInterval: 60_000 });
/** Needs her now: never asked, or asked over a day ago with no reply. */
export const needsHer = (j: OwnerJob) => j.due || !!j.priority || j.callNow;
/** These two have their own place at the top of Today, so the short list and the popup leave them out. */
export const onTop = (j: OwnerJob) => !!j.priority || j.callNow;
const where = (j: OwnerJob) => [j.area, j.city, j.ownerName && `Owner: ${j.ownerName}`].filter(Boolean).join(' · ');

function JobRow({ j, on, onOpen }: { j: OwnerJob; on?: boolean; onOpen: (id: string) => void }) {
  return (
    <li>
      <button type="button" onClick={() => onOpen(j.id)} aria-current={on || undefined} data-testid="owner-job"
        className={cn('flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface', on && 'bg-primary/10 hover:bg-primary/10')}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold text-text-primary">{j.name}</span>
          <span className="block truncate text-caption text-text-primary">{shortLine(j)}</span>
          <span className={cn('block truncate text-caption', j.due ? 'font-semibold text-error' : 'text-text-secondary')}>{j.priority ? `High priority: ${j.priority.got.length} of ${j.priority.ask.length} answers in` : j.callNow ? 'Call them and fill it on the phone' : messageLine(j)}</span>
        </span>
        <ChevronRight className="h-5 w-5 flex-none text-text-secondary" aria-hidden />
      </button>
    </li>
  );
}

/** Back and Next stay in one place, so going through owners is one repeated tap. */
function Steps({ ids, id, onGo, onEnd }: { ids: string[]; id: string; onGo: (id: string) => void; onEnd: () => void }) {
  const at = ids.indexOf(id);
  const last = at === ids.length - 1;
  return (
    <nav aria-label="Cafés" className="mt-3 flex items-center gap-2">
      <button type="button" disabled={at <= 0} onClick={() => onGo(ids[at - 1])} className={cn(btnSoft, 'flex-1 px-2')}><ChevronLeft className="h-4 w-4" aria-hidden /> Back</button>
      <span className="flex-none px-1 text-caption text-text-secondary" aria-live="polite">{at + 1} of {ids.length}</span>
      <button type="button" onClick={() => (last ? onEnd() : onGo(ids[at + 1]))} className={cn(btnSoft, 'flex-1 px-2')}>{last ? 'Done' : <>Next <ChevronRight className="h-4 w-4" aria-hidden /></>}</button>
    </nav>
  );
}

function OwnerSheet({ jobs, ids, id, onGo, onClose }: { jobs: OwnerJob[]; ids: string[]; id: string | null; onGo: (id: string) => void; onClose: () => void }) {
  const j = jobs.find((x) => x.id === id) ?? null;
  const live = ids.filter((x) => jobs.some((y) => y.id === x));
  return (
    <BottomSheet isOpen={!!j} onClose={onClose} centered title={j?.name} description={j ? where(j) || undefined : undefined}
      footer={j && <><OwnerActions key={j.id} j={j} /><Steps ids={live} id={j.id} onGo={onGo} onEnd={onClose} /></>}>
      {j && <OwnerCafe key={j.id} j={j} />}
    </BottomSheet>
  );
}

const SEEN = 'acq-owner-popup';
const today = () => new Date().toDateString();
function readSeen(): string[] {
  try { const s = JSON.parse(localStorage.getItem(SEEN) || '{}'); return s.day === today() ? s.keys ?? [] : []; } catch { return []; }
}

/** First thing on Today: the owners who need her now, one at a time. Comes back when something new is missing, or the next day. */
export function OwnerPopup() {
  const all = useOwnerJobs().data?.items;
  const items = useMemo(() => all?.filter((j) => !onTop(j)), [all]);
  const [ids, setIds] = useState<string[]>([]);
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    if (!items || id || new URLSearchParams(window.location.search).has('tour')) return;
    const queue = popupQueue(items, readSeen());
    if (!queue.length) return;
    setIds(queue.map((j) => j.id)); setId(queue[0].id);
  }, [items, id]);
  // Only closing it counts as seen: a refresh while it is open brings it back.
  const close = () => {
    try { localStorage.setItem(SEEN, JSON.stringify({ day: today(), keys: (items ?? []).map(seenKey) })); } catch { /* private mode */ }
    setId(null);
  };
  return <OwnerSheet jobs={items ?? []} ids={ids} id={id} onGo={setId} onClose={close} />;
}

function usePc() {
  const [pc, setPc] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 1024px)');
    const on = () => setPc(m.matches);
    on(); m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return pc;
}

/** Owners to ask or remind. `limit` = the short list on Today; without it, the full page (list and café side by side on a computer). */
export function OwnerJobs({ limit }: { limit?: number }) {
  const q = useOwnerJobs();
  const pc = usePc();
  const [id, setId] = useState<string | null>(null);
  const items = (q.data?.items ?? []).filter((j) => !limit || !onTop(j));
  // A link like /intern/owners#<café> opens that café.
  useEffect(() => {
    if (limit) return;
    const on = () => { const h = window.location.hash.slice(1); if (h) setId(h); };
    on(); window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [limit]);
  if (q.isError && !q.data) return <p className="rounded-2xl border border-border bg-card p-4 text-body">Couldn’t load the list. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Try again</button></p>;
  if (!q.data) return limit ? null : <Skeleton className="h-40" />;
  if (!items.length) return limit ? null : <p className="rounded-2xl border border-border bg-card p-4 text-body text-text-secondary">No owner is waiting for a message from you. When one sends a form with something missing, it shows up here.</p>;

  const now = items.filter(needsHer), later = items.filter((j) => !needsHer(j));
  if (limit) {
    if (!now.length) return null;
    return (
      <section aria-labelledby="owner-jobs-title" data-tour="owner-jobs">
        <h2 id="owner-jobs-title" className="mb-2 text-h2 text-text-primary">Message {now.length} owner{now.length === 1 ? '' : 's'}</h2>
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {now.slice(0, limit).map((j) => <JobRow key={j.id} j={j} onOpen={setId} />)}
          {items.length > limit && <li><Link href="/intern/owners" className="flex min-h-12 items-center px-4 text-body font-semibold text-primary-dark hover:bg-surface">See all {items.length} owners</Link></li>}
        </ul>
        <OwnerSheet jobs={items} ids={now.map((j) => j.id)} id={id} onGo={setId} onClose={() => setId(null)} />
      </section>
    );
  }

  const ids = [...now, ...later].map((j) => j.id);
  const shown = items.find((j) => j.id === id) ?? (pc ? items.find((j) => j.id === ids[0])! : null);
  const list = (
    <div className="space-y-4">
      {([['Do now', now], ['Waiting for the owner', later]] as const).map(([title, jobs]) => jobs.length > 0 && (
        <section key={title} aria-label={title}>
          <h2 className="mb-2 text-h3 text-text-primary">{title} ({jobs.length})</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{jobs.map((j) => <JobRow key={j.id} j={j} on={pc && shown?.id === j.id} onOpen={setId} />)}</ul>
        </section>
      ))}
    </div>
  );
  if (!pc) return <>{list}<OwnerSheet jobs={items} ids={ids} id={id} onGo={setId} onClose={() => setId(null)} /></>;
  return (
    <div className="grid grid-cols-[minmax(280px,380px)_minmax(0,1fr)] items-start gap-6">
      {list}
      {shown && (
        <section aria-label={shown.name} className="sticky top-6 rounded-2xl border border-border bg-card p-5">
          <h2 className="text-h2 text-text-primary">{shown.name}</h2>
          <p className="mb-3 text-body text-text-secondary">{where(shown)}</p>
          <div className="mb-4 max-w-md"><OwnerActions key={shown.id} j={shown} /></div>
          <OwnerCafe key={`c${shown.id}`} j={shown} />
        </section>
      )}
    </div>
  );
}
