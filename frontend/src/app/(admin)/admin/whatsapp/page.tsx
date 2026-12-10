'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import {
  waMarkSent, waPeople, waSegments, waTurnOnOffer, waUnmarkSent,
  type WaOffer, type WaPerson,
} from '@/lib/api/adminWhatsapp';

type Filter = 'new' | 'sent' | 'all';

function waLink(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

function fill(template: string, p: WaPerson, vars: { link: string; date: string }): string {
  return template
    .replace(/\{name\}/g, p.name)
    .replace(/\{tournament\}/g, p.tournament || 'tournament')
    .replace(/\{cafe\}/g, p.cafe || 'the café')
    .replace(/\{date\}/g, vars.date)
    .replace(/\{when\}/g, p.when || 'your time')
    .replace(/\{amount\}/g, p.amount || '')
    .replace(/\{link\}/g, p.link ? vars.link.replace(/^(https?:\/\/[^/]+).*$/, '$1') + p.link : vars.link);
}

function OfferPanel({ offer, onTurnOn, busy, error }: { offer: WaOffer; onTurnOn: () => void; busy: boolean; error: boolean }) {
  const missing = offer.needed - offer.covered;
  return (
    <div className={`flex flex-col gap-2 rounded-2xl border p-4 ${offer.live && !offer.expired ? 'border-success/40 bg-success/10' : 'border-border bg-card'}`}>
      <h3 className="font-heading text-h3 font-bold text-text-primary">XQZ thank-you: {offer.percent}% off</h3>
      {!offer.live && (
        <p className="text-caption text-text-secondary">
          Not switched on yet. Messages stay locked until it is, so nobody is promised a discount that does not exist. Once on, it applies by itself when these players book at XQZ (including GTA 6 slot links). {offer.percent}% comes off XQZ&apos;s share, valid {offer.days} days from today, one booking each. Code {offer.code} is a typed backup.
        </p>
      )}
      {offer.live && !offer.expired && (
        <p className="text-caption text-text-secondary">
          Live for {offer.covered} of {offer.needed} players with an account. Ends {offer.endsText}. One booking each, at XQZ only.
          {missing > 0 ? ` ${missing} joined since: press Add them.` : ''}
        </p>
      )}
      {offer.expired && <p className="text-caption font-semibold text-error">This offer has ended. Messages are locked.</p>}
      {error && <p className="text-caption font-semibold text-error">Could not do that. Try again.</p>}
      {(!offer.live || missing > 0) && !offer.expired && (
        <button
          type="button" disabled={busy} onClick={onTurnOn}
          className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-4 font-bold text-white disabled:opacity-50 sm:w-fit"
        >
          {busy ? 'Working…' : offer.live ? 'Add them' : `Switch on ${offer.percent}% off for ${offer.needed} players`}
        </button>
      )}
    </div>
  );
}

export default function AdminWhatsappPage() {
  const qc = useQueryClient();
  const [segment, setSegment] = useState('tournament');
  const [filter, setFilter] = useState<Filter>('new');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const [draftNo, setDraftNo] = useState<string | null>(null);

  const segs = useQuery({ queryKey: ['admin', 'wa-segments'], queryFn: waSegments, staleTime: 20_000 });
  const people = useQuery({ queryKey: ['admin', 'wa-people', segment], queryFn: () => waPeople(segment), staleTime: 20_000 });

  // The wording is editable and remembered in this browser, per list.
  useEffect(() => {
    try {
      setDraft(localStorage.getItem(`wa-msg-${segment}`));
      setDraftNo(localStorage.getItem(`wa-msg-no-${segment}`));
    } catch { setDraft(null); setDraftNo(null); }
  }, [segment]);
  function saveDraft(kind: 'main' | 'no', v: string) {
    if (kind === 'main') setDraft(v); else setDraftNo(v);
    try { localStorage.setItem(kind === 'main' ? `wa-msg-${segment}` : `wa-msg-no-${segment}`, v); } catch { /* fine */ }
  }
  function resetDraft() {
    setDraft(null); setDraftNo(null);
    try { localStorage.removeItem(`wa-msg-${segment}`); localStorage.removeItem(`wa-msg-no-${segment}`); } catch { /* fine */ }
  }

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'wa-people', segment] });
    qc.invalidateQueries({ queryKey: ['admin', 'wa-segments'] });
  };
  const sent = useMutation({ mutationFn: waMarkSent, onSuccess: refresh });
  const unsent = useMutation({ mutationFn: (p: WaPerson) => waUnmarkSent(segment, p.phone as string), onSuccess: refresh });
  const offerOn = useMutation({ mutationFn: waTurnOnOffer, onSuccess: refresh });

  const data = people.data;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://khel-o.com';
  const link = data ? `${origin}${data.link}` : '';
  const offer = data?.offer;
  const locked = segment === 'tournament' && (!offer || !offer.live || offer.expired);
  const date = offer?.endsText ?? '';
  const mainText = draft ?? data?.message ?? '';
  const noText = draftNo ?? data?.noAccountMessage ?? '';

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.items ?? []).filter((p) => {
      if (filter === 'new' && p.status !== 'new') return false;
      if (filter === 'sent' && p.status !== 'sent') return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.phone ?? '').includes(q) || p.detail.toLowerCase().includes(q);
    });
  }, [data, filter, search]);

  function send(p: WaPerson) {
    if (!p.phone || locked) return;
    const tpl = !p.hasAccount && noText ? noText : mainText;
    window.open(waLink(p.phone, fill(tpl, p, { link, date })), '_blank', 'noopener,noreferrer');
    sent.mutate({ segment, phone: p.phone, userId: p.userId });
  }

  const todo = (data?.items ?? []).filter((p) => p.status === 'new' && p.phone).length;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <div>
        <h1 className="font-heading text-h2 font-bold text-text-primary">WhatsApp</h1>
        <p className="text-caption text-text-secondary">
          Pick a list, check the message, tap WhatsApp next to a name. It opens WhatsApp with the note ready, and the person is marked Messaged so nobody gets it twice.
          Asking people who played at a café for a review now lives in <Link href="/admin/reviews" className="font-bold text-primary hover:underline">Reviews</Link>, where their replies are kept too.
        </p>
      </div>

      <div role="tablist" aria-label="Lists" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {segs.data?.items.map((s) => (
          <button
            key={s.key} type="button" role="tab" aria-selected={segment === s.key}
            onClick={() => { setSegment(s.key); setFilter('new'); setSearch(''); }}
            className={`flex flex-col gap-1 rounded-2xl border p-3 text-left ${segment === s.key ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}
          >
            <span className="font-bold text-text-primary">{s.label}</span>
            <span className="text-caption text-text-secondary">{s.description}</span>
            <span className="text-caption font-semibold text-text-primary">
              {s.total} people · {s.sent} messaged{s.withoutPhone ? ` · ${s.withoutPhone} no number` : ''}
            </span>
          </button>
        ))}
        {segs.isLoading && <div className="h-24 animate-pulse rounded-2xl bg-surface" />}
      </div>

      {offer && (
        <OfferPanel offer={offer} onTurnOn={() => offerOn.mutate()} busy={offerOn.isPending} error={offerOn.isError} />
      )}

      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-heading text-h3 font-bold text-text-primary">Message</h2>
          <button type="button" onClick={resetDraft} className="text-caption font-semibold text-text-secondary underline">Reset wording</button>
        </div>
        <textarea
          aria-label="Message" rows={5} value={mainText} onChange={(e) => saveDraft('main', e.target.value)}
          className="w-full rounded-xl border border-border bg-surface p-3 text-body text-text-primary"
        />
        {data?.noAccountMessage !== null && data?.noAccountMessage !== undefined && (
          <>
            <p className="text-caption font-semibold text-text-secondary">For people with no KHEL-O account yet (a teammate their captain typed in)</p>
            <textarea
              aria-label="Message for people without an account" rows={4} value={noText} onChange={(e) => saveDraft('no', e.target.value)}
              className="w-full rounded-xl border border-border bg-surface p-3 text-body text-text-primary"
            />
          </>
        )}
        <p className="text-caption text-text-secondary">
          Filled in for each person: {'{name}'} {'{tournament}'} {'{cafe}'} {'{when}'} {'{amount}'} {'{date}'} {'{link}'}. Your edits stay in this browser.
        </p>
      </section>

      <section aria-label="People" className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          {(['new', 'sent', 'all'] as Filter[]).map((f) => (
            <button
              key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
              className={`h-9 rounded-full px-3 text-caption font-bold ${filter === f ? 'bg-primary text-white' : 'bg-surface text-text-secondary'}`}
            >
              {f === 'new' ? `To message (${todo})` : f === 'sent' ? 'Messaged' : 'Everyone'}
            </button>
          ))}
          <input
            type="search" aria-label="Search people" placeholder="Search name or number" value={search} onChange={(e) => setSearch(e.target.value)}
            className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 text-body text-text-primary"
          />
        </div>
        {locked && (
          <p className="rounded-xl bg-warning/15 p-3 text-caption font-semibold text-text-primary">
            WhatsApp buttons are locked until the {offer?.percent ?? 10}% off is switched on above.
          </p>
        )}
        {data && data.withoutPhone > 0 && (
          <p className="text-caption text-text-secondary">{data.withoutPhone} in this list have no phone number and cannot be messaged.</p>
        )}
        {people.isLoading && <div className="h-16 animate-pulse rounded-xl bg-surface" />}
        {people.isError && <p className="text-body text-error">Could not load this list. Refresh to try again.</p>}
        {data && rows.length === 0 && <p className="text-body text-text-secondary">Nobody here.</p>}
        <div className="flex max-h-[560px] flex-col gap-2 overflow-auto">
          {rows.map((p) => (
            <div key={p.key} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3">
              <div className="min-w-0">
                <p className="truncate font-bold text-text-primary">
                  {p.name}
                  {!p.hasAccount && <span className="ml-2 rounded-full bg-warning/20 px-2 py-0.5 text-caption font-semibold text-text-primary">No account</span>}
                </p>
                <p className="truncate text-caption text-text-secondary">{p.phone ?? 'No phone number'} · {p.detail}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {p.status === 'sent' && (
                  <button type="button" onClick={() => p.phone && unsent.mutate(p)} className="text-caption font-semibold text-text-secondary underline">
                    Messaged · undo
                  </button>
                )}
                <button
                  type="button" disabled={!p.phone || locked} onClick={() => send(p)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#25D366] px-3 font-bold text-[#06210F] disabled:opacity-40"
                >
                  <WhatsAppIcon className="h-4 w-4" /> {p.status === 'sent' ? 'Again' : 'WhatsApp'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
