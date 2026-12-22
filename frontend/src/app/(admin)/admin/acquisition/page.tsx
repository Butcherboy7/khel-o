'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { getNewAreas, getOverview, resolveArea, STAGES, type Overview, type Range } from '@/lib/api/acquisition';
import { makeOwnerFormLink } from '@/lib/api/ownerForm';
import { waNumber } from '@/components/acquisition/CallPanel';
import { Bar, Skeleton, StageBadge, btnSoft } from '@/components/acquisition/bits';
import { cn } from '@/lib/cn';

const RANGES: [Range, string][] = [['today', 'Today'], ['week', '7 days'], ['month', '30 days'], ['all', 'All time']];
const FUNNEL: [keyof import('@/lib/api/acquisition').Funnel, string][] = [['total', 'Cafés in the programme'], ['researched', 'Researched'], ['attempted', 'Contact attempted'], ['reached', 'Reached a person'], ['interested', 'Interested'], ['infoCollected', 'Info collected'], ['submitted', 'Sent for review'], ['published', 'Published'], ['onboarded', 'Onboarded']];

export default function AcquisitionOverview() {
  const [range, setRange] = useState<Range>('week');
  const q = useQuery({ queryKey: ['acq', 'overview', range], queryFn: () => getOverview(range), placeholderData: (p) => p });
  const o = q.data;
  if (!o) return <div className="space-y-4 p-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /></div>;
  const max = Math.max(1, o.funnel.total);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-h1 text-text-primary">Café acquisition</h1>
        <div className="flex gap-1 rounded-xl bg-surface p-1" role="tablist" aria-label="Time range">
          {RANGES.map(([k, l]) => <button key={k} role="tab" aria-selected={range === k} onClick={() => setRange(k)} className={cn('h-9 rounded-lg px-3 text-caption font-semibold', range === k ? 'bg-card shadow-sm' : 'text-text-secondary')}>{l}</button>)}
        </div>
        <Link href="/admin/acquisition/review" className={btnSoft}>Waiting for you {o.waitingCount > 0 && <span className="rounded-full bg-error px-2 text-caption font-bold text-white">{o.waitingCount}</span>}</Link>
        <Link href="/admin/acquisition/activity" className={btnSoft}>Intern notes</Link>
        <Link href="/admin/acquisition/interns" className={btnSoft}>Interns and cafés</Link>
        <Link href="/admin/acquisition/indexing" className={btnSoft}>Google indexing</Link>
      </div>

      <NewAreas />

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Activity">
        {[['Calls', o.activity.callsAttempted], ['Reached someone', o.activity.connected], ['Interested', o.activity.interested], ['Info collected', o.activity.infoCollected]].map(([l, n]) => (
          <div key={l as string} className="rounded-2xl border border-border bg-card p-4"><p className="font-heading text-price-lg">{n}</p><p className="text-caption text-text-secondary">{l}</p></div>
        ))}
      </section>

      {(o.attention.interested?.length ?? 0) > 0 && <InterestedList rows={o.attention.interested!} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-4" aria-label="Funnel">
          <h2 className="mb-3 text-h3">Where cafés are in the journey</h2>
          <ul className="space-y-3">{FUNNEL.map(([k, l]) => (
            <li key={k}><div className="mb-1 flex justify-between text-body"><span>{l}</span><b>{o.funnel[k]}</b></div><Bar pct={(o.funnel[k] / max) * 100} label={l} /></li>
          ))}</ul>
        </section>

        <section className="space-y-4" aria-label="Needs you">
          <div className="rounded-2xl border border-border bg-card p-4">
            <h2 className="mb-2 text-h3">Needs your attention</h2>
            {o.attention.waiting.length === 0 && o.attention.escalated.length === 0 && o.attention.overdueByIntern.length === 0 && <p className="text-body text-text-secondary">Nothing is waiting on you.</p>}
            {o.attention.waiting.length > 0 && <div className="mb-3"><p className="text-caption font-semibold text-text-secondary">WAITING FOR REVIEW</p>{o.attention.waiting.map((c) => <Link key={c.id} href={`/admin/acquisition/cafes/${c.id}`} className="flex items-center justify-between border-b border-border py-2 last:border-0 hover:bg-surface"><span className="text-body font-semibold">{c.name}</span><span className="text-caption text-text-secondary">{c.assignedToName}</span></Link>)}</div>}
            {o.attention.escalated.length > 0 && <div className="mb-3"><p className="text-caption font-semibold text-text-secondary">ESCALATED TO YOU</p>{o.attention.escalated.map((t) => <Link key={t.id} href={`/admin/acquisition/cafes/${t.cafeId}`} className="block border-b border-border py-2 text-body last:border-0 hover:bg-surface"><b>{t.cafeName}</b> {t.note && <span className="text-text-secondary">· {t.note}</span>}</Link>)}</div>}
            {o.attention.overdueByIntern.length > 0 && <div><p className="text-caption font-semibold text-text-secondary">OVERDUE FOLLOW-UPS</p>{o.attention.overdueByIntern.map((i) => <p key={i.internId} className="py-1 text-body"><b>{i.name}</b>: {i.overdue} overdue</p>)}</div>}
          </div>
          {o.attention.hot.length > 0 && <div className="rounded-2xl border border-border bg-card p-4"><h2 className="mb-2 text-h3">Hot: gamers are asking, owner is interested</h2>{o.attention.hot.map((c) => <Link key={c.id} href={`/admin/acquisition/cafes/${c.id}`} className="flex justify-between border-b border-border py-2 last:border-0 hover:bg-surface"><span className="text-body font-semibold">{c.name}</span><StageBadge stage={c.stage} label={c.stageLabel} /></Link>)}</div>}
          <div className="grid grid-cols-2 gap-3 text-body">
            <div className="rounded-2xl border border-border bg-card p-4"><b>{o.attention.unassigned}</b><p className="text-caption text-text-secondary">Not assigned to anyone</p></div>
            <div className="rounded-2xl border border-border bg-card p-4"><b>{o.attention.wrongPhone}</b><p className="text-caption text-text-secondary">Wrong phone numbers</p></div>
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-border bg-card p-4" aria-label="By stage">
        <h2 className="mb-3 text-h3">By stage</h2>
        <div className="flex flex-wrap gap-2">{STAGES.map((s) => <StageBadge key={s.value} stage={s.value} label={`${s.label}: ${o.stageCounts[s.value] ?? 0}`} />)}</div>
      </section>
    </div>
  );
}


/** Areas an intern typed that we have not seen before. Approve it, or say it is the same as an area we have. */
function NewAreas() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['acq', 'new-areas'], queryFn: getNewAreas });
  const m = useMutation({ mutationFn: resolveArea, onSuccess: () => { qc.invalidateQueries({ queryKey: ['acq'] }); } });
  const items = q.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="rounded-2xl border border-warning/50 bg-warning/10 p-4" aria-label="New areas">
      <h2 className="text-h3">New areas to check ({items.length})</h2>
      <p className="mb-3 text-caption text-text-secondary">An intern typed these. Approve a real new area, or merge a typo into the area it should be.</p>
      <ul className="space-y-2">
        {items.map((a) => (
          <li key={a.city + a.name} className="flex flex-wrap items-center gap-2 rounded-xl bg-card p-3">
            <div className="min-w-0 flex-1"><p className="text-body font-semibold">{a.name} <span className="font-normal text-text-secondary">· {a.city}</span></p><p className="truncate text-caption text-text-secondary">{a.cafes.join(', ')}</p></div>
            {a.suggestion && <button className={btnSoft} disabled={m.isPending} onClick={() => m.mutate({ city: a.city, name: a.name, mergeInto: a.suggestion! })}>Same as {a.suggestion}</button>}
            <button className={cn(btnSoft, 'font-semibold')} disabled={m.isPending} onClick={() => m.mutate({ city: a.city, name: a.name })}>Approve</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const FORM: Record<string, [string, string]> = {
  filled: ['Owner filled the form', 'bg-emerald-50 text-emerald-900'], opened: ['Opened, not sent yet', 'bg-amber-50 text-amber-900'],
  sent: ['Form sent, not opened', 'bg-surface text-text-secondary'], not_sent: ['Form not sent', 'bg-red-50 text-red-800'],
};

/** Every café whose owner said yes, so nothing interested is lost: open it, or send the owner the details form in one tap. */
function InterestedList({ rows }: { rows: NonNullable<Overview['attention']['interested']> }) {
  const [busy, setBusy] = useState('');
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const notSent = rows.filter((r) => r.form === 'not_sent' && !sent[r.id]).length;
  const send = async (r: (typeof rows)[number]) => {
    const w = r.phone ? window.open('', '_blank') : null;      // open first so the browser doesn't block it
    setBusy(r.id);
    try {
      const l = await makeOwnerFormLink(r.id);
      const url = `https://wa.me/${r.phone ? waNumber(r.phone) : ''}?text=${encodeURIComponent(l.message)}`;
      if (w) w.location.href = url; else window.open(url, '_blank');
      setSent((x) => ({ ...x, [r.id]: true }));
    } catch { w?.close(); } finally { setBusy(''); }
  };
  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-label="Interested cafés">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-h3">Interested cafés ({rows.length})</h2>
        {notSent > 0 && <p className="text-caption font-semibold text-red-800">{notSent} still need the details form</p>}
      </div>
      <p className="mb-3 text-caption text-text-secondary">Owners who said yes on a call. The details form lets them fill prices, photos and timings themselves in about 3 minutes.</p>
      <ul className="divide-y divide-border">
        {rows.map((r) => {
          const f = sent[r.id] && r.form === 'not_sent' ? 'sent' : r.form;
          return (
            <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3">
              <Link href={`/admin/acquisition/cafes/${r.id}`} className="min-w-0 sm:flex-1">
                <span className="block text-body font-semibold text-text-primary hover:underline">{r.name}</span>
                <span className="block text-caption text-text-secondary">{[r.area, r.assignedToName && `by ${r.assignedToName}`].filter(Boolean).join(' · ')}</span>
                <span className="mt-1 flex flex-wrap gap-1">
                  {r.source === 'self' && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Applied themselves</span>}
                  {r.unassigned && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">No intern</span>}
                  {r.claimed && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">Signed in</span>}
                  {r.alertsOn ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">Alerts on</span> : r.installed ? <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-text-secondary">Installed</span> : null}
                </span>
              </Link>
              <div className="flex items-center justify-between gap-2 sm:justify-end">
              <span className={`rounded-full px-2.5 py-1 text-caption font-semibold ${FORM[f][1]}`}>{FORM[f][0]}</span>
              {f === 'filled'
                ? <Link href={`/admin/acquisition/cafes/${r.id}`} className="inline-flex h-10 items-center rounded-full border border-border px-4 text-caption font-bold text-text-primary">Check answers</Link>
                : <button type="button" disabled={busy === r.id} onClick={() => void send(r)} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#1f9d55] px-4 text-caption font-bold text-white disabled:opacity-50">
                    <MessageCircle className="h-4 w-4" /> {f === 'not_sent' ? 'Send form' : 'Remind'}
                  </button>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
