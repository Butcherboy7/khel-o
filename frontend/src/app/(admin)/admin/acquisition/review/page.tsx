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
      <div className="flex items-center gap-3"><Link href="/admin/acquisition" className="text-body text-primary underline">Acquisition</Link><h1 className="text-h1">Review queue</h1></div>
      {!q.data ? <Skeleton className="h-40" /> : q.data.items.length === 0 ? <Empty title="Nothing waiting" body="When an intern sends a café for review it shows up here." /> : (
        <ul className="grid gap-3 lg:grid-cols-2">{q.data.items.map((c) => (
          <li key={c.id}><Link href={`/admin/acquisition/cafes/${c.id}`} className="block rounded-2xl border border-border bg-card p-4 hover:bg-surface">
            <p className="text-h3">{c.name}</p><p className="text-caption text-text-secondary">{[c.area, c.city].filter(Boolean).join(', ')} · by {c.intern} · sent {ago(c.submittedAt)}</p>
            <div className="mt-3 grid grid-cols-2 gap-3"><div><p className="text-caption">Basic {c.basicPct}%</p><Bar pct={c.basicPct} /></div><div><p className="text-caption">Verified {c.verifiedPct}%</p><Bar pct={c.verifiedPct} /></div></div>
            <p className="mt-3 text-caption text-text-secondary">{c.changes} change{c.changes === 1 ? '' : 's'} · {c.photoCount} photos{c.pendingPhotos ? ` (${c.pendingPhotos} held back)` : ''}</p>
          </Link></li>
        ))}</ul>
      )}
    </div>
  );
}
