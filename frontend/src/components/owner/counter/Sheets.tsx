'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banknote, CalendarClock, CreditCard, Copy, Smartphone, Clock, Play, Check, Pencil, Plus, Minus, Trash2 } from 'lucide-react';
import { counterApi, counterError, type CounterMachine, type CounterSession, type CounterSetup, type Mode, type KheloInfo, type DayRow, type ReserveLabel, type MenuItem } from '@/lib/api/counter';
import { DateRow, Field, Opt, Sheet, SetupIcon, TimeStrip, KBadge, dayLabel, dur, fmt12, hhmmOf, inputCls, phoneFmt, rs, todayIso } from './ui';

export type Done = (msg: string, undo?: () => Promise<unknown>) => void;

const MODE_ICON = { cash: Banknote, upi: Smartphone, card: CreditCard } as const;
const MODE_LABEL: Record<Mode, string> = { cash: 'Cash', upi: 'UPI', card: 'Card' };

function ModeRow({ value, onChange, allowNone, noneLabel = 'Not paid yet', tourId, picked = true }: {
  value: Mode | ''; onChange: (m: Mode | '') => void; allowNone?: boolean; noneLabel?: string; tourId?: string; picked?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Paid" data-tour={tourId}>
      {allowNone && (
        <Opt on={value === '' && picked} onClick={() => onChange('')}><Clock size={16} />{noneLabel}</Opt>
      )}
      {(['cash', 'upi', 'card'] as Mode[]).map((m) => {
        const I = MODE_ICON[m];
        return <Opt key={m} on={value === m} onClick={() => onChange(m)}><I size={16} />{MODE_LABEL[m]}</Opt>;
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ Start a customer (or a group), or reserve a time */
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

export function StartSheet({ setup, machines, nowMin, cafeId, onClose, onDone }: {
  setup: CounterSetup; machines: CounterMachine[]; nowMin: number; cafeId: string; onClose: () => void; onDone: Done;
}) {
  const first = machines[0];
  const [date, setDate] = useState(todayIso());
  const later = date !== todayIso();
  const [from, setFrom] = useState<number | 'now'>('now');
  const [len, setLen] = useState<number | 'open' | 'day'>(setup.default_minutes || 60);
  const [pay, setPay] = useState<Mode | ''>('');
  const [payPicked, setPayPicked] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [ctrl, setCtrl] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const mins = typeof len === 'number' ? len : len === 'day' ? 660 : 60;
  const slots = useQuery({ queryKey: ['counter', 'slots', setup.tier_id, first.no, mins, date], queryFn: () => counterApi.slots(setup.tier_id, first.no, mins, later ? date : undefined), staleTime: 10_000 });
  const quote = useQuery({ queryKey: ['counter', 'quote', setup.tier_id, mins, ctrl], queryFn: () => counterApi.quote(setup.tier_id, mins, ctrl), staleTime: 60_000 });
  const chosen = typeof from === 'number' ? slots.data?.find((s) => s.minute === from) : undefined;
  const isPast = !later && (!!chosen?.past || (typeof from === 'number' && from < nowMin - 1));
  const isFuture = later || (typeof from === 'number' && from > nowMin + 1);
  const startMin = from === 'now' ? nowMin : from;
  const endMin = startMin + mins;
  const lengths: [number | 'open' | 'day', string][] = [['open', 'Until they leave'], [30, '30 min'], [60, '1 hr'], [120, '2 hr'], [180, '3 hr'], ['day', 'Day pass']];
  const price = quote.data?.price ?? 0;
  const total = price * machines.length;
  const phoneBad = phone.length > 0 && phone.replace(/\D/g, '').length !== 10;

  // The next thing that takes these machines today (a held customer or an event): longer lengths would clash with it.
  const limit = useMemo(() => {
    if (later) return null;
    const l = machines.map((m) => (m.free_until ? toMin(m.free_until) : null)).filter((n): n is number => n !== null);
    return l.length ? Math.min(...l) : null;
  }, [machines, later]);
  const lenMin = (v: number | 'open' | 'day') => (typeof v === 'number' ? v : v === 'day' ? 660 : 60);
  const tooLong = (v: number | 'open' | 'day') => limit !== null && from === 'now' && nowMin + lenMin(v) > limit;
  const lenOff = (v: number | 'open' | 'day') => (v === 'open' && (isPast || later)) || tooLong(v);

  useEffect(() => {
    if (!tooLong(len)) return;
    const best = [180, 120, 60, 30].find((v) => !tooLong(v));
    if (best) setLen(best);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limit, from]);
  useEffect(() => {
    if (later && from === 'now' && slots.data) { const f = slots.data.find((s) => s.ok); if (f) setFrom(f.minute); }
  }, [later, from, slots.data]);
  useEffect(() => { if (later && len === 'open') setLen(60); }, [later, len]);

  function pickDate(d: string) { setDate(d); setFrom('now'); setPay(''); setPayPicked(false); setErr(''); }
  const canGo = true;

  async function go(keep: boolean) {
    if (phoneBad) { setErr('Phone needs 10 digits, or leave it empty.'); return; }
    setBusy(true); setErr('');
    try {
      const ids: string[] = [];
      try {
      for (const m of keep ? [first] : machines) {
        const body = {
          tier_id: setup.tier_id, machine_no: m.no, kind: typeof len === 'number' ? 'timed' as const : len,
          minutes: typeof len === 'number' ? len : undefined, from_time: from === 'now' ? undefined : hhmmOf(from),
          date: later ? date : undefined, reserved_for: later ? 'other' as ReserveLabel : undefined,
          name: name || undefined, phone: phone || undefined, controllers: setup.controllers ? ctrl : 1, pay_mode: later ? undefined : pay || undefined,
        };
        const r = await counterApi.start(body);
        ids.push(r.id);
      }
      } catch (e) {
        // a group starts together or not at all
        for (const id of ids) { try { await counterApi.remove(id); } catch { /* best effort */ } }
        throw e;
      }
      const where = machines.length > 1 ? `${machines.length} machines` : first.label;
      const msg = later ? `Reserved ${dayLabel(date)} ${fmt12(hhmmOf(startMin))} on ${where}. Free, and the seat goes back to Khelo if they have not come 15 minutes after.`
        : isPast ? `Saved ${fmt12(hhmmOf(startMin))} – ${fmt12(hhmmOf(endMin))} on ${where}` : isFuture ? `Held ${fmt12(hhmmOf(startMin))} on ${where}. Customers now see it as taken.` : `Started ${where}`;
      const undo = async () => { for (const id of ids) await counterApi.remove(id); };
      if (keep) { onDone(msg, undo); setFrom('now'); setPay(''); setPayPicked(false); setName(''); setPhone(''); } else { onDone(msg, undo); onClose(); }
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }

  async function copyLink() {
    const url = `${window.location.origin}/cafe/${cafeId}`;
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setErr(`Your Khelo link: ${url}`); }
  }

  const summary = len === 'open' ? 'Until they leave. Billed by time played.' : len === 'day' ? 'Day pass' : `${dur(mins)} · ${isPast ? 'was' : 'ends'} ${fmt12(hhmmOf(endMin % 1440))}`;
  return (
    <Sheet
      title={machines.length > 1 ? `Start a group (${machines.length})` : later ? `Reserve ${first.label}` : `Start ${first.label}`}
      sub={machines.length > 1 ? machines.map((m) => m.label).join(', ') : setup.name}
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-dark">{err}</p>}
          <div className="flex items-baseline justify-between gap-3"><span className="text-sm font-medium">{summary}</span><b className="font-display text-2xl">{len === 'open' ? 'by time' : rs(total)}</b></div>
          <button type="button" data-tour="start-btn" disabled={busy || !canGo} onClick={() => go(false)} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)] disabled:opacity-60">
            {isFuture ? <Clock size={18} /> : <Play size={18} />}{isPast ? 'Save' : later ? 'Reserve' : isFuture ? 'Hold this time' : 'Start'}
          </button>
          {from !== 'now' && machines.length === 1 && (
            <button type="button" disabled={busy || !canGo} onClick={() => go(true)} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-surface font-semibold disabled:opacity-60"><Plus size={16} />Save &amp; add another</button>
          )}
        </div>
      }
    >
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-text-secondary">Which day?</span>
        <DateRow value={date} onChange={pickDate} />
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-text-secondary">From what time?</span>
        <TimeStrip slots={slots.data || []} loading={slots.isLoading} value={from} onPick={setFrom} hideNow={later} />
        {!later && from !== 'now' && <p className="mt-1.5 text-sm text-text-secondary">{isPast ? 'This customer already finished. It goes into today’s money and the Excel.' : isFuture ? 'This holds the machine so nobody can book it online.' : ''}</p>}
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-text-secondary">How long?</span>
        <div className="flex flex-wrap gap-2" role="group" aria-label="How long" data-tour="length">
          {lengths.map(([v, l]) => <Opt key={String(v)} on={len === v} disabled={lenOff(v)} onClick={() => setLen(v)}>{l}</Opt>)}
        </div>
        {limit !== null && from === 'now' && <p className="mt-1.5 text-sm text-text-secondary">Free until <b>{fmt12(hhmmOf(limit))}</b>. Longer would run into what is booked after that.</p>}
      </div>
      {later ? (
        <>
          <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
            <b>A free reservation. No money is taken.</b> If the customer wants to pay ahead, send them your Khelo link so they book and pay there. That way you are sure of the money, and they get a reminder.
            <button type="button" onClick={copyLink} className="mt-2 flex h-11 items-center gap-2 rounded-xl bg-card px-3 font-semibold">{copied ? <><Check size={16} />Link copied</> : <><Copy size={16} />Copy my Khelo link</>}</button>
          </div>
        </>
      ) : (
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-text-secondary">Paid?</span>
          <ModeRow value={pay} onChange={(m) => { setPay(m); setPayPicked(true); }} allowNone picked={payPicked} tourId="paid" />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3" data-tour="who">
        <Field label="Customer name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" autoComplete="off" maxLength={80} /></Field>
        <Field label="Phone"><input className={`${inputCls} ${phoneBad ? '!border-primary' : ''}`} inputMode="tel" value={phone}
          onChange={(e) => { let d = e.target.value.replace(/\D/g, ''); if (d.length > 10 && d.startsWith('91')) d = d.slice(2); setPhone(d.slice(0, 10)); }} placeholder="10 digits" autoComplete="off" /></Field>
      </div>
      {setup.controllers && (
        <div className="flex items-center justify-between rounded-xl bg-surface px-3 py-2">
          <span className="text-sm font-semibold">Controllers per machine</span>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Fewer" onClick={() => setCtrl(Math.max(1, ctrl - 1))} className="grid h-10 w-10 place-items-center rounded-full bg-card"><Minus size={16} /></button>
            <output className="w-6 text-center font-bold">{ctrl}</output>
            <button type="button" aria-label="More" onClick={() => setCtrl(Math.min(8, ctrl + 1))} className="grid h-10 w-10 place-items-center rounded-full bg-card"><Plus size={16} /></button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

/* ------------------------------------------------------------------ End and collect (also: still playing? / move / fix) */
export function EndSheet({ session, setup, onClose, onDone }: { session: CounterSession; setup: CounterSetup; onClose: () => void; onDone: Done }) {
  const [mode, setMode] = useState<Mode | 'split' | ''>('');
  const [cash, setCash] = useState('');
  const [upi, setUpi] = useState('');
  const [disc, setDisc] = useState('');
  const [reason, setReason] = useState('');
  const [showDisc, setShowDisc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [moving, setMoving] = useState(false);
  const d = Math.max(0, Number(disc) || 0);
  const bill = Math.max(0, session.bill - d);
  const owes = Math.max(0, bill - session.paid);
  const free = setup.machines.filter((m) => m.state === 'free');

  async function end(extraMode?: Mode | 'split' | '') {
    const m = extraMode ?? mode;
    setBusy(true); setErr('');
    try {
      let payments: { mode: Mode; amt: number }[] = [];
      if (owes > 0 && m === 'split') payments = [{ mode: 'cash' as Mode, amt: Number(cash) || 0 }, { mode: 'upi' as Mode, amt: Number(upi) || 0 }].filter((p) => p.amt > 0);
      else if (owes > 0 && m) payments = [{ mode: m as Mode, amt: owes }];
      if (m === 'split' && payments.reduce((a, p) => a + p.amt, 0) !== owes) { setErr(`Cash + UPI must add up to ${rs(owes)}.`); setBusy(false); return; }
      await counterApi.end(session.id, { payments, discount: d || undefined, reason: reason || undefined });
      onDone(payments.length ? `Done. ${rs(owes)} collected${m !== 'split' ? ` · ${MODE_LABEL[m as Mode]}` : ''}` : owes > 0 ? 'Ended. Still to collect, it shows in Close day.' : 'Ended. Nothing left to pay.', () => counterApi.reopen(session.id));
      onClose();
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }

  return (
    <Sheet
      title={`${session.machine}${session.name ? ` · ${session.name}` : ''}`}
      sub={`${fmt12(session.from)} – ${session.kind === 'open' ? 'playing' : fmt12(session.to)}${session.phone ? ` · ${phoneFmt(session.phone)}` : ''}`}
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-dark">{err}</p>}
          <button type="button" data-tour="done-btn" disabled={busy || (owes > 0 && mode === '' && false)} onClick={() => end()} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)] disabled:opacity-60">
            <Check size={18} />{owes > 0 ? (mode ? `Done, collect ${rs(owes)}` : 'End, collect later') : 'Done'}
          </button>
        </div>
      }
    >
      <div className="rounded-2xl bg-surface p-4" data-tour="bill">
        <div className="flex justify-between text-[15px]"><span>Bill</span><b>{rs(bill)}</b></div>
        {session.paid > 0 && <div className="flex justify-between text-[15px] text-text-secondary"><span>Already paid</span><span>−{rs(session.paid)}</span></div>}
        <div className="mt-1 flex items-baseline justify-between border-t border-border pt-2"><span className="font-semibold">To collect</span><b className="font-display text-3xl">{rs(owes)}</b></div>
      </div>
      {owes > 0 && (
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-text-secondary">How did they pay?</span>
          <div className="flex flex-wrap gap-2" data-tour="how-paid">
            {(['cash', 'upi', 'card'] as Mode[]).map((m) => { const I = MODE_ICON[m]; return <Opt key={m} on={mode === m} onClick={() => setMode(m)}><I size={16} />{MODE_LABEL[m]}</Opt>; })}
            <Opt on={mode === 'split'} onClick={() => setMode('split')}>Split</Opt>
          </div>
          {mode === 'split' && (
            <div className="mt-2 grid grid-cols-2 gap-3">
              <Field label="Cash ₹"><input className={inputCls} inputMode="numeric" value={cash} onChange={(e) => { setCash(e.target.value.replace(/\D/g, '')); setUpi(String(Math.max(0, owes - (Number(e.target.value.replace(/\D/g, '')) || 0)))); }} /></Field>
              <Field label="UPI ₹"><input className={inputCls} inputMode="numeric" value={upi} onChange={(e) => setUpi(e.target.value.replace(/\D/g, ''))} /></Field>
            </div>
          )}
        </div>
      )}
      <div>
        {!showDisc ? <button type="button" className="text-sm font-semibold text-primary-dark underline" onClick={() => setShowDisc(true)}>Give a discount</button> : (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Discount ₹"><input className={inputCls} inputMode="numeric" value={disc} onChange={(e) => setDisc(e.target.value.replace(/\D/g, ''))} /></Field>
            <Field label="Why (optional)"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} /></Field>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-border pt-3">
        {session.kind === 'timed' && (
          <button type="button" className="h-11 rounded-xl bg-surface px-4 text-sm font-semibold" onClick={async () => { try { await counterApi.extend(session.id, 30); onDone('Added 30 more minutes'); onClose(); } catch (e) { setErr(counterError(e)); } }}>Still playing? +30 min</button>
        )}
        {free.length > 0 && <button type="button" className="h-11 rounded-xl bg-surface px-4 text-sm font-semibold" onClick={() => setMoving(!moving)}>Move to another machine</button>}
        <button type="button" className="h-11 rounded-xl px-4 text-sm font-semibold text-primary-dark" onClick={async () => { try { await counterApi.remove(session.id); onDone('Entry deleted', () => counterApi.restore(session.id)); onClose(); } catch (e) { setErr(counterError(e)); } }}>Delete this entry</button>
      </div>
      {moving && (
        <div className="flex flex-wrap gap-2">{free.map((m) => <Opt key={m.no} onClick={async () => { try { await counterApi.move(session.id, m.no); onDone(`Moved to ${m.label}`); onClose(); } catch (e) { setErr(counterError(e)); } }}>{m.label}</Opt>)}</div>
      )}
    </Sheet>
  );
}

/* ------------------------------------------------------------------ A Khelo booking (amber tile) */
export function KheloSheet({ info, machine, onClose, onDone }: { info: KheloInfo; machine: string; onClose: () => void; onDone: Done }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <Sheet title="Khelo booking" sub={<KBadge withText="Booked and paid on Khelo" />} onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-dark">{err}</p>}
          {!info.checked_in && (
            <button type="button" data-tour="checkin" disabled={busy} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)]"
              onClick={async () => { setBusy(true); try { await counterApi.checkin(info.id); onDone(`${info.name || 'Customer'} checked in on ${machine}`); onClose(); } catch (e) { setErr(counterError(e)); } finally { setBusy(false); } }}>
              <Check size={18} />Check in
            </button>
          )}
        </div>
      }>
      <div className="rounded-2xl bg-surface p-4 text-[15px]">
        <p><b>{info.name || 'Customer'}</b> · {info.seats} {info.seats > 1 ? 'seats' : 'seat'}</p>
        <p>{fmt12(info.from)} – {fmt12(info.to)} · shown on {machine}</p>
        <p className="mt-1 text-text-secondary">Reference {info.reference}. Already paid online, nothing to collect.</p>
        {info.checked_in && <p className="mt-2 font-semibold text-green-700">Checked in.</p>}
      </div>
      <p className="text-sm text-text-secondary">The machine shown is a suggestion. If they sit somewhere else, that is fine: the seat count is what Khelo protects.</p>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ A held time (grey/amber "Held for later") */
export function HeldSheet({ session, onClose, onDone }: { session: CounterSession; onClose: () => void; onDone: Done }) {
  const [err, setErr] = useState('');
  const isToday = session.date === todayIso();
  const who = session.reserved_for ? ({ owner: 'the owner', friend: 'a friend', regular: 'a regular', other: 'someone you know' } as const)[session.reserved_for] : null;
  return (
    <Sheet title={`${who ? 'Reserved' : 'Held'} · ${session.machine}`} sub={`${isToday ? '' : `${dayLabel(session.date)} · `}${fmt12(session.from)} – ${fmt12(session.to)}`} onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-dark">{err}</p>}
          {isToday && <button type="button" className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)]"
            onClick={async () => { try { await counterApi.begin(session.id); onDone(`${session.name || 'Customer'} started on ${session.machine}`, () => counterApi.remove(session.id)); onClose(); } catch (e) { setErr(counterError(e)); } }}><Play size={18} />They arrived, start now</button>}
          <button type="button" className="h-12 rounded-2xl font-semibold text-primary-dark"
            onClick={async () => { try { await counterApi.remove(session.id); onDone(who ? 'Reservation removed. The seat is back on Khelo.' : 'Hold removed', () => counterApi.restore(session.id)); onClose(); } catch (e) { setErr(counterError(e)); } }}>{who ? 'Remove this reservation' : 'Remove this hold'}</button>
        </div>
      }>
      <div className="rounded-2xl bg-surface p-4 text-[15px]">
        <p><b>{session.name || 'No name'}</b>{session.phone ? ` · ${phoneFmt(session.phone)}` : ''}</p>
        {who && <p className="text-text-secondary">Free reservation for {who}. If they have not come 15 minutes after the start time, the seat goes back to Khelo booking.</p>}
        <p className="text-text-secondary">{session.paid > 0 ? `${rs(session.paid)} taken in advance. It is in the drawer, not today’s sales.` : 'Nothing paid yet.'}</p>
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ Food / other sale */
export function SaleSheet({ onClose, onDone }: { onClose: () => void; onDone: Done }) {
  const menu = useQuery({ queryKey: ['counter', 'menu'], queryFn: counterApi.menu });
  const items = menu.data?.items || [];
  const [view, setView] = useState<'sale' | 'menu'>('sale');
  const [cat, setCat] = useState<'food' | 'drinks' | 'other'>('food');
  const [item, setItem] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState(1);
  const [mode, setMode] = useState<Mode>('cash');
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const typed = item.trim();
  const known = items.find((x) => x.name.toLowerCase() === typed.toLowerCase());
  const found = typed ? items.filter((x) => x.name.toLowerCase().includes(typed.toLowerCase()) && x !== known).slice(0, 6) : items.slice(0, 8);
  const unit = Number(price) || 0;
  const total = unit * qty;
  const off = known && unit > 0 && unit < known.price ? known.price - unit : 0;

  function pick(x: MenuItem) { setItem(x.name); setPrice(String(x.price)); setCat(x.category); setQty(1); }

  async function add() {
    setBusy(true); setErr('');
    try {
      const note = typed ? `${qty > 1 ? `${qty} × ` : ''}${typed}${off > 0 ? ` (menu ${rs(known!.price)})` : ''}` : undefined;
      await counterApi.sale({ category: cat, amount: total, mode, note });
      if (typed && remember && !known) { try { await counterApi.menuSave({ name: typed, price: unit, category: cat }); menu.refetch(); } catch { /* the sale is already saved */ } }
      onDone(`${rs(total)} added${typed ? ` · ${typed}` : ''} · ${MODE_LABEL[mode]}`);
      onClose();
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }

  if (view === 'menu') return <MenuManager items={items} onBack={() => { setView('sale'); menu.refetch(); }} onClose={onClose} />;

  return (
    <Sheet title="Food / other sale" sub="Goes into today’s total and the Excel." onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="text-sm font-semibold text-primary-dark">{err}</p>}
          <button type="button" disabled={busy || total <= 0} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)] disabled:opacity-50" onClick={add}>Add {total > 0 ? rs(total) : ''}</button>
        </div>
      }>
      <Field label="What was it? (type it, or tap from your menu)">
        <input autoFocus className={inputCls} value={item} maxLength={60} placeholder="e.g. Cold coffee" autoComplete="off"
          onChange={(e) => { setItem(e.target.value); const m = items.find((x) => x.name.toLowerCase() === e.target.value.trim().toLowerCase()); if (m) pick(m); }} />
      </Field>
      {found.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Your menu">
          {found.map((x) => <button key={x.id} type="button" onClick={() => pick(x)} className="min-h-[44px] rounded-xl bg-surface px-3 text-left text-sm font-semibold">{x.name}<b className="ml-1.5 text-text-secondary">{rs(x.price)}</b></button>)}
        </div>
      )}
      {!items.length && !menu.isLoading && <p className="text-sm text-text-secondary">No menu yet. Type an item and its price, and tick “Save to my menu”. Next time just search for it.</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Price ₹ (type any amount)"><input className={inputCls} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="e.g. 180" /></Field>
        <Field label="How many">
          <div className="flex h-12 items-center justify-between rounded-xl bg-surface px-2">
            <button type="button" aria-label="Fewer" onClick={() => setQty(Math.max(1, qty - 1))} className="grid h-10 w-10 place-items-center rounded-full bg-card"><Minus size={16} /></button>
            <b className="num text-lg">{qty}</b>
            <button type="button" aria-label="More" onClick={() => setQty(Math.min(50, qty + 1))} className="grid h-10 w-10 place-items-center rounded-full bg-card"><Plus size={16} /></button>
          </div>
        </Field>
      </div>
      {off > 0 && <p className="rounded-xl bg-green-50 px-3 py-2 text-sm font-semibold text-green-900">{rs(off)} off the menu price of {rs(known!.price)} for this sale. Your menu stays as it is.</p>}
      <div className="flex gap-2">{(['food', 'drinks', 'other'] as const).map((c) => <Opt key={c} on={cat === c} onClick={() => setCat(c)}>{c[0].toUpperCase() + c.slice(1)}</Opt>)}</div>
      {typed && !known && unit > 0 && (
        <label className="flex min-h-[44px] items-center gap-2.5 rounded-xl bg-surface px-3 font-semibold"><input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Save “{typed}” to my menu at {rs(unit)}</label>
      )}
      <ModeRow value={mode} onChange={(m) => m && setMode(m)} />
      <button type="button" onClick={() => setView('menu')} className="self-start rounded-xl px-1 py-2 text-sm font-bold text-primary-dark underline underline-offset-4">Edit my menu ({items.length})</button>
    </Sheet>
  );
}

function MenuManager({ items, onBack, onClose }: { items: MenuItem[]; onBack: () => void; onClose: () => void }) {
  const [list, setList] = useState(items);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [cat, setCat] = useState<MenuItem['category']>('food');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const p = Number(price) || 0;
  async function save() {
    setBusy(true); setErr('');
    try {
      const r = await counterApi.menuSave({ name: name.trim(), price: p, category: cat }, editId || undefined);
      setList((l) => [...l.filter((x) => x.id !== r.id), r].sort((a, b) => a.name.localeCompare(b.name)));
      setEditId(null); setName(''); setPrice('');
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet title="My menu" sub="Type your items and prices once. The sale sheet finds them by name." onClose={onClose}
      footer={<button type="button" onClick={onBack} className="h-14 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)]">Done, back to the sale</button>}>
      <div className="rounded-2xl bg-surface p-3">
        <b className="mb-2 block text-sm">{editId ? 'Change this item' : 'Add an item'}</b>
        <div className="grid grid-cols-[1fr_110px] gap-2">
          <input aria-label="Item name" className={inputCls} value={name} maxLength={60} placeholder="Item, e.g. Maggi" onChange={(e) => setName(e.target.value)} />
          <input aria-label="Price" className={inputCls} inputMode="numeric" value={price} placeholder="₹ price" onChange={(e) => setPrice(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </div>
        <div className="mt-2 flex flex-wrap gap-2">{(['food', 'drinks', 'other'] as const).map((c) => <Opt key={c} on={cat === c} onClick={() => setCat(c)}>{c[0].toUpperCase() + c.slice(1)}</Opt>)}</div>
        {err && <p role="alert" className="mt-2 text-sm font-semibold text-primary-dark">{err}</p>}
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={busy || !name.trim() || p <= 0} onClick={save} className="h-12 flex-1 rounded-xl bg-primary font-bold text-white disabled:opacity-50">{editId ? 'Save change' : 'Add to menu'}</button>
          {editId && <button type="button" onClick={() => { setEditId(null); setName(''); setPrice(''); }} className="h-12 rounded-xl px-3 font-semibold text-text-secondary">Cancel</button>}
        </div>
      </div>
      {list.length === 0 && <p className="text-sm text-text-secondary">Nothing here yet. Add your first item above.</p>}
      <ul className="flex flex-col gap-1.5">
        {list.map((x) => (
          <li key={x.id} className="flex min-h-[52px] items-center gap-2 rounded-xl bg-surface px-3">
            <span className="min-w-0 flex-1 truncate font-semibold">{x.name}</span>
            <b className="num">{rs(x.price)}</b>
            <button type="button" aria-label={`Change ${x.name}`} onClick={() => { setEditId(x.id); setName(x.name); setPrice(String(x.price)); setCat(x.category); }} className="grid h-10 w-10 place-items-center rounded-full bg-card"><Pencil size={15} /></button>
            <button type="button" aria-label={`Remove ${x.name}`} onClick={async () => { try { await counterApi.menuDrop(x.id); setList((l) => l.filter((y) => y.id !== x.id)); } catch (e) { setErr(counterError(e)); } }} className="grid h-10 w-10 place-items-center rounded-full bg-card"><Trash2 size={15} /></button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ Fix an entry / collect later */
export function EditSheet({ row, sessionId, onClose, onDone }: { row: DayRow; sessionId: string; onClose: () => void; onDone: Done }) {
  const [name, setName] = useState(row.name || '');
  const [phone, setPhone] = useState(row.phone || '');
  const [mode, setMode] = useState<Mode | ''>('');
  const [err, setErr] = useState('');
  const owes = row.owes;
  const single = useMemo(() => Object.keys(row.by_mode || {}).filter((k) => row.by_mode[k] > 0).length === 1, [row]);
  const phoneBad = phone.length > 0 && phone.replace(/\D/g, '').length !== 10;
  async function save() {
    if (phoneBad) { setErr('Phone needs 10 digits, or leave it empty.'); return; }
    try {
      await counterApi.edit(sessionId, { name, phone });
      if (mode && owes > 0) await counterApi.collect(sessionId, mode);
      else if (mode && single) await counterApi.edit(sessionId, { change_mode_to: mode });
      onDone(mode && owes > 0 ? `Collected ${rs(owes)} · ${MODE_LABEL[mode]}` : owes > 0 ? `Name saved. ${rs(owes)} is still to collect.` : 'Saved');
      onClose();
    } catch (e) { setErr(counterError(e)); }
  }
  return (
    <Sheet title="Fix this entry" sub={`${row.machine} · ${fmt12(row.from)} – ${fmt12(row.to)} · ${rs(row.amount)}`} onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="text-sm font-semibold text-primary-dark">{err}</p>}
          <button type="button" data-tour="edit-save" onClick={save} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)]">
            <Check size={18} />{owes > 0 ? (mode ? `Collect ${rs(owes)}` : 'Save name only') : 'Save'}
          </button>
          <button type="button" className="h-12 rounded-2xl font-semibold text-primary-dark" onClick={async () => { try { await counterApi.remove(sessionId); onDone('Entry deleted', () => counterApi.restore(sessionId)); onClose(); } catch (e) { setErr(counterError(e)); } }}>Delete this entry</button>
        </div>
      }>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Customer name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
        <Field label="Phone"><input className={`${inputCls} ${phoneBad ? '!border-primary' : ''}`} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} /></Field>
      </div>
      {owes > 0 && <div className="rounded-2xl bg-surface p-4"><div className="flex justify-between"><span className="font-semibold">To collect</span><b className="font-display text-2xl">{rs(owes)}</b></div></div>}
      {(owes > 0 || single) && (
        <div><span className="mb-1.5 block text-sm font-semibold text-text-secondary">{owes > 0 ? `Pick how they paid ${rs(owes)} to collect it` : 'Paid by'}</span><ModeRow value={mode} onChange={(m) => setMode(m)} /></div>
      )}
    </Sheet>
  );
}

/* ------------------------------------------------------------------ Hold machines for an event */
const REASONS = ['Tournament', 'Private party', 'Birthday', 'Staff only', 'Maintenance'];

export function HoldSheet({ setups, preset, onClose, onDone }: { setups: CounterSetup[]; preset?: string; onClose: () => void; onDone: Done }) {
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(todayIso());
  const [from, setFrom] = useState('16:00');
  const [to, setTo] = useState('21:00');
  const [pub, setPub] = useState(true);
  const [sel, setSel] = useState<Record<string, number[] | 'all'>>(preset ? { [preset]: 'all' } : {});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const working = (s: CounterSetup) => s.machines.filter((m) => m.state !== 'off');
  const toggleSetup = (s: CounterSetup) => setSel((p) => { const n = { ...p }; if (n[s.tier_id]) delete n[s.tier_id]; else n[s.tier_id] = 'all'; return n; });
  const toggleMachine = (s: CounterSetup, no: number) => setSel((p) => {
    const w = working(s).map((m) => m.no);
    const cur = p[s.tier_id] === 'all' ? w : (p[s.tier_id] as number[] | undefined) || [];
    const next = cur.includes(no) ? cur.filter((x) => x !== no) : [...cur, no];
    const n = { ...p };
    if (!next.length) delete n[s.tier_id]; else n[s.tier_id] = next.length === w.length ? 'all' : next;
    return n;
  });
  const bad = toMin(to) <= toMin(from);
  const ok = reason.trim().length >= 2 && Object.keys(sel).length > 0 && !bad;

  async function save() {
    setBusy(true); setErr('');
    try {
      const r = await counterApi.hold({
        items: Object.entries(sel).map(([tier_id, v]) => ({ tier_id, machine_nos: v === 'all' ? null : v })),
        date, from_time: from, to_time: to, reason: reason.trim(), show_public: pub,
      });
      const lost = Object.values(r.online_seats_blocked).reduce((a, b) => a + b, 0);
      onDone(`Held for ${reason.trim()} · ${dayLabel(date)} ${fmt12(from)} – ${fmt12(to)}. ${pub ? 'Customers see why.' : 'Customers just see it as taken.'}${lost ? ` Khelo will not sell ${lost} seat${lost > 1 ? 's' : ''} then.` : ''}`, () => counterApi.dropHold(r.id));
      onClose();
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }

  return (
    <Sheet title="Hold for an event" sub="Take machines off the table for a stretch of time." onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-dark">{err}</p>}
          <button type="button" disabled={busy || !ok} onClick={save} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)] disabled:opacity-60"><CalendarClock size={18} />Hold these machines</button>
          {!ok && <p className="text-center text-sm text-text-secondary">{reason.trim().length < 2 ? 'Give it a short reason.' : !Object.keys(sel).length ? 'Pick what to hold.' : 'The end must be after the start.'}</p>}
        </div>
      }>
      <Field label="What is it for?">
        <input data-tour="hold-reason" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Tekken night" maxLength={80} autoComplete="off" />
      </Field>
      <div className="flex flex-wrap gap-2" aria-label="Quick reasons">{REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} className="h-10 rounded-full bg-surface px-3 text-sm font-semibold">{r}</button>)}</div>
      <div><span className="mb-1.5 block text-sm font-semibold text-text-secondary">Which day?</span><DateRow value={date} onChange={setDate} maxDays={180} /></div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From"><input type="time" className={inputCls} value={from} step={900} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Until"><input type="time" className={`${inputCls} ${bad ? '!border-primary' : ''}`} value={to} step={900} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-text-secondary">What to hold?</span>
        <div className="flex flex-col gap-2">
          {setups.map((s) => {
            const v = sel[s.tier_id];
            const w = working(s);
            const chosenNos = v === 'all' ? w.map((m) => m.no) : v || [];
            return (
              <div key={s.tier_id} className={`rounded-xl border-2 p-3 ${v ? 'border-primary bg-card' : 'border-transparent bg-surface'}`}>
                <button type="button" aria-pressed={!!v} onClick={() => toggleSetup(s)} className="flex w-full items-center gap-2 text-left font-semibold">
                  <span className={`grid h-6 w-6 place-items-center rounded-md border-2 ${v ? 'border-primary bg-primary text-white' : 'border-border bg-card'}`}>{v && <Check size={14} />}</span>
                  <SetupIcon setup={s} className="h-5 w-5" />{s.name}<span className="ml-auto text-sm font-medium text-text-secondary">{v ? `${chosenNos.length} of ${w.length}` : `all ${w.length}`}</span>
                </button>
                {v && w.length > 1 && (
                  <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={`Machines of ${s.name}`}>
                    {w.map((m) => <button key={m.no} type="button" aria-pressed={chosenNos.includes(m.no)} onClick={() => toggleMachine(s, m.no)} className={`h-10 min-w-[44px] rounded-lg border-2 px-2 text-sm font-semibold ${chosenNos.includes(m.no) ? 'border-primary bg-primary/10' : 'border-border bg-surface text-text-secondary'}`}>{m.label.replace(s.name, '').trim() || m.no}</button>)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <button type="button" aria-pressed={pub} onClick={() => setPub(!pub)} className="flex items-start gap-3 rounded-xl bg-surface p-3 text-left">
        <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 ${pub ? 'border-primary bg-primary text-white' : 'border-border bg-card'}`}>{pub && <Check size={14} />}</span>
        <span className="text-sm"><b>Tell customers why</b><br />They see “{reason.trim() || 'Tekken night'} · {fmt12(from)} to {fmt12(to)}” on the booking screen instead of a slot that is just sold out.</span>
      </button>
      <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">A hold never cancels anyone. If a customer already booked on Khelo or is playing in that time, you will see who, and the hold waits until you pick another time.</p>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ Rename a setup */
export function RenameSheet({ setup, onClose, onDone }: { setup: CounterSetup; onClose: () => void; onDone: Done }) {
  const [name, setName] = useState(setup.name);
  const [labels, setLabels] = useState<Record<number, string>>(() => Object.fromEntries(setup.machines.map((m) => [m.no, m.label])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const n = name.trim();
  const changed = setup.machines.filter((m) => (labels[m.no] || '').trim() && labels[m.no].trim() !== m.label);
  const dirty = (n && n !== setup.name) || changed.length > 0;
  async function save() {
    setBusy(true); setErr('');
    try {
      if (n && n !== setup.name) await counterApi.rename(setup.tier_id, n);
      for (const m of changed) await counterApi.renameMachine(setup.tier_id, m.no, labels[m.no].trim());
      onDone('Names saved.');
      onClose();
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet title="Rename" sub={`${setup.name} · ${rs(setup.price_per_hour)}/hr`} onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-dark">{err}</p>}
          <button type="button" disabled={busy || !dirty} onClick={save} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)] disabled:opacity-60">Save names</button>
        </div>
      }>
      <Field label="Setup name (customers see this on Khelo)"><input autoFocus className={inputCls} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-text-secondary">Each machine, for example PS5 Sofa 1 or PS5 Bean bag 2</span>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {setup.machines.map((m) => (
            <input key={m.no} aria-label={`Name of ${m.label}`} className={inputCls} value={labels[m.no] ?? ''} maxLength={50} onChange={(e) => setLabels({ ...labels, [m.no]: e.target.value })} />
          ))}
        </div>
      </div>
      <p className="text-sm text-text-secondary">Machine names are for your floor and list. Different seating at a different price? Keep it as its own setup with its own price.</p>
    </Sheet>
  );
}
