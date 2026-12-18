'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import {
  IndianRupee,
  AlertCircle,
  Ban,
  Hourglass,
  LifeBuoy,
  Landmark,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';
import { getAdminActionItems, listPendingCafes } from '@/lib/api/admin';
import { MoneyOverview } from '@/components/admin/MoneyOverview';
import { Priorities } from '@/components/admin/Priorities';
import { queryKeys } from '@/hooks/queries/keys';
import { topAdminPlaces } from '@/lib/adminUsage';
import { getMoneyOverview } from '@/lib/api/adminAnalytics';

export default function AdminOverviewPage() {
  // What this admin opens most (kept on this device); the usual four until there is history.
  const [places, setPlaces] = useState(() => topAdminPlaces(4).slice(0, 4));
  useEffect(() => setPlaces(topAdminPlaces(4)), []);
  // "Needs attention" aggregate — failed transfers, failed refunds, stuck
  // payments, open tickets, pending KYC — the things Payments/Payouts/Support
  // would otherwise require separately checking to notice.
  const { data: actionItems } = useQuery({
    queryKey: [...queryKeys.admin.all, 'actionItems'],
    queryFn: getAdminActionItems,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const actionCards = actionItems
    ? [
        { label: 'Failed Route transfers', value: actionItems.failedRouteTransfers, href: '/admin/cafe-payouts', icon: Ban, critical: true, tooltip: 'Payout transfers to café owners that failed and need manual retry' },
        { label: 'Failed refunds', value: actionItems.failedRefunds, href: '/admin/payments', icon: IndianRupee, critical: true, tooltip: 'Refund API calls that failed — the customer was not actually refunded' },
        { label: 'Stuck pending payments', value: actionItems.stuckPendingPayments, href: '/admin/bookings', icon: Hourglass, critical: false, tooltip: 'Bookings stuck in PENDING_PAYMENT for over 20 minutes — likely abandoned checkouts' },
        { label: 'Open support tickets', value: actionItems.openSupportTickets, href: '/admin/support', icon: LifeBuoy, critical: false, tooltip: 'Customer support tickets awaiting a response' },
        { label: 'Owner KYC pending', value: actionItems.ownersKycPending, href: '/admin/cafe-payouts', icon: Landmark, critical: false, tooltip: "Café owners who haven't completed Razorpay payout KYC yet" },
      ]
    : [];
  // Net profit up front (same request the money section below makes, so it costs nothing extra).
  const profit = useQuery({ queryKey: ['admin', 'money', '30d', '', '', 2.36], queryFn: () => getMoneyOverview({ range: '30d', razorpayRate: 2.36 }), staleTime: 60_000 });
  const inr = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const hasUrgentItems = actionCards.some((c) => c.critical && c.value > 0);

  // Pending café verification queue count — for the link card below, now that
  // the full queue UI lives at /admin/verification-queue instead of here.
  const { data: pendingData } = useQuery({
    queryKey: queryKeys.admin.pendingCafes(),
    queryFn: () => listPendingCafes(),
    staleTime: 30_000,
  });
  const pendingCount = pendingData?.items?.length ?? 0;

  // Everything waiting on an admin, applications first. Zero rows are left out
  // so the list is short and every row is worth tapping.
  const todo = [
    { label: 'Café applications to review', value: pendingCount, href: '/admin/verification-queue', icon: ShieldCheck, critical: false, tooltip: 'New cafés waiting for a yes or no' },
    ...actionCards,
  ].filter((t) => t.value > 0);

  return (
    <div className="flex flex-col gap-6 pb-12">
      <div>
        <h1 className="font-heading text-h2 text-text-primary lg:text-h1">Overview</h1>
        <p className="text-body text-text-secondary">What needs you, then the money and growth.</p>
      </div>

      <section aria-label="Net profit" className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-border">
        <div className="flex flex-col gap-0.5 bg-primary p-4 text-white">
          <span className="text-caption font-semibold uppercase tracking-wider text-white/80">Net profit, all time</span>
          <span className="font-data text-[26px] font-bold leading-tight tabular-nums md:text-[34px]">{profit.data ? inr(profit.data.allTime.revenue) : '…'}</span>
          <span className="text-caption text-white/80">In our pocket, after cafés, Razorpay and rewards</span>
        </div>
        <div className="flex flex-col gap-0.5 bg-secondary p-4 text-white">
          <span className="text-caption font-semibold uppercase tracking-wider text-white/70">Last 30 days</span>
          <span className="font-data text-[26px] font-bold leading-tight tabular-nums md:text-[34px]">{profit.data ? inr(profit.data.totals.revenue) : '…'}</span>
          <span className="text-caption text-white/70">Running costs not counted</span>
        </div>
      </section>

      <nav aria-label="Your shortcuts" className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {places.map((p) => (
          <Link key={p.href} href={p.href} className="flex min-h-[56px] flex-col justify-center rounded-2xl border border-border bg-card px-3 py-2 transition-colors hover:border-primary">
            <span className="font-heading text-body font-bold text-text-primary">{p.label}</span>
            <span className="text-caption text-text-secondary">{p.hint}</span>
          </Link>
        ))}
      </nav>

      {/* Needs you: a short list of things to act on. */}
      <section className="flex flex-col gap-2" aria-labelledby="todo-title">
        <h2 id="todo-title" className="flex items-center gap-2 font-heading text-h3 text-text-primary">
          <AlertCircle className={`h-4 w-4 ${hasUrgentItems ? 'text-error' : 'text-text-tertiary'}`} aria-hidden />
          Needs you
        </h2>
        {!actionItems ? (
          <div className="h-16 animate-pulse rounded-2xl bg-card" />
        ) : todo.length === 0 ? (
          <p className="rounded-2xl border border-border bg-card px-4 py-3.5 text-body text-text-secondary">
            Nothing needs you right now.
          </p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {todo.map((item) => {
              const hot = item.critical && item.value > 0;
              return (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    title={item.tooltip}
                    className="flex min-h-[56px] items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                  >
                    <span className={`flex h-9 w-9 flex-none items-center justify-center rounded-xl ${hot ? 'bg-error/10 text-error' : 'bg-surface text-text-secondary'}`}>
                      <item.icon className="h-[18px] w-[18px]" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 text-body font-semibold text-text-primary">{item.label}</span>
                    <span className={`rounded-full px-2.5 py-0.5 font-data text-caption font-bold tabular-nums ${hot ? 'bg-error text-white' : 'bg-surface text-text-primary'}`}>
                      {item.value}
                    </span>
                    <ArrowRight className="h-4 w-4 flex-none text-text-tertiary" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Priorities />

      <MoneyOverview />
    </div>
  );
}
