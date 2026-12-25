'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, RefreshCw } from 'lucide-react';
import { getBehaviour, type BehaviourReport } from '@/lib/api/adminAnalytics';
import { Button, SkeletonCard, ErrorState } from '@/components/ui';
import { cn } from '@/lib/cn';

const fmt = (n: number | null | undefined) => (n == null ? '–' : n.toLocaleString('en-IN'));
const pct = (n: number | null | undefined) => (n == null ? '–' : `${n}%`);

// Dates are IST calendar days, the same days the rest of the admin uses.
const istDay = (offset = 0) => {
  const d = new Date(Date.now() + 5.5 * 3600_000 - offset * 86_400_000);
  return d.toISOString().slice(0, 10);
};
const PRESETS = [
  { label: 'Today', days: 0 },
  { label: '7 days', days: 6 },
  { label: '30 days', days: 29 },
  { label: '90 days', days: 89 },
] as const;

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="font-heading text-h3 text-text-primary">{title}</h2>
        {hint && <p className="mt-0.5 max-w-[70ch] text-caption text-text-secondary">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const Table = ({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty: string }) => (
  <div className="overflow-x-auto rounded-xl border border-border bg-card">
    <table className="w-full min-w-[480px] text-left text-caption">
      <thead>
        <tr className="border-b border-border text-text-secondary">
          {head.map((h, i) => <th key={h} className={cn('px-3 py-2 font-semibold', i > 0 && 'text-right')}>{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={head.length} className="px-3 py-4 text-text-secondary">{empty}</td></tr>}
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-border/60 last:border-0">
            {r.map((c, j) => <td key={j} className={cn('px-3 py-2 tabular-nums', j > 0 ? 'text-right' : 'font-semibold text-text-primary')}>{c}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

function Report({ r }: { r: BehaviourReport }) {
  const top = Math.max(1, r.funnel[0]?.people ?? 1);
  const peak = Math.max(1, ...r.hours.map((h) => h.sessions));
  const label = useMemo(() => Object.fromEntries(r.funnel.map((s) => [s.key, s.label.toLowerCase()])), [r.funnel]);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Visitors', r.headline.visitors],
          ['New accounts', r.headline.signups],
          ['Paid', r.headline.paid],
          ['Showed up', r.headline.showedUp],
        ].map(([k, v]) => (
          <div key={k as string} className="rounded-xl border border-border bg-card p-3">
            <p className="text-caption text-text-secondary">{k}</p>
            <p className="font-heading text-h2 tabular-nums text-text-primary">{fmt(v as number)}</p>
          </div>
        ))}
      </div>

      <Section
        title="The funnel"
        hint="Counts people (browsers), with our own devices and bots left out. Paid and Showed up come from bookings and GTA 6 seats, not from the browser. Searching is not required to open a café, so both are measured against visitors."
      >
        <ol className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4">
          {r.funnel.map((s, i) => {
            const worst = i > 0 && s.fromPrevious != null && s.fromPrevious < 25 && (r.funnel.find((x) => x.key === s.of)?.people ?? 0) >= 5;
            return (
              <li key={s.key} className="flex flex-col gap-1">
                {i > 0 && (
                  <span className={cn('flex items-center gap-1 pl-1 text-caption', worst ? 'font-semibold text-error' : 'text-text-secondary')}>
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                    {s.notComparable
                      ? `more than “${s.of ? label[s.of] : ''}”: some of these had no tracked browsing (older bookings, or a route we do not watch)`
                      : <>{pct(s.fromPrevious)} of {s.of ? label[s.of] : ''}{s.lost > 0 && ` · ${fmt(s.lost)} dropped off`}</>}
                  </span>
                )}
                <div className="flex items-center gap-3">
                  <div className="relative h-8 flex-1 overflow-hidden rounded-lg bg-surface">
                    <div className={cn('h-full rounded-lg', s.fromDatabase ? 'bg-success/70' : 'bg-primary/70')} style={{ width: `${Math.max(s.people > 0 ? 2 : 0, Math.min(100, (s.people / top) * 100))}%` }} />
                    <span className="absolute inset-y-0 left-3 flex items-center text-caption font-semibold text-text-primary">
                      {s.label}
                      {s.fromDatabase && <span className="ml-1 font-normal text-text-secondary">(from bookings)</span>}
                    </span>
                  </div>
                  <span className="w-14 text-right font-semibold tabular-nums text-text-primary">{fmt(s.people)}</span>
                </div>
              </li>
            );
          })}
        </ol>
      </Section>

      <Section title="Looked at vs booked" hint="Cafés people open but don't book are the first ones to ask owners about. Skipped = scrolled past on the list without opening (counted from the day tracking went in).">
        <Table
          head={['Café', 'Viewed', 'Started', 'Booked', 'Showed up', 'Skipped', 'View → book']}
          empty="No café views in this range."
          rows={r.cafes.map((c) => [`${c.name}${c.city ? ` · ${c.city}` : ''}`, fmt(c.viewed), fmt(c.started), fmt(c.booked), fmt(c.showedUp), fmt(c.skipped), pct(c.viewToBook)])}
        />
      </Section>

      <Section title="Time of day" hint="When people arrive (IST) and when bookings are made. Bar = visits.">
        <div className="flex items-end gap-1 rounded-xl border border-border bg-card p-4" role="img" aria-label="Visits by hour of day">
          {r.hours.map((h) => (
            <div key={h.hour} className="flex flex-1 flex-col items-center gap-1" title={`${h.hour}:00 · ${h.sessions} visits · ${h.booked} bookings`}>
              <div className="flex h-24 w-full items-end">
                <div className={cn('w-full rounded-t', h.booked > 0 ? 'bg-success/70' : 'bg-primary/60')} style={{ height: `${Math.max(h.sessions > 0 ? 4 : 0, (h.sessions / peak) * 100)}%` }} />
              </div>
              <span className="text-[10px] text-text-secondary">{h.hour % 3 === 0 ? h.hour : ''}</span>
            </div>
          ))}
        </div>
        <p className="text-caption text-text-secondary">Green bars: an hour in which someone booked.</p>
      </Section>

      <Section title="By city" hint="Where visitors say they are (city picked or shared). 'Not known' is anyone who never chose one.">
        <Table head={['City', 'Visits', 'Started a booking', 'Rate']} empty="Nothing yet." rows={r.areas.map((a) => [a.city, fmt(a.sessions), fmt(a.started), pct(a.startRate)])} />
      </Section>

      <div className="grid gap-6 md:grid-cols-2">
        <Section title="Top searches">
          <Table head={['Search', 'Times']} empty="No searches yet." rows={r.searches.top.map((s) => [s.query, fmt(s.times)])} />
        </Section>
        <Section title="Searches with no results" hint="What people want that we don't list. Worth a message to an owner, or a new game on a café.">
          <Table head={['Search', 'Times', 'City']} empty="None. Good." rows={r.searches.zeroResults.map((s) => [s.query, fmt(s.times), s.cities.join(', ') || '–'])} />
        </Section>
      </div>

      <Section title="What players told us" hint="One-tap questions on Explore and the city pages. One answer per browser. Useful when you talk to cafés and brands; quote the number of people with it.">
        {(r.quickAnswers ?? []).length === 0 ? (
          <p className="rounded-xl border border-border bg-card px-3 py-4 text-caption text-text-secondary">No answers in this range yet.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {(r.quickAnswers ?? []).map((q) => (
              <Table key={q.key} head={[`${q.question} (${fmt(q.people)})`, 'People', 'Share']} empty="Nothing yet." rows={q.answers.map((a) => [a.answer, fmt(a.people), pct(a.share)])} />
            ))}
          </div>
        )}
      </Section>

      <Section title="Filters people use" hint="Counts people who tapped a filter or chip. Fills in after tracking v1 is live.">
        <Table head={['Filter', 'People']} empty="Nothing yet." rows={r.filters.map((f) => [f.filter, fmt(f.people)])} />
      </Section>
    </>
  );
}

export default function BehaviourPage() {
  const [from, setFrom] = useState(istDay(29));
  const [to, setTo] = useState(istDay(0));
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['admin', 'analytics', 'behaviour', from, to],
    queryFn: () => getBehaviour(from, to),
    staleTime: 60_000,
  });
  const preset = (days: number) => { setFrom(istDay(days)); setTo(istDay(0)); };

  return (
    <div className="flex flex-col gap-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-h2 text-text-primary lg:text-h1">Behaviour</h1>
          <p className="text-caption text-text-secondary">What people do, from first visit to showing up.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-border bg-surface p-1">
            {PRESETS.map((p) => {
              const on = from === istDay(p.days) && to === istDay(0);
              return (
                <button key={p.label} type="button" onClick={() => preset(p.days)} aria-pressed={on}
                  className={cn('min-h-[36px] rounded-lg px-3 text-caption font-semibold', on ? 'bg-card text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary')}>
                  {p.label}
                </button>
              );
            })}
          </div>
          <label className="flex items-center gap-1 text-caption text-text-secondary">From
            <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="min-h-[36px] rounded-lg border border-border bg-card px-2 text-text-primary" />
          </label>
          <label className="flex items-center gap-1 text-caption text-text-secondary">To
            <input type="date" value={to} min={from} max={istDay(0)} onChange={(e) => e.target.value && setTo(e.target.value)} className="min-h-[36px] rounded-lg border border-border bg-card px-2 text-text-primary" />
          </label>
          <Button variant="ghost" size="sm" onClick={() => refetch()} aria-label="Refresh" disabled={isFetching}>
            <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
          </Button>
        </div>
      </div>
      {isLoading && <SkeletonCard />}
      {isError && <ErrorState title="Couldn't load the report" message="Try again in a moment." onRetry={() => refetch()} />}
      {data && <Report r={data} />}
    </div>
  );
}
