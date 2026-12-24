'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BellOff, BellRing, ChevronDown, ChevronRight, Handshake, MessageCircle, Phone, Send } from 'lucide-react';
import { askOwner, getJoining, handToIntern, messageOwner, nudgeIntern, nudgeOwner, saveInternPhone, type InternPerson, type JoinCard, type JoinGroup } from '@/lib/api/acquisition';
import { setOwnerIntroStatus } from '@/lib/api/ownerIntros';
import type { ApiError } from '@/lib/api/errors';
import { waNumber } from '@/components/acquisition/CallPanel';
import { LinkOpened, openedText } from '@/components/acquisition/LinkOpened';
import { SendNewForm } from '@/components/admin/SendNewForm';
import { Skeleton, btnPrimary, btnSoft, inputCls, useToast } from '@/components/acquisition/bits';
import { ago } from '@/lib/acquisition/words';
import { JOIN_GROUPS, around, inOrder } from '@/lib/acquisition/joinOrder';
import { StepBar } from '@/components/admin/StepBar';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { cn } from '@/lib/cn';

const waUrl = (phone: string | null, text: string) => `https://wa.me/${phone ? waNumber(phone) : ''}?text=${encodeURIComponent(text)}`;
const hi = (c: JoinCard) => `Hi${c.ownerName ? ` ${c.ownerName.split(' ')[0]}` : ''}! This is KHEL-O.`;
const list = (items: string[]) => items.map((m, i) => `${i + 1}. ${m}`).join('\n');
/** How the owner switches notifications on: one page has both the app and the alerts switch. */
const alertsText = (c: JoinCard) => `${hi(c)} So you never miss a booking at ${c.name}: open https://khel-o.com/profile, sign in, tap Add KHEL-O to your home screen, then switch Notifications on.`;

/** A shared login ("KHELO Intern") has no first name to use. */
const shared = (name: string) => /^khel/i.test(name);
const first = (name: string) => (shared(name) ? 'your intern' : name.split(' ')[0]);
const hey = (name: string) => (shared(name) ? 'Hi!' : `Hi ${first(name)}!`);
const SITE = typeof window === 'undefined' ? 'https://khel-o.com' : window.location.origin;
/** One café in a message to the intern: what to ask, who the owner is, and a link that messages the owner in one tap. */
function internLines(c: JoinCard, items: string[]): string {
  const what = items.length ? `Ask the owner for:\n${list(items)}` : c.group === 'send_form' ? 'They said yes. Send them the form.' : 'They haven’t finished the form. Remind them.';
  const owner = [c.ownerName, c.phone].filter(Boolean).join(', ');
  const tap = c.kind === 'form' ? `${SITE}/intern/owners#${c.id}` : c.phone ? waUrl(c.phone, applicationText(c, items)) : '';
  return `*${c.name}*${c.area ? ` (${c.area})` : ''}\n${what}${owner ? `\nOwner: ${owner}` : ''}${tap ? `\nTap to message them: ${tap}` : ''}`;
}
const applicationText = (c: JoinCard, items: string[]) => `${hi(c)} Thank you for applying with ${c.name}. To put you on KHEL-O we still need:\n${list(items)}\n\nYou can reply here with these.`;

/** WhatsApp has to open on the tap itself, or the phone blocks it: open first, fill the message in after. */
async function openWhatsApp(phone: string | null, make: () => Promise<string>) {
  const w = window.open('', '_blank');
  try {
    const url = waUrl(phone, await make());
    if (w) w.location.href = url; else window.location.href = url;
  } catch (e) { w?.close(); throw e; }
}

function OwnerChip({ c }: { c: JoinCard }) {
  if (c.group === 'intro') return null;
  const [Icon, text, tone] = c.alertsOn ? [BellRing, 'Notifications on', 'bg-emerald-100 text-emerald-900'] as const
    : c.signedIn ? [BellOff, 'Notifications off', 'bg-amber-100 text-amber-900'] as const
      : [BellOff, 'Owner not signed in yet', 'bg-surface text-text-secondary'] as const;
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-caption font-semibold', tone)}><Icon className="h-3.5 w-3.5" aria-hidden />{text}</span>;
}

/** `sheet`: inside the phone's pop-up, which already shows the name; shorter, with the buttons always in reach. */
function Card({ c, helper, onDone, toast, sheet = false }: { sheet?: boolean; c: JoinCard; helper: InternPerson | null; onDone: () => void; toast: (t: string, tone?: 'ok' | 'bad') => void }) {
  const all = [...c.must, ...c.nice];
  const canAsk = c.group === 'check' && c.kind === 'form';
  const canType = canAsk || (c.group === 'fixing' && c.kind === 'form');
  const [note, setNote] = useState('');
  const [typing, setTyping] = useState(!sheet);
  const own = note.trim();
  const [off, setOff] = useState<string[]>([]);
  const picked = canAsk ? all.filter((m) => !off.includes(m)) : [];
  const asking = own ? [...picked, own] : picked;
  const nothing = canAsk && !asking.length;
  const bad = (e: unknown) => toast((e as ApiError)?.message || 'That didn’t work. Try again.', 'bad');

  const send = useMutation({ mutationFn: () => openWhatsApp(c.phone, async () => (await messageOwner(c.cafeId!)).message), onSuccess: () => { toast('WhatsApp opened with the form link. Tap send there.'); onDone(); }, onError: bad });
  const ask = useMutation({
    mutationFn: async () => {
      let pushed = false;
      await openWhatsApp(c.phone, async () => {
        if (c.kind === 'application') return applicationText(c, asking);
        const r = await askOwner(c.cafeId!, picked, false, own);
        pushed = r.pushed;
        return r.message;
      });
      return pushed;
    },
    onSuccess: (pushed) => { setNote(''); toast(pushed ? 'Asked. They got a notification, and WhatsApp is ready to send.' : 'WhatsApp is ready. Tap send there.'); onDone(); },
    onError: bad,
  });
  // The founder sends the list to the intern's WhatsApp; the link inside opens the owner's chat for them.
  const toIntern = useMutation({
    mutationFn: () => openWhatsApp(helper!.phone, async () => {
      if (c.kind === 'form' && !c.internId) await handToIntern(c.cafeId!, helper!.id);      // so it is on their Owners list too
      if (asking.length && c.kind === 'form') await askOwner(c.cafeId!, picked, true, own);
      else if (c.kind === 'form') void nudgeIntern(c.cafeId!).catch(() => {});
      return `${hey(helper!.name)} Please do this today:\n\n${internLines(c, canAsk ? asking : [...c.must, ...asking])}`;
    }),
    onSuccess: () => { setNote(''); toast('WhatsApp is ready. Tap send there.'); onDone(); }, onError: bad,
  });
  const nudge = useMutation({ mutationFn: () => nudgeOwner(c.cafeId!), onSuccess: (r) => toast(r.sent ? 'Notification sent to the owner.' : 'Already reminded today.'), onError: bad });
  const called = useMutation({ mutationFn: () => setOwnerIntroStatus(c.intro!.id, 'contacted'), onSuccess: () => { toast('Done. Moved off your list.'); onDone(); }, onError: bad });

  const canNudge = (c.group === 'waiting' || c.group === 'fixing') && c.alertsOn;
  return (
    <div className={cn('flex flex-col gap-3', !sheet && 'rounded-2xl border border-border bg-card p-5')} data-testid={sheet ? 'join-sheet' : 'join-detail'}>
      {!sheet && <div>
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 text-h2 text-text-primary">{c.name}</h2>
          {c.since && <span className="flex-none pt-1 text-caption text-text-secondary">{ago(c.since)}</span>}
        </div>
        <p className="text-caption text-text-secondary">{[c.area, c.city, c.ownerName && `Owner: ${c.ownerName}`, c.intern && `Intern: ${c.intern}`].filter(Boolean).join(' · ')}</p>
      </div>}
      <p className="text-body text-text-primary">{c.text}</p>

      {c.changes && (
        <div className="rounded-xl border border-border px-3 py-2" data-testid="changes">
          <p className="text-caption font-semibold text-text-primary">You asked for: {(c.asked ?? []).join('; ')}</p>
          {(c.replies ?? []).map((r) => <p key={r.ask} className="mt-1 break-words text-body text-text-primary"><b>{r.ask}:</b> they said “{r.reply}”</p>)}
          {c.changes.length === 0 ? (c.replies ?? []).length > 0 ? <p className="text-body text-text-secondary">They changed nothing else.</p> : <p className="text-body font-semibold text-error">They sent it again without changing anything.</p> : (
            <ul className="mt-1 divide-y divide-border">{c.changes.map((x, i) => (
              <li key={i} className="py-1.5 text-body"><span className="block text-caption font-semibold text-text-secondary">{x.what}</span>
                {x.before && <span className="block break-words text-text-secondary line-through">{x.before}</span>}
                <span className="block break-words font-semibold text-text-primary">{x.after ?? 'Removed'}</span></li>
            ))}</ul>
          )}
        </div>
      )}
      {c.setups && c.setups.lines.length > 0 && (
        <div className="rounded-xl bg-surface px-3 py-2">
          <p className="text-caption font-semibold text-text-primary">{c.setups.total} {c.setups.total === 1 ? 'setup' : 'setups'} in total{c.setups.unsure ? ', if the racing simulators are separate' : ''}</p>
          {sheet ? <p className="text-body text-text-primary">{c.setups.lines.join(', ')}</p> : <ul className="text-body text-text-primary">{c.setups.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
        </div>
      )}
      {c.group === 'check' && c.kind === 'application' && all.length > 0 && <div className="rounded-xl bg-amber-50 px-3 py-2"><p className="text-caption font-semibold text-amber-900">Missing. The new form asks for these:</p><ul className="mt-1 list-disc pl-5 text-body text-text-primary">{all.map((m) => <li key={m}>{m}</li>)}</ul></div>}
      {c.group === 'check' && all.length === 0 && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-body font-semibold text-emerald-900">Nothing is missing.</p>}
      {c.group !== 'check' && c.kind !== 'application' && c.must.length > 0 && (
        <div className="rounded-xl bg-surface px-3 py-2"><p className="text-caption font-semibold text-text-primary">Still needed</p><ul className="mt-1 list-disc pl-5 text-body text-text-primary">{c.must.map((m) => <li key={m}>{m}</li>)}</ul></div>
      )}
      {canAsk && all.length > 0 && (
        <fieldset className="rounded-xl bg-amber-50 px-3 py-2">
          <legend className="sr-only">What is missing</legend>
          <p className="text-caption font-semibold text-amber-900" aria-hidden>Missing: tick what to ask for</p>
          {all.map((m) => (
            <label key={m} className="flex min-h-10 cursor-pointer items-center gap-2.5 text-body text-text-primary">
              <input type="checkbox" className="h-5 w-5 flex-none accent-primary" checked={!off.includes(m)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== m) : [...off, m])} />
              <span className="min-w-0 flex-1">{m}</span>
              {c.must.includes(m) && !c.canPublish && <span className="flex-none rounded-full bg-error/10 px-2 py-0.5 text-[11px] font-bold text-error">Must have</span>}
            </label>
          ))}
        </fieldset>
      )}

      {canType && !typing && <button type="button" onClick={() => setTyping(true)} className="min-h-11 self-start text-body font-semibold text-primary-dark underline">Ask for something else</button>}
      {canType && typing && (
        <label className="block text-caption font-semibold text-text-primary">Or type what you want asked
          <textarea autoFocus={sheet} value={note} onChange={(e) => setNote(e.target.value)} maxLength={400} rows={2} className={cn(inputCls, 'mt-1 h-auto min-h-16 py-2 text-body font-normal')} placeholder="e.g. How many PCs, PS5s and PS4s in total?" />
          {own && c.kind === 'form' && <span className="mt-1 block font-normal text-text-secondary">It shows first on the owner’s form{c.intern ? ` and on ${shared(c.intern) ? 'your intern' : c.intern.split(' ')[0]}’s Today page` : ''}, whichever WhatsApp button you tap.</span>}
        </label>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <LinkOpened opens={c.opens} />
        <OwnerChip c={c} />
        {c.signedIn && !c.alertsOn && <a href={waUrl(c.phone, alertsText(c))} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center text-caption font-semibold text-primary-dark underline">Ask them to turn it on</a>}
        {sheet && canNudge && <button type="button" disabled={nudge.isPending} onClick={() => nudge.mutate()} className="inline-flex min-h-10 items-center text-caption font-semibold text-primary-dark underline">Send a notification</button>}
        {c.intro && c.group !== 'intro' && <span className="inline-flex items-center gap-1 text-caption text-text-secondary"><Handshake className="h-3.5 w-3.5" aria-hidden /> A player also shared {c.intro.ownerName}’s number</span>}
      </div>

      {(c.group === 'fixing' || c.group === 'waiting') && c.kind === 'form' && (
        <p className={cn('text-caption font-semibold', c.messagedAt ? 'text-success' : 'text-error')}>{c.messagedAt ? `${c.messagedBy ?? 'Someone'} messaged the owner ${ago(c.messagedAt)}.` : 'Nobody has messaged the owner about this yet.'}</p>
      )}

      <div className={cn('mt-auto flex flex-wrap gap-2', sheet && 'sticky -bottom-5 -mx-6 -mb-5 border-t border-border bg-card px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3')}>
        {c.group === 'check' && <Link href={c.href} className={cn(btnPrimary, 'flex-1 whitespace-nowrap')}>See details and approve</Link>}
        {c.group === 'go_live' && <Link href={c.href} className={cn(btnPrimary, 'flex-1')}>Open and go live</Link>}
        {c.kind === 'application' && <SendNewForm cafeId={c.cafeId!} name={c.name} main={c.group !== 'check'} className="flex-1" toast={toast} onDone={onDone} />}
        {canAsk && <button type="button" disabled={nothing || ask.isPending} onClick={() => ask.mutate()} className={cn(btnSoft, 'flex-1 whitespace-nowrap', sheet && 'order-2')}><MessageCircle className="h-4 w-4" aria-hidden /> Ask the owner</button>}
        {helper && (canAsk || ['fixing', 'send_form', 'waiting'].includes(c.group)) && <button type="button" disabled={toIntern.isPending || nothing} onClick={() => toIntern.mutate()} className={cn(['fixing', 'send_form'].includes(c.group) ? btnPrimary : btnSoft, 'order-first w-full whitespace-nowrap', c.group === 'check' && (sheet ? 'order-3 w-auto flex-1' : 'order-none'))}><Send className="h-4 w-4" aria-hidden /> {canAsk ? (sheet ? `Ask ${first(helper.name)}` : `Send this list to ${first(helper.name)}`) : `Send to ${first(helper.name)} on WhatsApp`}</button>}
        {c.group === 'send_form' && <button type="button" disabled={send.isPending} onClick={() => send.mutate()} className={cn(helper ? btnSoft : btnPrimary, 'flex-1')}><MessageCircle className="h-4 w-4" aria-hidden /> Send the form myself</button>}
        {(c.group === 'waiting' || c.group === 'fixing') && c.kind === 'form' && <button type="button" disabled={send.isPending || ask.isPending} onClick={() => (own ? ask.mutate() : send.mutate())} className={cn(btnSoft, 'flex-1')}><MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp the owner</button>}
        {!sheet && canNudge && <button type="button" disabled={nudge.isPending} onClick={() => nudge.mutate()} className={cn(btnSoft, 'flex-1')}><Send className="h-4 w-4" aria-hidden /> Send notification</button>}
        {c.group === 'intro' && <button type="button" disabled={called.isPending} onClick={() => called.mutate()} className={cn(btnSoft, 'flex-1')}>I’ve called them</button>}
        {c.phone && <a href={`tel:${c.phone}`} aria-label={`Call ${c.name}`} className={cn(c.group === 'intro' ? btnPrimary : btnSoft, c.group === 'intro' ? 'order-first flex-1' : 'px-3')}><Phone className="h-4 w-4" aria-hidden />{c.group === 'intro' && ' Call'}</a>}
        {['send_form', 'waiting', 'fixing'].includes(c.group) && <Link href={c.href} className={cn(btnSoft, 'px-3')}>Open</Link>}
      </div>
    </div>
  );
}

/** PC: every café down the left, the one you picked on the right. Up and down arrows move through them. */
function DeskList({ cards, openId, onOpen }: { cards: JoinCard[]; openId: string; onOpen: (id: string) => void }) {
  const box = useRef<HTMLElement>(null);
  // Only the list scrolls to keep the picked café in view, never the page.
  useEffect(() => {
    const b = box.current, r = b?.querySelector<HTMLElement>('[aria-current=true]');
    if (!b || !r) return;
    const top = r.getBoundingClientRect().top - b.getBoundingClientRect().top;
    if (top < 40) b.scrollTop += top - 40;
    else if (top + r.offsetHeight > b.clientHeight) b.scrollTop += top + r.offsetHeight - b.clientHeight;
  }, [openId]);
  return (
    <nav ref={box} aria-label="Cafés joining" className="sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-border bg-card" data-testid="desk-list">
      {JOIN_GROUPS.map((g) => ({ ...g, items: cards.filter((c) => c.group === g.key) })).filter((g) => g.items.length).map((g) => (
        <section key={g.key} aria-labelledby={`g-${g.key}`}>
          <h2 id={`g-${g.key}`} title={g.hint} className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-surface px-4 py-2 text-caption font-bold text-text-primary">{g.title}<span className="rounded-full bg-card px-2 font-data">{g.items.length}</span></h2>
          <ul>{g.items.map((c) => (
            <li key={c.id}>
              <button type="button" aria-current={c.id === openId ? 'true' : undefined} onClick={() => onOpen(c.id)} data-testid="desk-row"
                className={cn('flex min-h-14 w-full flex-col justify-center border-b border-l-4 border-b-border px-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary', c.id === openId ? 'border-l-primary bg-primary/5' : 'border-l-transparent hover:bg-surface')}>
                <span className="w-full truncate text-body font-semibold text-text-primary">{c.name}</span>
                <span className="w-full truncate text-caption text-text-secondary">{rowLine(c)}</span>
              </button>
            </li>
          ))}</ul>
        </section>
      ))}
    </nav>
  );
}

const FIRST = 6;
/** One line that says why a café is on the list. */
function rowLine(c: JoinCard): string {
  const n = c.must.length + c.nice.length;
  if (c.changes) return 'Sent back. See what changed.';
  if (c.group === 'check') return n ? `${n} missing` : 'Nothing missing';
  if (c.kind === 'application') return 'Old sign-up. Send the new form.';
  const o = openedText(c.opens);
  if (o && (c.group === 'fixing' || c.group === 'waiting')) return [c.group === 'fixing' && `${c.must.length} left`, o.text].filter(Boolean).join(' · ');
  if (c.group === 'fixing') return `${c.must.length} left · ${c.messagedAt ? `messaged ${ago(c.messagedAt)}` : 'not messaged yet'}`;
  if (c.group === 'waiting') return c.messagedAt ? `Messaged ${ago(c.messagedAt)}` : 'Not messaged yet';
  return [c.area, c.city].filter(Boolean).join(', ');
}

/** Phones: groups fold, one open at a time; each café is one row that opens in a pop-up. */
function PhoneList({ cards, onOpen }: { cards: JoinCard[]; onOpen: (id: string) => void }) {
  const groups = JOIN_GROUPS.map((g) => ({ ...g, items: cards.filter((c) => c.group === g.key) })).filter((g) => g.items.length);
  const [open, setOpen] = useState<JoinGroup | null>(groups[0]?.key ?? null);
  const [all, setAll] = useState(false);
  return (
    <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card lg:hidden" data-testid="phone-list">
      {groups.map((g) => {
        const on = open === g.key;
        return (
          <section key={g.key}>
            <h2>
              <button type="button" aria-expanded={on} onClick={() => { setOpen(on ? null : g.key); setAll(false); }} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left">
                <span className="min-w-0 flex-1 text-h3 text-text-primary">{g.title}</span>
                <span className="flex-none rounded-full bg-surface px-2.5 py-0.5 text-caption font-bold text-text-primary">{g.items.length}</span>
                <ChevronDown className={cn('h-5 w-5 flex-none text-text-secondary transition-transform motion-reduce:transition-none', on && 'rotate-180')} aria-hidden />
              </button>
            </h2>
            {on && (
              <ul className="divide-y divide-border border-t border-border bg-surface/60">
                {(all ? g.items : g.items.slice(0, FIRST)).map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => onOpen(c.id)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left active:bg-surface" data-testid="join-row">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body font-semibold text-text-primary">{c.name}</span>
                        <span className="block truncate text-caption text-text-secondary">{rowLine(c)}</span>
                      </span>
                      <ChevronRight className="h-5 w-5 flex-none text-text-secondary" aria-hidden />
                    </button>
                  </li>
                ))}
                {!all && g.items.length > FIRST && <li><button type="button" onClick={() => setAll(true)} className="min-h-12 w-full px-4 text-body font-semibold text-primary-dark">Show all {g.items.length}</button></li>}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** The whole list for one intern in one WhatsApp message, and their number if we don't have it. */
function InternBox({ p, cards, onDone, toast }: { p: InternPerson; cards: JoinCard[]; onDone: () => void; toast: (t: string, tone?: 'ok' | 'bad') => void }) {
  const [phone, setPhone] = useState('');
  const save = useMutation({ mutationFn: () => saveInternPhone(p.id, phone), onSuccess: () => { toast('Saved'); onDone(); }, onError: (e) => toast((e as unknown as ApiError).message, 'bad') });
  const jobs = cards.filter((c) => c.internId === p.id && ['fixing', 'send_form', 'waiting'].includes(c.group) && !c.messagedAt);
  const text = `${hey(p.name)} ${jobs.length} café owner${jobs.length === 1 ? '' : 's'} to message today. This page messages them in one tap each: ${SITE}/intern/owners\n\n${jobs.map((c, i) => `${i + 1}. *${c.name}*: ${c.must.length ? c.must.join(', ') : c.group === 'send_form' ? 'send the form' : 'remind them to finish the form'}`).join('\n')}\n\nPlease finish these today and tell me when done.`;
  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-label={`${p.name}'s list`} data-testid="intern-box">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-h3 text-text-primary">{jobs.length ? `${p.name} has ${jobs.length} owner${jobs.length === 1 ? '' : 's'} to message` : `${p.name} has messaged everyone`}</h2>
          <p className="text-caption text-text-secondary">{p.alertsOn ? 'Notifications on: they also get told on their phone.' : 'Their notifications are off, so WhatsApp is the only way they hear about it.'}</p>
        </div>
        {jobs.length > 0 && <a href={waUrl(p.phone, text)} target="_blank" rel="noopener noreferrer" className={cn(btnPrimary, 'w-full sm:w-auto')}><MessageCircle className="h-4 w-4" aria-hidden /> Send {first(p.name)} the list</a>}
      </div>
      {!p.phone && (
        <form className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <label className="min-w-0 flex-1 basis-52 text-caption font-semibold text-text-primary">WhatsApp number of {first(p.name)} (asked only once)<input type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} className={cn(inputCls, 'mt-1')} placeholder="10-digit number" /></label>
          <button type="submit" disabled={phone.replace(/\D/g, '').length < 10 || save.isPending} className={btnSoft}>Save</button>
        </form>
      )}
    </section>
  );
}

/** Every café on its way in. `brief`: a short list for the admin home, linking to the full page. */
export function CafesJoining({ brief = false }: { brief?: boolean }) {
  const qc = useQueryClient();
  const { toast, node } = useToast();
  const q = useQuery({ queryKey: ['acq', 'joining'], queryFn: getJoining, staleTime: 15_000, refetchInterval: 60_000 });
  const [openId, setOpenId] = useState<string | null>(null);
  const all = q.data?.cards;
  const [pc, setPc] = useState(false);
  // The order when they started, kept while they work so Next never jumps around.
  const route = useRef<string[]>([]);
  if (all && !route.current.length) route.current = inOrder(all).map((c) => c.id);
  const go = (id: string | null) => {
    setOpenId(id);
    window.history.replaceState(window.history.state, '', id ? `#${id}` : window.location.pathname);      // Back from a café's page returns to the same one
  };
  useEffect(() => {
    const m = window.matchMedia('(min-width: 1024px)');
    const set = () => setPc(m.matches);
    set();
    m.addEventListener('change', set);
    return () => m.removeEventListener('change', set);
  }, []);
  // A link to one café (/admin/joining#<id>) opens it straight away.
  const loaded = !!all;
  useEffect(() => { if (!brief && loaded && window.location.hash) setOpenId(window.location.hash.slice(1)); }, [brief, loaded]);
  // Finished with one and it left the list: carry on with the next, don't drop them back at the top.
  const gone = !!all && !!openId && !all.some((c) => c.id === openId);
  const left = gone ? around(all, route.current, openId) : null;
  const after = left?.next?.id ?? left?.prev?.id ?? null;
  useEffect(() => { if (gone && !brief) setOpenId(after); }, [gone, after, brief]);
  const now = all?.find((c) => c.id === openId) ?? (pc && all ? inOrder(all)[0] ?? null : null);
  const at = now && all ? around(all, route.current, now.id) : null;
  useEffect(() => {
    if (brief || !pc) return;
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role=dialog]') || (e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]')) return;
      const to = e.key === 'ArrowDown' ? at?.next : e.key === 'ArrowUp' ? at?.prev : null;
      if (to) { e.preventDefault(); go(to.id); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const done = () => { void qc.invalidateQueries({ queryKey: ['acq'] }); void qc.invalidateQueries({ queryKey: ['admin', 'badges'] }); void qc.invalidateQueries({ queryKey: ['admin', 'inbox'] }); };
  if (q.isError) return <p className="rounded-2xl border border-border bg-card px-4 py-3 text-body text-text-primary">Couldn’t load the cafés. <button type="button" className="font-semibold text-primary-dark underline" onClick={() => void q.refetch()}>Try again</button></p>;
  if (!q.data) return <Skeleton className="h-40" />;
  const { cards, needYou, interns } = q.data;
  const working = interns.filter((p) => cards.some((c) => c.internId === p.id));
  // A café nobody looks after (an old application) goes to the one intern we have, if there is just one.
  const helperOf = (c: JoinCard) => c.kind === 'application' ? null : interns.find((p) => p.id === c.internId) ?? (!c.internId && working.length === 1 ? working[0] : null);

  if (brief) {
    const mine = cards.filter((c) => !['waiting', 'fixing'].includes(c.group));
    return (
      <section className="flex flex-col gap-2" aria-labelledby="joining-title">
        <h2 id="joining-title" className="font-heading text-h3 text-text-primary">Cafés joining</h2>
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {mine.length === 0 && <li className="px-4 py-3.5 text-body text-text-secondary">No café needs you right now.</li>}
          {mine.slice(0, 4).map((c) => {
            const missing = c.must.length + c.nice.length;
            return (
              <li key={c.id}>
                <Link href={`/admin/joining#${c.id}`} className="flex min-h-[56px] items-center gap-3 px-4 py-2.5 hover:bg-surface">
                  <span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold text-text-primary">{c.name}</span><span className="block text-caption text-text-secondary">{JOIN_GROUPS.find((g) => g.key === c.group)!.title}{c.group === 'check' ? ` · ${missing ? `${missing} missing` : 'nothing missing'}` : ''}</span></span>
                  <ArrowRight className="h-4 w-4 flex-none text-text-tertiary" aria-hidden />
                </Link>
              </li>
            );
          })}
          <li><Link href="/admin/joining" className="flex min-h-12 items-center px-4 text-body font-semibold text-primary-dark hover:bg-surface">{needYou > 4 ? `See all ${needYou}` : 'Open cafés joining'}</Link></li>
        </ul>
      </section>
    );
  }

  const opened = pc ? null : now;
  return (
    <div className="flex flex-col gap-4">
      {cards.length > 0 && <PhoneList cards={cards} onOpen={go} />}
      {pc && now && at && (
        <div className="grid grid-cols-[minmax(240px,320px)_minmax(0,1fr)] items-start gap-5">
          <DeskList cards={cards} openId={now.id} onOpen={go} />
          <div className="flex flex-col gap-3">
            <StepBar title={at.title} place={at.place} prev={at.prev} next={at.next} onGo={go} />
            <Card key={now.id} c={now} helper={helperOf(now)} onDone={done} toast={toast} />
            <p className="text-caption text-text-secondary">Tip: the up and down arrow keys move through the cafés.</p>
          </div>
        </div>
      )}
      <BottomSheet isOpen={!!opened} onClose={() => go(null)} title={opened?.name} description={opened ? [opened.area, opened.city, opened.ownerName && `Owner: ${opened.ownerName}`].filter(Boolean).join(' · ') || undefined : undefined}>
        {opened && at && <StepBar className="-mt-2 mb-3" title={at.title} place={at.place} prev={at.prev} next={at.next} onGo={go} />}
        {opened && <Card key={opened.id} sheet c={opened} helper={helperOf(opened)} onDone={done} toast={toast} />}
      </BottomSheet>
      {working.map((p) => <InternBox key={p.id} p={p} cards={cards} onDone={done} toast={toast} />)}
      {cards.length === 0 && <p className="rounded-2xl border border-border bg-card px-4 py-6 text-body text-text-secondary">No café is joining right now. One shows up here when an owner applies, fills the form, or says yes on a call.</p>}
      {node}
    </div>
  );
}
