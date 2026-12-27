'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { addNote, getTimeline, type TimelineEvent } from '@/lib/api/adminBehaviour';
import { ContactReveal } from '@/components/admin/ContactReveal';
import { OwnerContact, PlayerFactsLine } from '@/components/admin/PersonBits';
import { peopleLabel } from '@/lib/bookingLabels';
import { useGoBack } from '@/lib/goBack';
import { Button, SkeletonCard, ErrorState } from '@/components/ui';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const hm = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

const slot = (date: string, time: string) =>
  new Date(`${date}T${time}:00+05:30`).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const PAYMENT: Record<string, string> = { created: 'opened, never paid', captured: 'paid', failed: 'failed', refunded: 'refunded' };
const words = (s: string) => s.replace(/_/g, ' ');

export default function PersonTimelinePage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const back = useGoBack('/admin/analytics/people');
  const [text, setText] = useState('');
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['admin', 'people', 'timeline', id], queryFn: () => getTimeline(id), staleTime: 30_000 });
  const save = useMutation({
    mutationFn: () => addNote(id, text),
    onSuccess: () => { setText(''); qc.invalidateQueries({ queryKey: ['admin', 'people', 'timeline', id] }); },
  });
  const groups = useMemo(() => {
    const g: { day: string; items: TimelineEvent[] }[] = [];
    for (const e of data?.events ?? []) {
      const d = day(e.at);
      if (!g.length || g[g.length - 1].day !== d) g.push({ day: d, items: [] });
      g[g.length - 1].items.push(e);
    }
    return g;
  }, [data]);

  return (
    <div className="flex flex-col gap-5 pb-12">
      <button type="button" onClick={back} className="inline-flex min-h-[40px] w-fit items-center gap-1 text-caption font-semibold text-text-secondary hover:text-text-primary"><ArrowLeft className="h-4 w-4" aria-hidden /> Back</button>
      {isLoading && <SkeletonCard />}
      {isError && <ErrorState title="Couldn't load this person" message="They may have deleted their account." onRetry={() => refetch()} />}
      {data && (
        <>
          <div className="rounded-xl border border-border bg-card p-4">
            <h1 className="font-heading text-h2 text-text-primary">{data.user.name}{data.user.city ? <span className="text-body font-normal text-text-secondary"> · {data.user.city}</span> : null}</h1>
            <p className="text-caption text-text-secondary">Joined {day(data.user.signedUpAt)}{data.user.source ? ` · via ${data.user.source}${data.user.campaign ? ` / ${data.user.campaign}` : ''}` : ''}</p>
            <PlayerFactsLine facts={{ ...data.facts, city: null, source: null }} />
            <p className="text-caption text-text-secondary">
              {[`Signs in with ${data.user.signIn}`, data.user.role !== 'gamer' ? words(data.user.role) : null,
                data.user.favouriteGames.length ? `plays ${data.user.favouriteGames.join(', ')}` : null,
                data.user.activities.length ? `into ${data.user.activities.map(words).join(', ')}` : null].filter(Boolean).join(' · ')}
            </p>
            <p className="mt-2 text-caption"><ContactReveal userId={data.user.userId} phone={data.user.phone} email={data.user.email} allowed={data.canSeeContact} /></p>
          </div>

          {data.ownsCafes.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="font-heading text-h3 text-text-primary">Cafés they own</h2>
              {data.ownsCafes.map((c) => (
                <div key={c.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
                  <p className="text-body font-semibold text-text-primary">{c.name} · {[c.area, c.city].filter(Boolean).join(', ')}</p>
                  <OwnerContact c={c} />
                </div>
              ))}
            </section>
          )}

          {data.requests.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="font-heading text-h3 text-text-primary">Slots they asked for</h2>
              <ul className="flex flex-col gap-2">
                {data.requests.map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3 text-caption text-text-secondary">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-body font-semibold text-text-primary">{r.cafe?.name ?? 'Café'}{r.cafe ? `, ${r.cafe.city}` : ''}</p>
                      <span className="shrink-0 font-semibold text-text-primary">{words(r.status)}</span>
                    </div>
                    {r.kind === 'not_joined' && r.cafe && !r.cafe.joined && <p className="font-semibold text-primary-dark">This café is not on KHEL-O yet</p>}
                    <p className="text-text-primary">
                      {[slot(r.date, r.time), `${r.hours} hr`, `${r.players} ${r.players === 1 ? 'player' : 'players'}`, r.setup ?? (r.platform === 'any' ? 'any setup' : r.platform?.toUpperCase()), r.game].filter(Boolean).join(' · ')}
                    </p>
                    <p>Asked {day(r.createdAt)} {hm(r.createdAt)} · {r.reference}{r.phone ? <> · number they gave: <a href={`tel:${r.phone}`} className="font-semibold text-text-primary underline">{r.phone}</a></> : ' · gave no number'}</p>
                    {(r.note || r.suggestion) && <p>Our answer: {[r.note, r.suggestion].filter(Boolean).join(' · ')}</p>}
                    {r.cafe && <OwnerContact c={r.cafe} />}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.answers.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="font-heading text-h3 text-text-primary">Their answers after booking</h2>
              <ul className="flex flex-col gap-1.5">
                {data.answers.map((a) => (
                  <li key={a.key} className="rounded-xl border border-border bg-card p-3 text-caption">
                    <span className="text-text-secondary">{a.question.replace(/ 🎮$/, '')}</span>
                    <span className="ml-2 font-semibold text-text-primary">{a.answer.join(', ')}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-2">
            <h2 className="font-heading text-h3 text-text-primary">What they told us</h2>
            <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) save.mutate(); }} className="flex flex-col gap-2">
              <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={3} placeholder="Called on…, said that…"
                className="w-full rounded-xl border border-border bg-card p-3 text-body text-text-primary" aria-label="Note" />
              <div className="flex items-center gap-3">
                <Button type="submit" size="sm" disabled={!text.trim() || save.isPending}>{save.isPending ? 'Saving…' : 'Save note'}</Button>
                {save.isError && <span className="text-caption text-error">Couldn&apos;t save. Try again.</span>}
              </div>
            </form>
            <ul className="flex flex-col gap-2">
              {data.notes.length === 0 && <li className="text-caption text-text-secondary">No notes yet.</li>}
              {data.notes.map((n) => (
                <li key={n.id} className="rounded-xl border border-border bg-surface p-3">
                  <p className="whitespace-pre-wrap text-body text-text-primary">{n.body}</p>
                  <p className="mt-1 text-caption text-text-secondary">{n.author} · {day(n.at)} {hm(n.at)}</p>
                </li>
              ))}
            </ul>
          </section>

          {data.bookings.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="font-heading text-h3 text-text-primary">Bookings</h2>
              <ul className="flex flex-col gap-1.5">
                {data.bookings.map((b) => (
                  <li key={b.reference} className="flex flex-col gap-0.5 rounded-xl border border-border bg-card p-3 text-caption text-text-secondary">
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-body font-semibold text-text-primary">{b.cafe ?? 'Café'}</span>
                      <span className="shrink-0 font-semibold text-text-primary">₹{b.amount.toLocaleString('en-IN')} · {words(b.status)}</span>
                    </div>
                    <span className="text-text-primary">{[b.setup, `${b.hours} hr`, peopleLabel({ seatsCount: b.seats, playersCount: b.players, isRoom: b.isRoom }), b.game].filter(Boolean).join(' · ')}</span>
                    <span>For {slot(b.date, b.time)} · booked {day(b.createdAt)} {hm(b.createdAt)} · {b.reference}</span>
                    {b.payment && <span>Payment: {PAYMENT[b.payment] ?? words(b.payment)}{b.paymentError ? ` (${b.paymentError})` : ''}</span>}
                    {b.notes && <span>Their note: “{b.notes}”</span>}
                    {b.cancelReason && <span>Cancelled because: {b.cancelReason}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.alsoDid.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="font-heading text-h3 text-text-primary">Challenges, launch nights and votes</h2>
              <ul className="flex flex-col rounded-xl border border-border bg-card">
                {data.alsoDid.map((a, i) => (
                  <li key={`${a.what}-${a.title}-${i}`} className="flex justify-between gap-3 border-b border-border/60 px-3 py-2 text-caption last:border-0">
                    <span className="text-text-primary">{a.what} · {a.title}{a.status ? ` · ${words(a.status)}` : ''}</span>
                    <span className="shrink-0 text-text-secondary">{day(a.at)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-3">
            <h2 className="font-heading text-h3 text-text-primary">Everything they did</h2>
            {groups.length === 0 && <p className="text-caption text-text-secondary">No activity recorded for this person (yet, or they switched personalisation off).</p>}
            {groups.map((g) => (
              <div key={g.day} className="flex flex-col gap-1">
                <h3 className="text-caption font-bold uppercase tracking-wide text-text-secondary">{g.day}</h3>
                <ol className="flex flex-col rounded-xl border border-border bg-card">
                  {g.items.map((e, i) => (
                    <li key={`${e.at}-${i}`} className="flex gap-3 border-b border-border/60 px-3 py-2 text-caption last:border-0">
                      <span className="w-16 shrink-0 tabular-nums text-text-secondary">{hm(e.at)}</span>
                      <span className="text-text-primary">{e.text}{e.times > 1 ? ` ×${e.times}` : ''}</span>
                      {e.device && <span className="ml-auto shrink-0 text-text-tertiary">{e.device}</span>}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
