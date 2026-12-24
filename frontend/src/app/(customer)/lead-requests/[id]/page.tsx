'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, MapPin, X } from 'lucide-react';
import { PageSpinner, ErrorState } from '@/components/ui';
import { cancelLeadRequest, getLeadRequest, markLeadAttended, type LeadRequest } from '@/lib/api/leadRequests';

const when = (r: LeadRequest) =>
  `${new Date(`${r.date}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}, ${r.startTime} · ${r.hours} hr`;
const started = (r: LeadRequest) => Date.parse(`${r.date}T${r.startTime}:00+05:30`) <= Date.now();

/** Where a slot request to a Booking soon café stands: we're asking, the café said yes (hold code), or not free. */
export default function LeadRequestPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const { data: r, isLoading, isError, refetch } = useQuery({
    queryKey: ['lead-request', id],
    queryFn: () => getLeadRequest(id),
    refetchInterval: (q) => (q.state.data?.status === 'requested' ? 20_000 : false),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['lead-request', id] });
  const cancel = useMutation({ mutationFn: () => cancelLeadRequest(id), onSuccess: refresh });
  const went = useMutation({ mutationFn: (v: boolean) => markLeadAttended(id, v), onSuccess: refresh });

  if (isLoading) return <PageSpinner label="Loading your request" />;
  if (isError || !r) return <ErrorState title="Couldn't load this request" message="Check your connection and try again." onRetry={() => refetch()} />;

  const cafeHref = `/cafe/${r.cafe?.slug || r.cafe?.id || ''}`;
  const card = 'rounded-2xl border border-border bg-card p-4 shadow-card';
  const what = r.tier?.name ?? (r.platformPref !== 'any' ? r.platformPref.toUpperCase() : 'Any setup');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(r.holdCode ?? '');
      setCopied(true);
    } catch {
      /* the code is on screen to read out */
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-6">
      <header>
        <p className="text-[11px] font-bold uppercase tracking-wider text-primary">Slot request · {r.reference}</p>
        <h1 className="font-heading text-h2 font-bold text-text-primary">
          {r.status === 'requested' && 'We’re checking with the café'}
          {r.status === 'available' && 'Seat held for you 🎮'}
          {r.status === 'alternative' && 'Another time works'}
          {r.status === 'unavailable' && 'That slot isn’t free'}
          {r.status === 'not_joined' && `You can’t book ${r.cafe?.name ?? 'this café'} yet`}
          {r.status === 'expired' && 'This request ran out of time'}
          {r.status === 'cancelled' && 'Request withdrawn'}
        </h1>
        <p className="mt-1 text-body text-text-secondary">
          {r.cafe?.name} · {what}
          {r.game ? ` · ${r.game}` : ''} · {when(r)} · {r.seats} {r.seats === 1 ? 'player' : 'players'}
        </p>
      </header>

      {r.status === 'requested' && (
        <>
          <ol className={`${card} flex flex-col gap-3`}>
            <li className="flex items-start gap-3 text-body text-text-primary">
              <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-success text-white">
                <Check className="h-3 w-3" aria-hidden />
              </span>
              <span>
                <b>Request sent</b>
              </span>
            </li>
            <li className="flex items-start gap-3 text-body text-text-primary">
              <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-primary text-white">
                <Clock className="h-3 w-3" aria-hidden />
              </span>
              <span>
                <b>We’re calling {r.cafe?.name}</b>
                <br />
                <span className="text-caption text-text-secondary">Usually a few hours. We’ll notify you here and by push.</span>
              </span>
            </li>
            <li className="flex items-start gap-3 text-body text-text-secondary">
              <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-surface text-[11px] font-bold">3</span>
              <span>You get the answer: seat held, or another time</span>
            </li>
          </ol>
          <p className="rounded-xl bg-warning/15 px-3 py-2 text-caption font-semibold text-text-primary">
            This café isn’t on KHEL-O yet. If they say yes, you pay the café directly. We don’t charge anything.
          </p>
          <button
            type="button"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate()}
            className="min-h-[44px] rounded-xl border border-border px-4 text-body font-semibold text-text-primary disabled:opacity-60"
          >
            {cancel.isPending ? 'Withdrawing…' : 'Withdraw request'}
          </button>
        </>
      )}

      {r.status === 'available' && (
        <>
          <div className="rounded-2xl bg-success/10 px-4 py-3 text-body font-semibold text-text-primary">
            {r.cafe?.name} said yes for {when(r)}.
          </div>
          <div className={`${card} flex flex-col gap-2 text-center`}>
            <p className="text-caption font-semibold text-text-secondary">Show this at the counter</p>
            <p className="rounded-xl border-2 border-dashed border-primary py-3 font-data text-[28px] font-bold tracking-[0.14em] text-primary-dark">{r.holdCode}</p>
            <button type="button" onClick={copy} className="min-h-[44px] text-body font-semibold text-primary-dark">
              {copied ? 'Copied ✓' : 'Copy code'}
            </button>
            <p className="text-caption text-text-secondary">
              Say “KHEL-O” at the counter and pay the café directly at their price{r.tier ? ` (about ₹${r.tier.pricePerHour}/hr)` : ''}.
            </p>
          </div>
          <p className="text-caption text-text-secondary">
            Please arrive within 15 minutes of your start time
            {r.holdUntil ? ` (by ${new Date(r.holdUntil).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })})` : ''}, or the
            café may give the seat away.
          </p>
          {r.cafe?.mapsUrl && (
            <a
              href={r.cafe.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-depth flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-primary px-4 text-body font-bold text-white"
            >
              <MapPin className="h-4 w-4" aria-hidden /> Directions
            </a>
          )}
          {started(r) && r.attended === null && (
            <div className={card}>
              <p className="font-heading text-body-emphasis font-bold text-text-primary">Did you go?</p>
              <p className="mb-2 text-caption text-text-secondary">It helps us show {r.cafe?.name} that gamers are coming.</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={went.isPending}
                  onClick={() => went.mutate(true)}
                  className="btn-depth min-h-[44px] flex-1 rounded-xl bg-success px-4 text-body font-bold text-white"
                >
                  Yes, I went
                </button>
                <button
                  type="button"
                  disabled={went.isPending}
                  onClick={() => went.mutate(false)}
                  className="min-h-[44px] flex-1 rounded-xl border border-border px-4 text-body font-bold text-text-primary"
                >
                  No
                </button>
              </div>
            </div>
          )}
          {r.attended !== null && <p className="text-caption font-semibold text-text-secondary">Thanks for telling us{r.attended ? ' 🫶' : '.'}</p>}
          <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate()} className="min-h-[44px] text-body font-semibold text-text-secondary">
            I can’t make it
          </button>
        </>
      )}

      {r.status === 'not_joined' && (
        <div className={`${card} flex flex-col gap-2`}>
          <p className="text-body text-text-secondary">Booking isn’t open there yet.{r.alternatives?.length ? ' You can book these now:' : ''}</p>
          {r.alternatives?.map((a) => (
            <Link key={a.id} href={a.path} className="flex min-h-[52px] items-center justify-between gap-3 rounded-xl border border-border px-3 hover:bg-surface">
              <span className="min-w-0">
                <span className="block truncate text-body font-semibold text-text-primary">{a.name}</span>
                {a.area && <span className="block truncate text-caption text-text-secondary">{a.area}</span>}
              </span>
              <span className="flex-none text-caption font-bold text-primary-dark">Book</span>
            </Link>
          ))}
          <Link href="/browse" className="btn-depth mt-1 flex min-h-[48px] items-center justify-center rounded-xl bg-primary px-4 text-body font-bold text-white">
            See all cafés
          </Link>
        </div>
      )}
      {(r.status === 'alternative' || r.status === 'unavailable' || r.status === 'expired' || r.status === 'cancelled') && (
        <div className={card}>
          <p className="flex items-center gap-2 font-heading text-body-emphasis font-bold text-text-primary">
            <X className="h-4 w-4 text-error" aria-hidden />
            {r.status === 'expired' ? 'No answer in time' : r.status === 'cancelled' ? 'You withdrew this request' : 'The café can’t do that time'}
          </p>
          {r.note && <p className="mt-1 text-body text-text-secondary">{r.note}</p>}
          {r.suggestion && <p className="mt-2 rounded-xl bg-success/10 px-3 py-2 text-body font-semibold text-text-primary">Try this instead: {r.suggestion}</p>}
          <Link href={cafeHref} className="btn-depth mt-3 flex min-h-[48px] items-center justify-center rounded-xl bg-primary px-4 text-body font-bold text-white">
            {r.status === 'alternative' ? `Ask ${r.cafe?.name} for that time` : `Ask for another time at ${r.cafe?.name}`}
          </Link>
        </div>
      )}
      {(cancel.isError || went.isError) && (
        <p role="alert" className="rounded-xl bg-error/10 px-3 py-2 text-caption text-error">
          {((cancel.error || went.error) as Error).message}
        </p>
      )}
    </div>
  );
}
