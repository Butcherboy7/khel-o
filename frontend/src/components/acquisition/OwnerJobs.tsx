'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, MessageCircle, Phone } from 'lucide-react';
import { getOwnerJobs, internNudgesOwner, messageOwner, type OwnerJob } from '@/lib/api/acquisition';
import type { ApiError } from '@/lib/api/errors';
import { ago } from '@/lib/acquisition/words';
import { cn } from '@/lib/cn';
import { waNumber } from './CallPanel';
import { btnPrimary, btnSoft } from './bits';

const DAY = 86_400_000;
export const useOwnerJobs = () => useQuery({ queryKey: ['acq', 'owner-jobs'], queryFn: getOwnerJobs, staleTime: 15_000, refetchInterval: 60_000 });
const quiet = (j: OwnerJob) => !!j.messagedAt && Date.now() - Date.parse(j.messagedAt) > DAY;
/** Needs her now: never messaged, or messaged over a day ago with no reply. */
export const needsHer = (j: OwnerJob) => !j.messagedAt || quiet(j);

function Job({ j }: { j: OwnerJob }) {
  const qc = useQueryClient();
  const wa = useMutation({
    mutationFn: async () => {
      const w = window.open('', '_blank');        // open on the tap itself, or the phone blocks it
      try {
        const r = await messageOwner(j.cafeId);
        const to = r.phone ?? j.phone;
        const url = `https://wa.me/${to ? waNumber(to) : ''}?text=${encodeURIComponent(r.message)}`;
        if (w) w.location.href = url; else window.location.href = url;
      } catch (e) { w?.close(); throw e; }
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['acq'] }); },
  });
  const nudge = useMutation({ mutationFn: () => internNudgesOwner(j.cafeId) });
  const err = (wa.error ?? nudge.error) as unknown as ApiError | null;
  const callFirst = quiet(j);
  const status = !j.messagedAt ? 'Not messaged yet. Do it now.' : callFirst ? `Messaged ${ago(j.messagedAt)}, no reply. Call them now.` : `Messaged ${ago(j.messagedAt)}. Waiting for the owner.`;
  const call = j.phone && <a href={`tel:+${waNumber(j.phone)}`} className={cn(callFirst ? btnPrimary : btnSoft, 'min-h-12 flex-1 whitespace-nowrap')}><Phone className="h-4 w-4" aria-hidden /> Call</a>;
  return (
    <li id={j.id} className="scroll-mt-20 rounded-2xl border border-border bg-card p-4 target:border-primary" data-testid="owner-job">
      <h3 className="text-h3 text-text-primary">{j.name}</h3>
      <p className="text-caption text-text-secondary">{[j.area, j.ownerName && `Owner: ${j.ownerName}`].filter(Boolean).join(' · ')}</p>
      {j.must.length > 0
        ? <div className="mt-2 rounded-xl bg-amber-50 px-3 py-2"><p className="text-caption font-semibold text-amber-900">Ask the owner for</p><ol className="list-decimal pl-5 text-body text-text-primary">{j.must.map((m) => <li key={m}>{m}</li>)}</ol></div>
        : <p className="mt-2 text-body text-text-primary">{j.group === 'send_form' ? 'They said yes. Send them the form.' : 'They haven’t finished the form. Remind them.'}</p>}
      <p className={cn('mt-2 text-caption font-semibold', needsHer(j) ? 'text-error' : 'text-success')} role="status">{status}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {callFirst && call}
        <button type="button" disabled={wa.isPending} onClick={() => wa.mutate()} className={cn(callFirst ? btnSoft : btnPrimary, 'min-h-12 flex-[2] whitespace-nowrap', !callFirst && 'border-transparent bg-[#1f7d47] [--edge:#14522f] hover:bg-[#1a6b3c]')}><MessageCircle className="h-4 w-4" aria-hidden /> {j.messagedAt ? 'WhatsApp again' : 'WhatsApp the owner'}</button>
        {!callFirst && call}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-5">
        {j.alertsOn && <button type="button" disabled={nudge.isPending || !!nudge.data} onClick={() => nudge.mutate()} className="inline-flex min-h-10 items-center gap-1.5 text-caption font-semibold text-primary-dark underline"><BellRing className="h-3.5 w-3.5" aria-hidden /> {nudge.data ? (nudge.data.sent ? 'Notification sent' : 'Already notified today') : 'Also send a notification'}</button>}
        <Link href={`/intern/cafes/${j.cafeId}`} className="inline-flex min-h-10 items-center text-caption font-semibold text-primary-dark underline">They told me already, I’ll fill it in</Link>
      </div>
      {err && <p className="text-caption text-error" role="alert">{err.message || 'That didn’t work. Try again.'}</p>}
    </li>
  );
}

/** Owners to message: one card per café, the exact list, one green button. `limit` for the Today page. */
export function OwnerJobs({ limit }: { limit?: number }) {
  const q = useOwnerJobs();
  const items = q.data?.items ?? [];
  // A link like /intern/owners#<café> jumps to that card once the list has loaded.
  useEffect(() => { if (items.length && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'center' }); }, [items.length]);
  if (q.isError) return <p className="rounded-2xl border border-border bg-card p-4 text-body">Couldn’t load the list. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Try again</button></p>;
  if (!q.data) return limit ? null : <div className="h-40 animate-pulse rounded-2xl bg-border/50" />;
  if (!items.length) return limit ? null : <p className="rounded-2xl border border-border bg-card p-4 text-body text-text-secondary">No owner is waiting for a message from you.</p>;
  const shown = limit ? items.filter(needsHer).slice(0, limit) : items;
  if (!shown.length) return null;
  const now = items.filter(needsHer).length;
  return (
    <section aria-labelledby="owner-jobs-title" data-tour="owner-jobs">
      {limit && <h2 id="owner-jobs-title" className="mb-2 text-h2 text-text-primary">Do this first: message {now} owner{now === 1 ? '' : 's'}</h2>}
      <ul className="grid gap-3 lg:grid-cols-2">{shown.map((j) => <Job key={j.id} j={j} />)}</ul>
      {limit && items.length > shown.length && <Link href="/intern/owners" className="mt-2 inline-flex min-h-11 items-center text-body font-semibold text-primary-dark underline">See all {items.length} owners</Link>}
    </section>
  );
}
