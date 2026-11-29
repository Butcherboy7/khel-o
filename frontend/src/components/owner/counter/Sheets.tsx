'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banknote, CreditCard, Smartphone, Clock, Play, Check, Plus, Minus } from 'lucide-react';
import { counterApi, counterError, type CounterMachine, type CounterSession, type CounterSetup, type Mode, type KheloInfo, type DayRow } from '@/lib/api/counter';
import { Field, Opt, Sheet, TimeStrip, KBadge, dur, fmt12, hhmmOf, inputCls, phoneFmt, rs } from './ui';

export type Done = (msg: string, undo?: () => Promise<unknown>) => void;

const MODE_ICON = { cash: Banknote, upi: Smartphone, card: CreditCard } as const;
const MODE_LABEL: Record<Mode, string> = { cash: 'Cash', upi: 'UPI', card: 'Card' };

function ModeRow({ value, onChange, allowNone, noneLabel = 'Not paid yet', tourId }: {
  value: Mode | ''; onChange: (m: Mode | '') => void; allowNone?: boolean; noneLabel?: string; tourId?: string;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Paid" data-tour={tourId}>
      {allowNone && (
        <Opt on={value === ''} onClick={() => onChange('')}><Clock size={16} />{noneLabel}</Opt>
      )}
      {(['cash', 'upi', 'card'] as Mode[]).map((m) => {
        const I = MODE_ICON[m];
        return <Opt key={m} on={value === m} onClick={() => onChange(m)}><I size={16} />{MODE_LABEL[m]}</Opt>;
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ Start a customer (or a group) */
export function StartSheet({ setup, machines, nowMin, onClose, onDone }: {
  setup: CounterSetup; machines: CounterMachine[]; nowMin: number; onClose: () => void; onDone: Done;
}) {
  const first = machines[0];
  const [from, setFrom] = useState<number | 'now'>('now');
  const [len, setLen] = useState<number | 'open' | 'day'>(setup.default_minutes || 60);
  const [pay, setPay] = useState<Mode | ''>('');
  const [payPicked, setPayPicked] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [ctrl, setCtrl] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const mins = typeof len === 'number' ? len : len === 'day' ? 660 : 60;
  const slots = useQuery({ queryKey: ['counter', 'slots', setup.tier_id, first.no, mins], queryFn: () => counterApi.slots(setup.tier_id, first.no, mins), staleTime: 10_000 });
  const quote = useQuery({ queryKey: ['counter', 'quote', setup.tier_id, mins, ctrl], queryFn: () => counterApi.quote(setup.tier_id, mins, ctrl), staleTime: 60_000 });
  const chosen = typeof from === 'number' ? slots.data?.find((s) => s.minute === from) : undefined;
  const isPast = !!chosen?.past || (typeof from === 'number' && from < nowMin - 1);
  const isFuture = typeof from === 'number' && from > nowMin + 1;
  const startMin = from === 'now' ? nowMin : from;
  const endMin = startMin + mins;
  const lengths: [number | 'open' | 'day', string][] = [['open', 'Until they leave'], [30, '30 min'], [60, '1 hr'], [120, '2 hr'], [180, '3 hr'], ['day', 'Day pass']];
  const price = quote.data?.price ?? 0;
  const total = price * machines.length;
  const phoneBad = phone.length > 0 && phone.replace(/\D/g, '').length !== 10;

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
          name: name || undefined, phone: phone || undefined, controllers: setup.controllers ? ctrl : 1, pay_mode: pay || undefined,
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
      const msg = isPast ? `Saved ${fmt12(hhmmOf(startMin))} – ${fmt12(hhmmOf(endMin))} on ${where}` : isFuture ? `Held ${fmt12(hhmmOf(startMin))} on ${where}. Customers now see it as taken.` : `Started ${where}`;
      const undo = async () => { for (const id of ids) await counterApi.remove(id); };
      if (keep) { onDone(msg, undo); setFrom('now'); setPay(''); setPayPicked(false); setName(''); setPhone(''); } else { onDone(msg, undo); onClose(); }
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }

  const summary = len === 'open' ? 'Until they leave. Billed by time played.' : len === 'day' ? 'Day pass' : `${dur(mins)} · ${isPast ? 'was' : 'ends'} ${fmt12(hhmmOf(endMin % 1440))}`;
  return (
    <Sheet
      title={machines.length > 1 ? `Start a group (${machines.length})` : `Start ${first.label}`}
      sub={machines.length > 1 ? machines.map((m) => m.label).join(', ') : setup.name}
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-dark">{err}</p>}
          <div className="flex items-baseline justify-between gap-3"><span className="text-sm font-medium">{summary}</span><b className="font-display text-2xl">{len === 'open' ? 'by time' : rs(total)}</b></div>
          <button type="button" data-tour="start-btn" disabled={busy} onClick={() => go(false)} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)] disabled:opacity-60">
            {isFuture ? <Clock size={18} /> : <Play size={18} />}{isPast ? 'Save' : isFuture ? 'Hold this time' : 'Start'}
          </button>
          {from !== 'now' && machines.length === 1 && (
            <button type="button" disabled={busy} onClick={() => go(true)} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-surface font-semibold"><Plus size={16} />Save &amp; add another</button>
          )}
        </div>
      }
    >
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-text-secondary">From what time?</span>
        <TimeStrip slots={slots.data || []} loading={slots.isLoading} value={from} onPick={setFrom} />
        {from !== 'now' && <p className="mt-1.5 text-sm text-text-secondary">{isPast ? 'This customer already finished. It goes into today’s money and the Excel.' : isFuture ? 'This holds the machine so nobody can book it online.' : ''}</p>}
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-text-secondary">How long?</span>
        <div className="flex flex-wrap gap-2" role="group" aria-label="How long" data-tour="length">
          {lengths.map(([v, l]) => <Opt key={String(v)} on={len === v} disabled={v === 'open' && isPast} onClick={() => setLen(v)}>{l}</Opt>)}
        </div>
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-text-secondary">Paid?</span>
        <ModeRow value={pay} onChange={(m) => { setPay(m); setPayPicked(true); }} allowNone noneLabel={payPicked || pay ? 'Not paid yet' : 'Not paid yet'} tourId="paid" />
      </div>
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
  return (
    <Sheet title={`Held · ${session.machine}`} sub={`${fmt12(session.from)} – ${fmt12(session.to)}`} onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-dark">{err}</p>}
          <button type="button" className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)]"
            onClick={async () => { try { await counterApi.begin(session.id); onDone(`${session.name || 'Customer'} started on ${session.machine}`, () => counterApi.remove(session.id)); onClose(); } catch (e) { setErr(counterError(e)); } }}><Play size={18} />They arrived, start now</button>
          <button type="button" className="h-12 rounded-2xl font-semibold text-primary-dark"
            onClick={async () => { try { await counterApi.remove(session.id); onDone('Hold removed', () => counterApi.restore(session.id)); onClose(); } catch (e) { setErr(counterError(e)); } }}>Remove this hold</button>
        </div>
      }>
      <div className="rounded-2xl bg-surface p-4 text-[15px]">
        <p><b>{session.name || 'No name'}</b>{session.phone ? ` · ${phoneFmt(session.phone)}` : ''}</p>
        <p className="text-text-secondary">{session.paid > 0 ? `${rs(session.paid)} taken in advance. It is in the drawer, not today’s sales.` : 'Nothing paid yet.'}</p>
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ Food / other sale */
export function SaleSheet({ onClose, onDone }: { onClose: () => void; onDone: Done }) {
  const [cat, setCat] = useState<'food' | 'drinks' | 'other'>('food');
  const [amt, setAmt] = useState('');
  const [mode, setMode] = useState<Mode>('cash');
  const [err, setErr] = useState('');
  const n = Number(amt) || 0;
  return (
    <Sheet title="Food / other sale" sub="Goes into today’s total and the Excel." onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="text-sm font-semibold text-primary-dark">{err}</p>}
          <button type="button" disabled={n <= 0} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)] disabled:opacity-50"
            onClick={async () => { try { await counterApi.sale({ category: cat, amount: n, mode }); onDone(`${rs(n)} added · ${MODE_LABEL[mode]}`); onClose(); } catch (e) { setErr(counterError(e)); } }}>Add {n > 0 ? rs(n) : ''}</button>
        </div>
      }>
      <div className="flex gap-2">{(['food', 'drinks', 'other'] as const).map((c) => <Opt key={c} on={cat === c} onClick={() => setCat(c)}>{c[0].toUpperCase() + c.slice(1)}</Opt>)}</div>
      <Field label="Amount ₹"><input autoFocus className={inputCls} inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="e.g. 75" /></Field>
      <ModeRow value={mode} onChange={(m) => m && setMode(m)} />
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
      onDone(mode && owes > 0 ? `Collected ${rs(owes)} · ${MODE_LABEL[mode]}` : 'Saved');
      onClose();
    } catch (e) { setErr(counterError(e)); }
  }
  return (
    <Sheet title="Fix this entry" sub={`${row.machine} · ${fmt12(row.from)} – ${fmt12(row.to)} · ${rs(row.amount)}`} onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="text-sm font-semibold text-primary-dark">{err}</p>}
          <button type="button" data-tour="edit-save" onClick={save} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)]">
            <Check size={18} />{owes > 0 && mode ? `Collect ${rs(owes)}` : 'Save'}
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
        <div><span className="mb-1.5 block text-sm font-semibold text-text-secondary">{owes > 0 ? 'They paid by' : 'Paid by'}</span><ModeRow value={mode} onChange={(m) => setMode(m)} /></div>
      )}
    </Sheet>
  );
}
