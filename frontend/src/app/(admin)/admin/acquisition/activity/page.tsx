'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getActivity, type ActivityItem } from '@/lib/api/acquisition';
import { Skeleton, btnSoft, inputCls } from '@/components/acquisition/bits';
import { cn } from '@/lib/cn';

const KIND: Record<string, string> = {
  no_answer: 'No answer', busy: 'Line busy', call_back: 'Call back later', wrong_number: 'Wrong number', spoke_staff: 'Spoke to staff', spoke_owner: 'Spoke to owner',
  interested: 'Interested', not_interested: 'Not interested', info_collected: 'Info collected', call_connected: 'Call connected', whatsapp_sent: 'WhatsApp sent',
  ig_dm_sent: 'Instagram message', wa_requested: 'Wants WhatsApp details', note: 'Note', submitted: 'Sent for approval', review: 'Review', stage_change: 'Stage changed', photos: 'Photos',
};
const FILTERS: [string, string, (i: ActivityItem) => boolean][] = [
  ['all', 'Everything', () => true],
  ['talks', 'Notes and talks', (i) => !!i.note || !!i.reason],
  ['interested', 'Interested', (i) => i.kind === 'interested' || i.interest === 'interested'],
  ['photos', 'Photos', (i) => i.kind === 'photos'],
  ['submitted', 'Sent for approval', (i) => i.kind === 'submitted'],
];
const DAYS: [number, string][] = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [0, 'All']];
const STATE: Record<string, string> = { submitted: 'Waiting for you', changes_requested: 'Changes asked', approved: 'Approved', published: 'Live', rejected: 'Rejected', none: '' };
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Founder's page: every note, call, photo upload and submission the interns made. */
export default function InternActivity() {
  const [intern, setIntern] = useState('');
  const [days, setDays] = useState(7);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const act = useQuery({ queryKey: ['acq', 'activity', intern, days], queryFn: () => getActivity(intern, days) });
  const f = FILTERS.find((x) => x[0] === filter)![2];
  const items = (act.data?.items ?? []).filter(f).filter((i) => !q.trim() || `${i.cafeName} ${i.note ?? ''} ${i.reason ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const subs = act.data?.submissions ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/acquisition" className="text-body text-primary underline">Acquisition</Link>
        <h1 className="flex-1 text-h1">Interns</h1>
        <Link href="/admin/acquisition/interns" className={btnSoft}>Add or manage interns</Link>
        <Link href="/admin/acquisition/review" className={btnSoft}>Cafés to check</Link>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Intern" className={cn(inputCls, 'w-48')} value={intern} onChange={(e) => setIntern(e.target.value)}>
          <option value="">All interns</option>{(act.data?.interns ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
        <div className="flex gap-1 rounded-xl bg-surface p-1" role="tablist" aria-label="Time range">
          {DAYS.map(([d, l]) => <button key={d} role="tab" aria-selected={days === d} onClick={() => setDays(d)} className={cn('h-9 rounded-lg px-3 text-caption font-semibold', days === d ? 'bg-card shadow-sm' : 'text-text-secondary')}>{l}</button>)}
        </div>
        <input aria-label="Search" className={cn(inputCls, 'w-56')} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search café or note" />
      </div>

      {!act.data ? <Skeleton className="h-64" /> : (
        <>
          <section className="rounded-2xl border border-border bg-card p-4" aria-label="Submissions">
            <h2 className="mb-2 text-h3">Sent for approval ({subs.length})</h2>
            {subs.length === 0 ? <p className="text-body text-text-secondary">Nothing submitted yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-body">
                  <thead className="text-caption text-text-secondary"><tr>{['Café', 'Intern', 'Sent', 'Photos', 'Status', ''].map((h) => <th key={h} className="px-2 py-1 font-semibold">{h}</th>)}</tr></thead>
                  <tbody>{subs.map((s) => (
                    <tr key={s.cafeId} className="border-t border-border">
                      <td className="px-2 py-2"><b>{s.cafeName}</b><br /><span className="text-caption text-text-secondary">{[s.area, s.city].filter(Boolean).join(', ')}</span></td>
                      <td className="px-2 py-2">{s.internName}</td><td className="px-2 py-2">{when(s.submittedAt)}</td><td className="px-2 py-2">{s.photoCount}</td>
                      <td className="px-2 py-2"><span className={cn('rounded-full px-2 py-0.5 text-caption font-semibold', s.reviewState === 'submitted' ? 'bg-warning/15 text-warning' : 'bg-surface text-text-secondary')}>{STATE[s.reviewState] ?? s.reviewState}</span></td>
                      <td className="px-2 py-2"><Link href={`/admin/acquisition/cafes/${s.cafeId}`} className="text-primary underline">Open</Link></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-label="Notes and activity" className="space-y-3">
            <div className="flex flex-wrap items-center gap-1">
              <h2 className="mr-2 text-h3">What they did and said</h2>
              {FILTERS.map(([k, l]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)} className={cn('h-9 rounded-full px-3 text-caption font-semibold', filter === k ? 'bg-primary text-white' : 'bg-surface text-text-secondary')}>{l}</button>)}
            </div>
            {items.length === 0 ? <p className="rounded-2xl border border-border bg-card p-4 text-body text-text-secondary">Nothing here for this filter yet.</p> : (
              <ul className="space-y-2">{items.map((i) => (
                <li key={i.id} className="rounded-2xl border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-text-secondary">
                    <b className="text-text-primary">{i.internName}</b><span>·</span><span>{when(i.at)}</span>
                    <span className={cn('rounded-full px-2 py-0.5 font-semibold', i.kind === 'interested' ? 'bg-success/15 text-success' : i.kind === 'not_interested' ? 'bg-error/10 text-error' : 'bg-surface text-text-primary')}>{KIND[i.kind] ?? i.kind}</span>
                    {i.interest === 'maybe' && <span className="rounded-full bg-warning/15 px-2 py-0.5 font-semibold text-warning">Maybe later</span>}
                  </div>
                  <p className="mt-1 text-body"><Link href={`/admin/acquisition/cafes/${i.cafeId}`} className="font-semibold text-primary underline">{i.cafeName}</Link> <span className="text-caption text-text-secondary">{[i.area, i.city].filter(Boolean).join(', ')}</span></p>
                  {i.founderCall && <p className="mt-1 inline-block rounded-full bg-error px-2 py-0.5 text-caption font-bold text-white">Founder should call</p>}
                  {(i.setups || i.gta6 || i.photosBy) && <p className="mt-1 text-body">{[i.setups, i.gta6 && `GTA 6: ${i.gta6 === 'unsure' ? 'not sure' : i.gta6}`, i.photosBy && `Photos: ${i.photosBy}`].filter(Boolean).join(' · ')}</p>}
                  {i.reason && <p className="mt-1 text-body"><span className="text-text-secondary">Reason:</span> {i.reason}{i.competitor ? ` (${i.competitor})` : ''}</p>}
                  {i.calledAt && <p className="mt-1 text-caption text-text-secondary">Call was at {when(i.calledAt)}</p>}
                  {i.note && <p className="mt-1 whitespace-pre-wrap text-body">{i.note}</p>}
                  {i.callbackAt && <p className="mt-1 text-caption text-text-secondary">Call back: {when(i.callbackAt)}</p>}
                  {i.photos.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{i.photos.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="Uploaded by the intern" loading="lazy" className="h-16 w-24 rounded-lg object-cover" /></a>)}</div>}
                </li>
              ))}</ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
