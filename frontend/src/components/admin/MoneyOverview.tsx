'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, Info } from 'lucide-react';
import { getMoneyOverview, type MoneyRange } from '@/lib/api/adminAnalytics';
import { MiniBars, MoneyFlow } from '@/components/admin/MiniBars';
import { cn } from '@/lib/cn';

const RANGES: { key: MoneyRange; label: string }[] = [
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Pick dates' },
];

const rs = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;
const rs2 = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (n: number) => n.toLocaleString('en-IN');
const nice = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function Delta({ now, before }: { now: number; before: number | undefined }) {
  if (before === undefined) return null;
  if (before <= 0 || now <= 0) return <span className="text-caption">The period before: {rs2(before)}</span>;
  if (before === 0) return <span className="text-caption text-text-secondary">{now > 0 ? 'new this period' : ''}</span>;
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  const up = pct >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-caption font-bold', up ? 'text-success' : 'text-error')}>
      <Icon className="h-3.5 w-3.5" aria-hidden />{Math.abs(pct)}% {up ? 'up' : 'down'} on the period before
    </span>
  );
}

export function MoneyOverview() {
  const [range, setRange] = useState<MoneyRange>('30d');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [rate, setRate] = useState(2.36);
  const custom = range === 'custom';
  const ready = !custom || (start && end && start <= end);

  const { data, isFetching, isError } = useQuery({
    queryKey: ['admin', 'money', range, start, end, rate],
    queryFn: () => getMoneyOverview({ range, start: custom ? start : undefined, end: custom ? end : undefined, razorpayRate: rate }),
    enabled: Boolean(ready),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const t = data?.totals;
  const per = data?.range.granularity === 'month' ? 'month' : data?.range.granularity === 'week' ? 'week' : 'day';

  return (
    <section className="flex flex-col gap-4" aria-labelledby="money-title">
      <div className="flex flex-col gap-2">
        <h2 id="money-title" className="font-heading text-h3 text-text-primary">Money and growth</h2>
        <div role="tablist" aria-label="Date range" className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
          {RANGES.map((r) => (
            <button
              key={r.key}
              role="tab"
              aria-selected={range === r.key}
              onClick={() => setRange(r.key)}
              className={cn('min-h-[40px] flex-none rounded-full px-4 text-body font-semibold transition-colors', range === r.key ? 'bg-secondary text-white' : 'bg-card text-text-secondary hover:text-text-primary')}
            >
              {r.label}
            </button>
          ))}
        </div>
        {custom && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-caption text-text-secondary">From
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="min-h-[40px] rounded-xl border border-border bg-card px-3 text-body text-text-primary" />
            </label>
            <label className="flex items-center gap-2 text-caption text-text-secondary">To
              <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="min-h-[40px] rounded-xl border border-border bg-card px-3 text-body text-text-primary" />
            </label>
          </div>
        )}
        {data && <p className="text-caption text-text-secondary">{nice(data.range.start)} to {nice(data.range.end)} · {data.range.days} days{isFetching ? ' · updating…' : ''}</p>}
      </div>

      {isError && <p role="alert" className="rounded-2xl border border-border bg-card p-4 text-body text-error">Could not load the numbers. Try again in a moment.</p>}
      {!data && !isError && <div className="h-64 animate-pulse rounded-2xl bg-card" />}

      {data && t && (
        <>
          {/* Everything KHEL-O has earned since day one, whatever range is picked below. */}
          <div className="flex flex-col gap-1 rounded-2xl bg-primary p-5 text-white">
            <span className="text-caption font-semibold uppercase tracking-wider text-white/80">Net profit in KHEL-O’s pocket, all time</span>
            <span className="mt-1 font-data text-[40px] font-bold leading-tight tabular-nums md:text-[48px]">{rs2(data.allTime.revenue)}</span>
            <span className="text-body text-white/90">
              Booking fees after the cafés, price drops and rewards ({rs2(data.allTime.bookingsPocket)}) plus tournament entries ({rs2(data.allTime.tournamentEntries)}), less Razorpay’s cut ({rs2(data.allTime.razorpayCharged)}).
              Players have paid {rs(data.allTime.playersPaid)} in total since {new Date(data.allTime.firstDay).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.
            </span>
            <span className="text-caption text-white/80">
              Razorpay charged nothing before {new Date(data.razorpayFeesFrom).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}, so earlier payments have no cut taken off. This is what is left after the cafés, Razorpay and rewards. Tournament prizes, venue costs and running costs are not taken off.
            </span>
          </div>

          <div className="flex flex-col gap-1 rounded-2xl bg-secondary p-5 text-white">
            <span className="text-caption font-semibold uppercase tracking-wider text-white/70">Net profit in this period</span>
            <span className="mt-1 font-data text-[40px] font-bold leading-tight tabular-nums md:text-[48px]">{rs2(t.revenue)}</span>
            <span className="text-body text-white/80">
              Bookings {rs2(t.pocket)}{t.bookings > 0 && <> (about {rs2(t.pocketPerBooking)} on each of {num(t.bookings)})</>} plus tournament entries {rs2(t.tournamentNet)} after Razorpay.
            </span>
            {t.revenue < 0 && (
              <span className="text-body font-semibold text-[#FFB4AB]">
                Behind by {rs2(-t.revenue)}: the booking fee does not yet cover Razorpay’s cut plus the ₹1 price drops.
              </span>
            )}
            {data.previous && <span className="[&_*]:!text-white/90"><Delta now={t.pocket} before={data.previous.pocket} /></span>}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
              <h3 className="font-heading text-body-emphasis font-bold text-text-primary">Where the money goes</h3>
              <MoneyFlow
                rows={[
                  { label: 'Players paid in', value: t.customerPaid, kind: 'gain', note: `${num(t.bookings)} paid bookings · average ${rs(t.avgBooking)}` },
                  { label: 'Cafés’ share', value: t.cafeShare, kind: 'cost', note: 'What each café is owed for its sessions' },
                  { label: 'Razorpay cut on bookings', value: t.razorpay, kind: 'cost', note: `${data.razorpayRatePct}% of payments from 4 Dec on; nothing before` },
                  { label: 'Rewards KHEL-O funds', value: t.rewards, kind: 'cost', note: 'Challenge prizes paid back to cafés' },
                  { label: 'Bookings, in your pocket', value: t.pocket, kind: 'result' },
                  { label: 'Tournament entries', value: t.tournamentEntries, kind: 'gain', note: `${num(t.tournamentPayments)} paid entries, before prizes and venue costs` },
                  { label: 'Razorpay cut on entries', value: t.tournamentRazorpay, kind: 'cost', note: 'Only entries paid from 4 Dec on' },
                  { label: 'Net profit', value: t.revenue, kind: 'result' },
                ]}
              />
              <div className="rounded-xl bg-surface p-3 text-caption text-text-secondary">
                <p className="flex items-start gap-1.5"><Info className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
                  <span>Same thing another way: booking fees collected <b className="text-text-primary">{rs(t.bookingFees)}</b>, minus the ₹1 price drops KHEL-O pays <b className="text-text-primary">{rs(t.priceDrops)}</b>, minus Razorpay <b className="text-text-primary">{rs(t.razorpay)}</b>, minus rewards <b className="text-text-primary">{rs(t.rewards)}</b>.
                  {t.waivedFees > 0 && <> Booking fees waived by the first-booking offer: <b className="text-text-primary">{rs(t.waivedFees)}</b> (money we chose not to take).</>}</span>
                </p>
                <label className="mt-2 flex flex-wrap items-center gap-2">
                  Razorpay rate
                  <input type="number" step="0.01" min={0} max={10} value={rate} onChange={(e) => setRate(Math.max(0, Math.min(10, Number(e.target.value) || 0)))} className="h-9 w-20 rounded-lg border border-border bg-card px-2 text-text-primary" />
                  % (2% + 18% GST is 2.36). Razorpay’s own records show about 2.36% on each payment from 4 Dec.
                </label>
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
              <h3 className="font-heading text-body-emphasis font-bold text-text-primary">Cash picture (all time)</h3>
              <dl className="flex flex-col divide-y divide-border">
                {[
                  ['In the bank now', rs(data.cash.inBankNow), `Razorpay money already received, less Razorpay’s cut, less ${rs(data.cash.handedToCafes)} you have paid the cafés. Negative means you are fronting it.`],
                  ['Razorpay will send you', rs(data.cash.waitingOnRazorpay), `Players paid, not settled yet, less Razorpay’s cut. ${rs(data.cash.fronted)} of the café money you paid is waiting on this.`],
                  ['Earned so far, in your pocket', rs(data.cash.pocketAllTime), 'In the bank now plus what Razorpay will send. This is the real number once everything settles.'],
                  ...(data.cash.payoutsNotLogged > 0 ? [['Café payouts not logged yet', rs(data.cash.payoutsNotLogged), `Paid out ${rs(data.cash.handedToCafes)}, but only ${rs(data.cash.loggedPayouts)} is marked paid in Admin → Payouts. Log the rest so the books match.`]] : []),
                ].map(([k, v, n]) => (
                  <div key={k} className="flex flex-col gap-0.5 py-2.5">
                    <div className="flex items-baseline justify-between gap-3"><dt className="text-body text-text-primary">{k}</dt><dd className="font-data text-body-emphasis font-bold tabular-nums text-text-primary">{v}</dd></div>
                    <p className="text-caption text-text-secondary">{n}</p>
                  </div>
                ))}
              </dl>
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border">
                {[
                  ['Players in total', num(data.players.total)],
                  ['New players', `+${num(data.players.newInRange)}`],
                  ['Players who paid', num(t.payingPlayers)],
                  ['Booked again', `${t.repeatRate}%`],
                ].map(([k, v]) => (
                  <div key={k} className="bg-card px-3 py-2"><dt className="text-caption text-text-secondary">{k}</dt><dd className="font-data text-body-emphasis font-bold tabular-nums text-text-primary">{v}</dd></div>
                ))}
              </dl>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <MiniBars title={`In your pocket, each ${per}`} data={data.series.map((b) => ({ label: b.label, value: b.pocket }))} format={rs} color="var(--success)" />
            <MiniBars title={`Players paid in, each ${per}`} data={data.series.map((b) => ({ label: b.label, value: b.customerPaid }))} format={rs} />
            <MiniBars title={`Bookings, each ${per}`} data={data.series.map((b) => ({ label: b.label, value: b.bookings }))} format={num} />
            <MiniBars title={`New players, each ${per}`} data={data.series.map((b) => ({ label: b.label, value: b.newPlayers }))} format={num} color="var(--accent)" />
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
            <h3 className="font-heading text-body-emphasis font-bold text-text-primary">Which cafés earn us the most</h3>
            {data.topCafes.length === 0 ? (
              <p className="text-body text-text-secondary">No paid bookings in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-body">
                  <thead><tr className="text-left text-caption text-text-secondary"><th className="py-1.5 pr-3 font-semibold">Café</th><th className="px-2 text-right font-semibold">Bookings</th><th className="px-2 text-right font-semibold">Paid in</th><th className="pl-2 text-right font-semibold">Our pocket</th></tr></thead>
                  <tbody>
                    {data.topCafes.map((c) => (
                      <tr key={c.cafe + c.city} className="border-t border-border">
                        <td className="py-2 pr-3"><span className="font-semibold text-text-primary">{c.cafe}</span> <span className="text-caption text-text-secondary">{c.city}</span></td>
                        <td className="px-2 text-right font-data tabular-nums">{num(c.bookings)}</td>
                        <td className="px-2 text-right font-data tabular-nums">{rs(c.customerPaid)}</td>
                        <td className="pl-2 text-right font-data font-bold tabular-nums text-text-primary">{rs(c.pocket)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
