'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { getCafeWeeks } from '@/lib/api/adminBehaviour';
import { WeekPicker } from '@/components/admin/WeekPicker';
import { SkeletonCard, ErrorState } from '@/components/ui';

const delta = (now: number, before: number) => (now === before ? '–' : `${now > before ? '+' : ''}${now - before}`);

export default function CafeWeeksPage() {
  const [week, setWeek] = useState<string | undefined>(undefined);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['admin', 'cafe-weeks', week], queryFn: () => getCafeWeeks(week), staleTime: 60_000 });

  return (
    <div className="flex flex-col gap-5 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-h2 text-text-primary lg:text-h1">Café weeks</h1>
          <p className="max-w-[70ch] text-caption text-text-secondary">One summary per café per week: views, bookings, empty slots, what people searched nearby, who books. Open a café to read it, download it, or send it to the owner.</p>
        </div>
        {data && <WeekPicker start={data.week.start} end={data.week.end} onChange={setWeek} />}
      </div>
      {isLoading && <SkeletonCard />}
      {isError && <ErrorState title="Couldn't load the week" message="Try again in a moment." onRetry={() => refetch()} />}
      {data && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[520px] text-left text-caption">
            <thead>
              <tr className="border-b border-border text-text-secondary">
                {['Café', 'Views', 'vs last week', 'Started', 'Bookings'].map((h, i) => <th key={h} className={`px-3 py-2 font-semibold ${i > 0 ? 'text-right' : ''}`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.cafes.length === 0 && <tr><td colSpan={5} className="px-3 py-4 text-text-secondary">No live cafés.</td></tr>}
              {data.cafes.map((c) => (
                <tr key={c.cafeId} className="border-b border-border/60 last:border-0">
                  <td className="px-3 py-2"><Link href={`/admin/analytics/cafes/${c.cafeId}?week=${data.week.start}`} className="font-semibold text-text-primary underline-offset-2 hover:underline">{c.name}</Link><span className="text-text-secondary"> · {c.city}</span></td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.views}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-text-secondary">{delta(c.views, c.viewsLastWeek)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.started}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold text-text-primary">{c.bookings}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
