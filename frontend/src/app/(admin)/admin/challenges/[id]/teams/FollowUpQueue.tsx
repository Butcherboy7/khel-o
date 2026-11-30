'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, Download, Mail, MessageCircle, Phone } from 'lucide-react';
import { adminFollowUps, markFollowUpContacted, type FollowUp } from '@/lib/api/teamChallenges';

const digits = (p: string) => p.replace(/\D/g, '').replace(/^0+/, '');
const waNumber = (p: string) => (digits(p).length === 10 ? '91' + digits(p) : digits(p));
const first = (name: string) => (name || 'there').trim().split(/\s+/)[0];

type Stage = 'pay' | 'details' | 'tap';
const stageOf = (step: string): Stage => (step.startsWith('Opened payment') || step.startsWith('Started paying') ? 'pay' : step.startsWith('Filled') ? 'details' : 'tap');
const STAGE_LABEL: Record<Stage, string> = { pay: 'Opened payment', details: 'Filled details', tap: 'Tapped Sign up' };

/** The message that opens in WhatsApp. Plain words, one clear next step, the sign-up close time. */
export function followUpMessage(r: FollowUp, link: string, closes: string): string {
  const lead = `Hi ${first(r.name)}, this is KHEL-O.`;
  const what = stageOf(r.step) === 'pay'
    ? 'You started signing up for the Valorant 5v5 Challenge at XQZ (Sat 5 Dec) but the payment did not finish.'
    : stageOf(r.step) === 'details'
      ? 'You filled in your details for the Valorant 5v5 Challenge at XQZ (Sat 5 Dec) but did not finish signing up.'
      : 'You looked at signing up for the Valorant 5v5 Challenge at XQZ (Sat 5 Dec) but did not finish.';
  return `${lead} ${what} Did something go wrong, or do you have a question? Your whole team plays at the café on the day and we provide the gaming PCs. Sign-ups close ${closes}. ${link}`;
}

const mask = (p: string | null) => (p ? `+•• ••••• ${digits(p).slice(-4)}` : 'No number');
const csvOf = (rows: FollowUp[]) => {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return ['Name,Phone,Email,Last step,When,Amount,Messaged', ...rows.map((r) => [r.name, r.phone, r.email, r.step, r.at, r.amount, r.contactedAt].map(q).join(','))].join('\n');
};

/**
 * People who tapped Sign up or started paying but have not registered. This card is the first thing on the desk:
 * who to chase, one tap each. The message opens in WhatsApp already written; the person is marked as messaged
 * so nobody is chased twice.
 */
export function FollowUps({ id, link, closes }: { id: string; link: string; closes: string }) {
  const [rows, setRows] = useState<FollowUp[] | null>(null);
  const [anon, setAnon] = useState(0);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'todo' | Stage | 'all'>('todo');
  useEffect(() => {
    adminFollowUps(id).then((d) => { setRows(d.people); setAnon(d.tappedWithoutAccount); }).catch(() => setFailed(true));
  }, [id]);

  const mark = (r: FollowUp, channel: 'whatsapp' | 'call' | 'email', undo = false) => {
    setRows((cur) => (cur ?? []).map((x) => (x.userId === r.userId ? { ...x, contactedAt: undo ? null : new Date().toISOString(), contactedBy: undo ? null : channel } : x)));
    void markFollowUpContacted(id, r.userId, channel, undo).catch(() => { /* the tap still opened the app; it can be marked again */ });
  };

  const todo = useMemo(() => (rows ?? []).filter((r) => !r.contactedAt), [rows]);
  const shown = useMemo(() => {
    const all = rows ?? [];
    const list = filter === 'todo' ? todo : filter === 'all' ? all : all.filter((r) => stageOf(r.step) === filter);
    return [...list].sort((a, b) => Number(!!a.contactedAt) - Number(!!b.contactedAt) || (a.at < b.at ? 1 : -1));
  }, [rows, todo, filter]);
  const count = (s: Stage) => todo.filter((r) => stageOf(r.step) === s).length;
  const next = todo.find((r) => r.phone);

  const download = () => {
    const url = URL.createObjectURL(new Blob([csvOf(rows ?? [])], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'signup-follow-ups.csv'; a.click();
    URL.revokeObjectURL(url);
  };
  const openWa = (r: FollowUp) => {
    mark(r, 'whatsapp');
    window.open(`https://wa.me/${waNumber(r.phone as string)}?text=${encodeURIComponent(followUpMessage(r, link, closes))}`, '_blank', 'noopener,noreferrer');
  };

  if (failed) return <section className="mt-4 rounded-2xl border border-border bg-card p-4"><p className="text-body-sm text-error">Couldn’t load the people to follow up. Refresh to try again.</p></section>;
  if (!rows) return null;
  const total = rows.length;
  if (total === 0 && anon === 0) return null;

  return (
    <section className={`mt-4 rounded-2xl border p-4 ${todo.length ? 'border-primary/50 bg-primary/5' : 'border-border bg-card'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-body font-bold text-text-primary">
          {todo.length ? `${todo.length} ${todo.length === 1 ? 'person' : 'people'} didn’t finish signing up` : total ? `All ${total} messaged` : 'Nobody with an account to follow up'}
        </h2>
        {total > 0 && (
          <button type="button" onClick={download} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-caption font-semibold text-text-primary hover:bg-surface">
            <Download className="h-4 w-4" aria-hidden /> CSV
          </button>
        )}
      </div>
      {todo.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(['pay', 'details', 'tap'] as Stage[]).map((s) => <span key={s} className="rounded-full border border-border bg-card px-2.5 py-0.5 text-caption font-semibold text-text-primary">{count(s)} {STAGE_LABEL[s].toLowerCase()}</span>)}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {next && <button type="button" onClick={() => { setOpen(true); openWa(next); }} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-success px-4 text-body-sm font-bold text-white"><MessageCircle className="h-4 w-4" aria-hidden /> Message next: {first(next.name)}</button>}
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border bg-card px-3 text-body-sm font-semibold text-text-primary">
          {open ? 'Hide the list' : 'See the list'} <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden />
        </button>
      </div>
      {anon > 0 && <p className="mt-2 text-caption text-text-secondary">{anon} more tapped Sign up without an account, so there’s no way to reach them.</p>}

      {open && (
        <div className="mt-3">
          <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Filter people">
            {([['todo', `Not messaged ${todo.length}`], ['pay', 'Opened payment'], ['details', 'Filled details'], ['tap', 'Tapped'], ['all', `All ${total}`]] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
                className={`min-h-[36px] whitespace-nowrap rounded-full border px-3 text-caption font-semibold ${filter === k ? 'border-text-primary bg-text-primary text-background' : 'border-border bg-card text-text-secondary'}`}>{label}</button>
            ))}
          </div>
          <ul className="mt-2 flex flex-col gap-2">
            {shown.length === 0 && <li className="text-body-sm text-text-secondary">Nobody here.</li>}
            {shown.map((r) => (
              <li key={r.userId} className={`rounded-xl bg-surface p-3 ${r.contactedAt ? 'opacity-60' : ''}`}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-body font-semibold text-text-primary">{r.name}</p>
                    <p className="text-caption text-text-secondary">
                      {r.step}{r.amount ? ` · Rs ${r.amount}` : ''} · {new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    </p>
                    <p className="text-caption text-text-secondary">{mask(r.phone)}</p>
                  </div>
                  {r.contactedAt && <span className="inline-flex items-center gap-1 text-caption font-semibold text-success"><Check className="h-3.5 w-3.5" aria-hidden /> Messaged {new Date(r.contactedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {r.phone && (
                    <>
                      <button type="button" onClick={() => openWa(r)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-success/15 px-2.5 text-caption font-semibold text-success"><MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp</button>
                      <a href={`tel:${r.phone}`} onClick={() => mark(r, 'call')} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-caption font-semibold text-text-primary"><Phone className="h-4 w-4" aria-hidden /> Call</a>
                    </>
                  )}
                  <a href={`mailto:${r.email}?subject=${encodeURIComponent('Your Valorant 5v5 Challenge sign-up')}&body=${encodeURIComponent(followUpMessage(r, link, closes))}`} onClick={() => mark(r, 'email')} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-caption font-semibold text-text-primary"><Mail className="h-4 w-4" aria-hidden /> Email</a>
                  {r.contactedAt && <button type="button" onClick={() => mark(r, 'whatsapp', true)} className="h-9 px-2 text-caption font-semibold text-text-secondary underline">Undo</button>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
