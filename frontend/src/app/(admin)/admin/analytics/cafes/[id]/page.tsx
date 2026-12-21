'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Download } from 'lucide-react';
import { downloadCafeWeeklyCsv, getCafeWeekly, type CountRow } from '@/lib/api/adminBehaviour';
import { WeekPicker } from '@/components/admin/WeekPicker';
import { Button, SkeletonCard, ErrorState } from '@/components/ui';

const hour = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-caption text-text-secondary">{label}</p>
      <p className="font-heading text-h2 tabular-nums text-text-primary">{value}</p>
      {sub && <p className="text-caption text-text-secondary">{sub}</p>}
    </div>
  );
}
function List({ title, rows, empty }: { title: string; rows: CountRow[]; empty: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <h3 className="mb-1.5 text-caption font-bold text-text-primary">{title}</h3>
      {rows.length === 0 ? <p className="text-caption text-text-secondary">{empty}</p> : (
        <ul className="flex flex-col gap-1">{rows.map((r) => <li key={r.label} className="flex justify-between gap-3 text-caption"><span className="text-text-primary">{r.label}</span><span className="tabular-nums text-text-secondary">{r.count}</span></li>)}</ul>
      )}
    </div>
  );
}

export default function CafeWeekPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const sp = useSearchParams();
  const week = sp.get('week') ?? undefined;
  const [busy, setBusy] = useState(false);
  const { data: r, isLoading, isError, refetch } = useQuery({ queryKey: ['admin', 'cafe-week', id, week], queryFn: () => getCafeWeekly(id, week), staleTime: 60_000 });
  const go = (monday: string) => router.replace(`/admin/analytics/cafes/${id}?week=${monday}`);

  return (
    <div className="flex flex-col gap-5 pb-12">
      <Link href="/admin/analytics/cafes" className="inline-flex items-center gap-1 text-caption font-semibold text-text-secondary hover:text-text-primary"><ArrowLeft className="h-4 w-4" /> Café weeks</Link>
      {isLoading && <SkeletonCard />}
      {isError && <ErrorState title="Couldn't load this café's week" message="It may have been removed." onRetry={() => refetch()} />}
      {r && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="font-heading text-h2 text-text-primary lg:text-h1">{r.cafe.name}</h1>
              <p className="text-caption text-text-secondary">{r.cafe.city} · weekly summary</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <WeekPicker start={r.week.start} end={r.week.end} onChange={go} />
              <Button size="sm" variant="ghost" disabled={busy} onClick={async () => { setBusy(true); try { await downloadCafeWeeklyCsv(id, r.week.start); } finally { setBusy(false); } }}>
                <Download className="mr-1 h-4 w-4" /> CSV
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="People who opened it" value={r.views} sub={`last week ${r.viewsLastWeek}`} />
            <Stat label="Started a booking" value={r.startedBooking} />
            <Stat label="Bookings made" value={r.bookingsMade} sub={`last week ${r.bookingsLastWeek}${r.viewToBookPct != null ? ` · ${r.viewToBookPct}% of views` : ''}`} />
            <Stat label="Played · no-shows" value={`${r.sessionsPlayed} · ${r.noShows}`} sub={`₹${r.revenue.toLocaleString('en-IN')} booked`} />
          </div>
          {r.skippedOnList > 0 && <p className="text-caption text-text-secondary">Scrolled past on the list {r.skippedOnList} time{r.skippedOnList === 1 ? '' : 's'} without being opened.</p>}

          <section className="flex flex-col gap-2">
            <h2 className="font-heading text-h3 text-text-primary">Empty slots</h2>
            <p className="max-w-[70ch] text-caption text-text-secondary">The evenings and weekend hours that were emptiest over the last 4 weeks{r.capacitySeats ? ` (${r.capacitySeats} bookable seats)` : ''}. Good ones to talk to the owner about.</p>
            {r.emptySlots.length === 0 ? <p className="text-caption text-text-secondary">No opening hours on file.</p> : r.whoBooks.bookings === 0 ? <p className="text-caption text-text-secondary">No bookings through KHEL-O in the last {r.whoBooks.basedOnWeeks} weeks, so every slot was empty. Nothing to compare yet.</p> : (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {r.emptySlots.map((s) => (
                  <li key={`${s.day}-${s.hour}`} className="rounded-xl border border-border bg-card p-3 text-caption">
                    <span className="font-semibold text-text-primary">{s.day} {hour(s.hour)}</span>
                    <span className="block text-text-secondary">{s.avgSeatsBooked === 0 ? 'nobody booked' : `${s.avgSeatsBooked} seats booked on average`}{s.fillPct != null ? ` · ${s.fillPct}% full` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="font-heading text-h3 text-text-primary">What people searched in {r.searchesInCity.city}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              <List title={`Top searches (${r.searchesInCity.total} this week)`} rows={r.searchesInCity.top} empty="No typed searches yet." />
              <List title="Searches that found nothing" rows={r.searchesInCity.noResults} empty="None." />
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="font-heading text-h3 text-text-primary">Who books here</h2>
            <p className="text-caption text-text-secondary">From the last {r.whoBooks.basedOnWeeks} weeks: {r.whoBooks.bookings} bookings by {r.whoBooks.bookers} people{r.whoBooks.answeredBy ? `, ${r.whoBooks.answeredBy} of whom answered our questions` : ''}.</p>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              <List title="Squad size (from bookings)" rows={r.whoBooks.squadFromBookings} empty="No bookings yet." />
              <List title="Games (from bookings)" rows={r.whoBooks.gamesFromBookings} empty="No game noted on bookings." />
              <List title="What they say they play" rows={r.whoBooks.gamesTheySay} empty="No answers yet." />
              <List title="Squad they say they bring" rows={r.whoBooks.squadTheySay} empty="No answers yet." />
              <List title="Snacks and drinks" rows={r.whoBooks.snacksTheySay} empty="No answers yet." />
              <List title="When they say they play" rows={r.whoBooks.whenTheySay} empty="No answers yet." />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
