'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { getReviewQueue } from '@/lib/api/acquisition';
import { Bar, Empty, Skeleton } from '@/components/acquisition/bits';
import { ago } from '@/lib/acquisition/words';

export default function ReviewQueue() {
  const q = useQuery({ queryKey: ['acq', 'review'], queryFn: getReviewQueue });
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3"><Link href="/admin/acquisition" className="text-body text-primary underline">Acquisition</Link><h1 className="text-h1">Waiting for you</h1></div>
      {!q.data ? <Skeleton className="h-40" /> : q.data.items.length === 0 ? <Empty title="Nothing waiting" body="A café shows up here the moment its owner sends the form, or an intern sends it." /> : (
        <ul className="grid gap-3 lg:grid-cols-2">{q.data.items.map((c) => (
          <li key={c.id}><Link href={`/admin/acquisition/cafes/${c.id}`} className="block rounded-2xl border border-border bg-card p-4 hover:bg-surface">
            <div className="flex flex-wrap items-center gap-2"><p className="text-h3">{c.name}</p><span className={`rounded-full px-2.5 py-0.5 text-caption font-semibold ${c.from === 'fixed' ? 'bg-emerald-100 text-emerald-900' : 'bg-primary/10 text-primary'}`}>{c.from === 'fixed' ? 'Owner fixed it' : c.from === 'sent' ? 'Sent by the owner' : 'Checked by intern'}</span></div><p className="text-caption text-text-secondary">{[c.area, c.city].filter(Boolean).join(', ')} · {c.intern ? `intern ${c.intern}` : 'no intern'} · sent {ago(c.submittedAt)}</p>
            <div className="mt-3 grid grid-cols-2 gap-3"><div><p className="text-caption">Basic {c.basicPct}%</p><Bar pct={c.basicPct} /></div><div><p className="text-caption">Verified {c.verifiedPct}%</p><Bar pct={c.verifiedPct} /></div></div>
            <p className="mt-3 text-caption text-text-secondary">{c.changes} change{c.changes === 1 ? '' : 's'} · {c.photoCount} photos{c.pendingPhotos ? ` (${c.pendingPhotos} held back)` : ''}</p>
          </Link></li>
        ))}</ul>
      )}
    </div>
  );
}
