'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Star } from 'lucide-react';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { listAdminCafes } from '@/lib/api/admin';
import { reviewAsks, reviewInsights, markAsked, type AskRow, type Sentiment } from '@/lib/api/adminReviews';
import { reviewPageLink } from '@/lib/api/reviews';
import { cn } from '@/lib/cn';
import { AskEveryone } from './AskEveryone';
import { ReplyNote } from './ReplyNote';

const EVENT = 'event:valorant-5v5-xqz';
const TONE: Record<Sentiment, string> = { positive: 'bg-success/15 text-success', neutral: 'bg-border/60 text-text-secondary', negative: 'bg-error/15 text-error' };

/** Message wording per kind of ask. {name} and {link} are filled in. */
const TEMPLATES = {
  cafe: 'Hi {name}, this is Abdullah from KHEL-O. You booked {place} through KHEL-O, and thank you for trusting us. We are a small startup, so your honest review really helps us. It takes a minute, and you can add a few photos if you like: {link} And if you enjoyed it, please share KHEL-O with your friends too. Thank you so much for helping us out!',
  event: 'Hi {name}, thank you for playing the Valorant 5v5 at XQZ! Would you leave a quick review of the day? It helps the café and our community: {link}',
};

function waLink(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

export function ByCafe({ initialCafeId }: { initialCafeId?: string } = {}) {
  const qc = useQueryClient();
  const [choice, setChoice] = useState<string>(EVENT);
  const [sentiment, setSentiment] = useState<Sentiment | undefined>();
  useEffect(() => { if (initialCafeId) setChoice(initialCafeId); }, [initialCafeId]);
  const [copied, setCopied] = useState(false);
  const target = choice === EVENT ? { subject: 'valorant-5v5-xqz' } : { cafeId: choice };

  const { data: cafes } = useQuery({ queryKey: ['admin', 'review-cafes'], queryFn: () => listAdminCafes({ limit: 100 } as never), staleTime: 300_000 });
  const insights = useQuery({ queryKey: ['admin', 'review-insights', choice, sentiment], queryFn: () => reviewInsights(target, sentiment), staleTime: 20_000 });
  const asks = useQuery({ queryKey: ['admin', 'review-asks', choice], queryFn: () => reviewAsks(target), staleTime: 20_000 });
  const asked = useMutation({
    mutationFn: (row: AskRow) => markAsked({ ...target, userId: row.userId, phone: row.phone as string }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'review-asks', choice] }),
  });

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://khel-o.com';
  const link = insights.data ? reviewPageLink(origin, insights.data.shareSlug) : '';
  const isEvent = choice === EVENT;
  const place = insights.data?.cafe.name ?? 'the café';

  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { /* no clipboard */ }
  }
  function ask(row: AskRow) {
    if (!row.phone) return;
    const text = (isEvent ? TEMPLATES.event : TEMPLATES.cafe).replace('{name}', row.name).replace('{place}', place).replace('{link}', reviewPageLink(origin, insights.data!.shareSlug, 'whatsapp'));
    window.open(waLink(row.phone, text), '_blank', 'noopener,noreferrer');
    asked.mutate(row);
  }

  const d = insights.data;
  return (
    <div className="flex flex-col gap-5">
      <AskEveryone />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1 text-caption font-semibold text-text-secondary">
          Café or event
          <select value={choice} onChange={(e) => { setChoice(e.target.value); setSentiment(undefined); }} className="h-11 rounded-xl border border-border bg-surface px-3 text-body text-text-primary">
            <option value={EVENT}>Valorant 5v5 at XQZ (tournament)</option>
            {(cafes?.items ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.city ? `, ${c.city}` : ''}</option>)}
          </select>
        </label>
        <button type="button" onClick={copy} disabled={!link} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 font-bold text-white disabled:opacity-50">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy review link'}
        </button>
      </div>

      {d && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <div className="rounded-xl border border-border bg-card p-3"><p className="text-caption text-text-secondary">Average</p><p className="flex items-center gap-1 font-heading text-h3 font-bold">{d.average ?? '–'} <Star className="h-4 w-4 fill-amber-400 text-amber-400" /></p></div>
            {(['positive', 'neutral', 'negative'] as Sentiment[]).map((s) => (
              <button key={s} type="button" onClick={() => setSentiment(sentiment === s ? undefined : s)} aria-pressed={sentiment === s}
                className={cn('rounded-xl border p-3 text-left', sentiment === s ? 'border-primary bg-primary/5' : 'border-border bg-card')}>
                <p className="text-caption capitalize text-text-secondary">{s}</p><p className="font-heading text-h3 font-bold">{d.counts[s]}</p>
              </button>
            ))}
            <div className="rounded-xl border border-border bg-card p-3"><p className="text-caption text-text-secondary">Unkind posts blocked</p><p className="font-heading text-h3 font-bold">{d.blockedAttempts}</p></div>
          </div>

          <section aria-label="Reviews" className="flex flex-col gap-2">
            {d.items.length === 0 && <p className="text-body text-text-secondary">No reviews{sentiment ? ` marked ${sentiment}` : ' yet'}.</p>}
            {d.items.map((r) => (
              <article key={r.id} className={cn('rounded-xl border border-border bg-card p-3', !r.isVisible && 'opacity-60')}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-text-primary">{r.name}</span>
                  <span className="text-caption text-text-secondary">{r.rating} / 5</span>
                  {r.sentiment && <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-bold capitalize', TONE[r.sentiment])}>{r.sentiment}</span>}
                  {!r.isVisible && <span className="text-[11px] font-bold text-text-secondary">hidden</span>}
                </div>
                {r.comment && <p className="mt-1 text-body text-text-primary">{r.comment}</p>}
                {r.photos.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {r.photos.map((u) => (
                      <a key={u} href={u} target="_blank" rel="noopener noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={u} alt={`Photo from ${r.name}`} className="h-20 w-20 rounded-lg object-cover" />
                      </a>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </section>
        </>
      )}

      <section aria-label="Ask past customers" className="flex flex-col gap-2">
        <h2 className="font-heading text-h3 font-bold text-text-primary">Ask past {isEvent ? 'players' : 'customers'}</h2>
        <p className="text-caption text-text-secondary">Tap WhatsApp to open a ready message. They are marked Asked so nobody is asked twice.{asks.data?.withoutPhone ? ` ${asks.data.withoutPhone} have no phone number.` : ''}</p>
        {asks.data?.items.length === 0 && <p className="text-body text-text-secondary">Nobody to ask yet.</p>}
        {asks.data?.items.map((row, i) => (
          <div key={`${row.userId}-${i}`} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
           <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-bold text-text-primary">{row.name}</p>
              <p className="text-caption text-text-secondary">{row.phone ?? 'No phone number'}{row.lastVisit ? ` · ${row.lastVisit.slice(0, 10)}` : ''}</p>
            </div>
            {row.status === 'reviewed' ? <span className="rounded-full bg-success/15 px-3 py-1 text-caption font-bold text-success">Reviewed</span> : (
              <div className="flex items-center gap-2">
                {row.status === 'asked' && <span className="text-caption font-semibold text-text-secondary">Asked</span>}
                <button type="button" disabled={!row.phone} onClick={() => ask(row)} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#25D366] px-3 font-bold text-[#06210F] disabled:opacity-40">
                  <WhatsAppIcon className="h-4 w-4" /> {row.status === 'asked' ? 'Ask again' : 'WhatsApp'}
                </button>
              </div>
            )}
           </div>
           {row.phone && row.status !== 'new' && (
             <ReplyNote target={target} phone={row.phone} note={row.replyNote} onSaved={() => qc.invalidateQueries({ queryKey: ['admin', 'review-asks', choice] })} />
           )}
          </div>
        ))}
      </section>
    </div>
  );
}
