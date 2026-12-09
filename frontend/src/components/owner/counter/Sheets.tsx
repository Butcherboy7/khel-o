'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banknote, CalendarClock, CreditCard, Copy, Smartphone, Clock, Play, Check, Pencil, Plus, Minus, Trash2, Search } from 'lucide-react';
import { counterApi, counterError, type CounterMachine, type CounterSession, type CounterSetup, type Mode, type KheloInfo, type DayRow, type ReserveLabel, type MenuItem } from '@/lib/api/counter';
import { LengthPicker } from './LengthPicker';
import { Hint } from './Hint';
import { DateRow, Field, Opt, Sheet, SetupIcon, TimeStrip, KBadge, ComingUp, type ComingItem, dayLabel, dur, fmt12, hhmmOf, inputCls, payLinkUrl, phoneFmt, rs, shareLink, todayIso } from './ui';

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

/** "PS5 Sofa · PlayStation 5 Pro · ₹150/hr": the zone, the hardware and the price, so the wrong setup is easy to spot. */
function setupLine(setup: CounterSetup): string {
  const model = setup.model && setup.model.trim().toLowerCase() !== setup.name.trim().toLowerCase() ? ` · ${setup.model}` : '';
  return `${setup.name}${model} · ${rs(setup.price_per_hour)}/hr`;
}

export function StartSheet({ setup, machines, nowMin, cafeId, onClose, onDone, initialReserve, busyNote, coming }: {
  coming?: ComingItem[];
  setup: CounterSetup; machines: CounterMachine[]; nowMin: number; cafeId: string; onClose: () => void; onDone: Done;
  /** Opened from a machine that is in use: start on Reserve, and say until when it is busy. */
  initialReserve?: boolean; busyNote?: string | null;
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
  const [rateOpen, setRateOpen] = useState(false);
  const [rateWhy, setRateWhy] = useState('');
  const [rate, setRate] = useState('');   // an agreed price per hour for this customer (influencer code, friend); '' = the setup's price
  const [linkMins, setLinkMins] = useState<number | null>(15);   // how long the seat is kept for an unpaid pay link
  // Walk-in (playing now) or Reserve (for later). Left alone, it follows the day and time: a later time means Reserve.
  const [modeSel, setModeSel] = useState<'walkin' | 'reserve' | null>(initialReserve ? 'reserve' : null);
  const mins = typeof len === 'number' ? len : len === 'day' ? 660 : 60;
  const slots = useQuery({ queryKey: ['counter', 'slots', setup.tier_id, first.no, mins, date], queryFn: () => counterApi.slots(setup.tier_id, first.no, mins, later ? date : undefined), staleTime: 10_000 });
  const quote = useQuery({ queryKey: ['counter', 'quote', setup.tier_id, mins, ctrl], queryFn: () => counterApi.quote(setup.tier_id, mins, ctrl), staleTime: 60_000 });
  const chosen = typeof from === 'number' ? slots.data?.find((s) => s.minute === from) : undefined;
  const isPast = !later && (!!chosen?.past || (typeof from === 'number' && from < nowMin - 1));
  const isFuture = later || (typeof from === 'number' && from > nowMin + 1);
  const reserve = modeSel ? modeSel === 'reserve' : isFuture;
  const startMin = from === 'now' ? nowMin : from;
  const endMin = startMin + mins;
  const rateNum = Number(rate) || 0;
  const special = rateNum > 0 && Math.abs(rateNum - setup.price_per_hour) > 0.001 ? rateNum : null;
  const price = Math.round((quote.data?.price ?? 0) * (special ? special / (setup.price_per_hour || 1) : 1));
  const total = price * machines.length;
  const phoneBad = phone.length > 0 && phone.replace(/\D/g, '').length !== 10;
  const [focus, setFocus] = useState<'phone' | 'name' | null>(null);
  const term = focus === 'phone' ? phone : focus === 'name' ? name.trim() : '';
  const ok = focus === 'phone' ? term.length >= 3 && term.length < 10 : term.length >= 2;
  const sugg = useQuery({ queryKey: ['counter', 'customers', term], queryFn: () => counterApi.customers(term), enabled: ok, staleTime: 30_000 });
  const known = useQuery({ queryKey: ['counter', 'customer', phone], queryFn: () => counterApi.customer(phone), enabled: phone.length === 10, staleTime: 60_000 });
  useEffect(() => { if (known.data?.found && known.data.name && !name) setName(known.data.name); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known.data]);

  // The next thing that takes these machines today (a held customer or an event): longer lengths would clash with it.
  const limit = useMemo(() => {
    if (later) return null;
    const l = machines.map((m) => (m.free_until ? toMin(m.free_until) : null)).filter((n): n is number => n !== null);
    return l.length ? Math.min(...l) : null;
  }, [machines, later]);
  const lenMin = (v: number | 'open' | 'day') => (typeof v === 'number' ? v : v === 'day' ? 660 : 60);
  const tooLong = (v: number | 'open' | 'day') => limit !== null && from === 'now' && nowMin + lenMin(v) > limit;
  const lenOff = (v: number | 'open' | 'day') => (v === 'open' && (isPast || reserve)) || tooLong(v);

  // Walk-in now with something booked after: the slider stops where that starts.
  const cap = limit !== null && from === 'now' && !reserve ? Math.max(15, Math.floor((limit - nowMin) / 5) * 5) : 480;
  useEffect(() => {
    if (typeof len === 'number' && len > cap) setLen(cap);
    else if (len === 'day' && tooLong('day')) setLen(Math.min(cap, setup.default_minutes || 60));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limit, from, cap]);
  useEffect(() => {
    if (reserve && from === 'now' && slots.data) { const f = slots.data.find((s) => s.ok && s.minute > nowMin); if (f) setFrom(f.minute); }
  }, [reserve, from, slots.data, nowMin]);
  useEffect(() => { if (reserve && len === 'open') setLen(60); }, [reserve, len]);

  function pickDate(d: string) { setDate(d); setFrom('now'); setPay(''); setPayPicked(false); setErr(''); if (d !== todayIso()) setModeSel(null); }
  function pickTime(v: number | 'now') { setFrom(v); setErr(''); if (typeof v === 'number' && v > nowMin + 1) setModeSel(null); }
  const contactOk = name.trim().length >= 2 && phone.replace(/\D/g, '').length === 10;
  const needContact = () => { if (contactOk) return false; setErr('For a reservation, add the customer name and their 10-digit WhatsApp number. Then you can reach them.'); return true; };
  const canGo = true;

  const bodyFor = (m: CounterMachine) => ({
    tier_id: setup.tier_id, machine_no: m.no, kind: typeof len === 'number' ? 'timed' as const : len,
    minutes: typeof len === 'number' ? len : undefined, from_time: from === 'now' ? undefined : hhmmOf(from),
    date: later ? date : undefined, reserved_for: reserve ? 'other' as ReserveLabel : undefined,
    name: name || undefined, phone: phone || undefined, controllers: setup.controllers ? ctrl : 1, pay_mode: reserve ? undefined : pay || undefined,
    rate: !reserve && special ? special : undefined, rate_reason: !reserve && special ? rateWhy : undefined,
  });

  // Reserve the slot and hand the customer a Khelo link for exactly this time: they only have to pay.
  async function reserveAndSend(how: 'copy' | 'whatsapp') {
    if (needContact()) return;
    if (typeof len !== 'number') { setErr('A pay link needs a fixed length, like 2 hr.'); return; }
    setBusy(true); setErr('');
    const made: string[] = [];
    try {
      try {
        for (const m of machines) made.push((await counterApi.start({ ...bodyFor(m), pay_link_minutes: linkMins || undefined })).id);
      } catch (e) {
        for (const id of made) { try { await counterApi.remove(id); } catch { /* best effort */ } }   // a group is reserved together or not at all
        throw e;
      }
      const url = payLinkUrl({ cafeId, tierId: setup.tier_id, date, from: hhmmOf(startMin), minutes: len, hold: made.join(','), seats: machines.length });
      const when = `${dayLabel(date)} ${fmt12(hhmmOf(startMin))}`;
      const hi = name.trim().split(' ')[0];
      const ok = await shareLink(url, how, `Hi ${hi}! Your ${when} slot is held for you. Pay here and it is confirmed:`, phone);
      const where = machines.length > 1 ? `${machines.length} machines` : first.label;
      onDone(ok ? `Reserved ${when} on ${where}. ${how === 'copy' ? 'Pay link copied. Send it to the customer.' : 'WhatsApp opened with the pay link.'}` : `Reserved ${when}. Copy this pay link: ${url}`,
        async () => { for (const id of made) await counterApi.remove(id); });
      onClose();
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }

  async function go(keep: boolean) {
    if (reserve && needContact()) return;
    if (phoneBad) { setErr('Phone needs 10 digits, or leave it empty.'); return; }
    setBusy(true); setErr('');
    try {
      const ids: string[] = [];
      try {
      for (const m of keep ? [first] : machines) {
        const r = await counterApi.start(bodyFor(m));
        ids.push(r.id);
      }
      } catch (e) {
        // a group starts together or not at all
        for (const id of ids) { try { await counterApi.remove(id); } catch { /* best effort */ } }
        throw e;
      }
      const where = machines.length > 1 ? `${machines.length} machines` : first.label;
      const msg = reserve ? `Held ${dayLabel(date)} ${fmt12(hhmmOf(startMin))} on ${where} for ${name.trim()}. No money taken. The seat goes back to Khelo if they are not here 15 minutes after.`
        : isPast ? `Saved ${fmt12(hhmmOf(startMin))} – ${fmt12(hhmmOf(endMin))} on ${where}` : isFuture ? `Held ${fmt12(hhmmOf(startMin))} on ${where}. Customers now see it as taken.` : `Started ${where}`;
      const undo = async () => { for (const id of ids) await counterApi.remove(id); };
      if (keep) { onDone(msg, undo); setFrom('now'); setPay(''); setPayPicked(false); setName(''); setPhone(''); } else { onDone(msg, undo); onClose(); }
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }

  async function copyLink() {
    const url = `${window.location.origin}/cafe/${cafeId}`;
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setErr(`Your Khelo link: ${url}`); }
  }

  const summary = len === 'open' ? `Until they leave. Billed by time played, rounded up to the next 15 min, at ${rs(special ?? setup.price_per_hour)}/hr.` : len === 'day' ? 'Day pass' : `${dur(mins)} · ${isPast ? 'was' : 'ends'} ${fmt12(hhmmOf(endMin % 1440))}`;
  return (
    <Sheet
      help="start"
      title={machines.length > 1 ? `Start a group (${machines.length})` : reserve ? `Reserve ${first.label}` : `Start ${first.label}`}
      sub={machines.length > 1 ? `${machines.map((m) => m.label).join(', ')} · ${setupLine(setup)}` : setupLine(setup)}
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-dark">{err}</p>}
          {!reserve && (rateOpen ? (
            <div className="flex flex-col gap-2 rounded-xl bg-surface px-3 py-2">
             <div className="flex items-center gap-2">
              <label htmlFor="rate-in" className="text-sm font-semibold">Price per hour ₹</label>
              <input id="rate-in" autoFocus className={`${inputCls} !h-11 w-28`} inputMode="numeric" value={rate} placeholder={String(setup.price_per_hour)} onChange={(e) => setRate(e.target.value.replace(/\D/g, '').slice(0, 6))} />
              <button type="button" className="ml-auto h-11 rounded-xl px-3 text-sm font-semibold text-primary-dark" onClick={() => { setRate(''); setRateOpen(false); }}>Back to {rs(setup.price_per_hour)}</button>
              <button type="button" className="h-11 rounded-xl bg-primary px-4 text-sm font-bold text-white" disabled={!!special && !rateWhy} onClick={() => setRateOpen(false)}>OK</button>
             </div>
             {special && (
               <div role="group" aria-label="Why is the price different?">
                 <span className="mb-1 block text-xs font-semibold text-text-secondary">Why is the price different?</span>
                 <div className="flex flex-wrap gap-2">
                   {['Influencer', 'Friend', 'Regular', 'Staff', 'Coupon', 'Other'].map((w) => <Opt key={w} on={rateWhy === w} onClick={() => setRateWhy(w)}>{w}</Opt>)}
                 </div>
               </div>
             )}
            </div>
          ) : (
            <button type="button" onClick={() => setRateOpen(true)} className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 text-sm font-semibold ${special ? 'border-green-600/50 bg-green-50 text-green-900' : 'border-border bg-card'}`}>
              <span>{special ? `Special price ${rs(special)}/hr${rateWhy ? ` · ${rateWhy}` : ''} (usual ${rs(setup.price_per_hour)})` : `${rs(setup.price_per_hour)}/hr`}</span>
              <span className="inline-flex items-center gap-1 text-primary-dark"><Pencil size={14} />Change price</span>
            </button>
          ))}
          <div className="flex items-baseline justify-between gap-3"><span className="text-sm font-medium">{summary}</span><b className="font-display text-2xl">{len === 'open' ? 'by time' : rs(total)}</b></div>
          {!reserve && (
            <button type="button" data-tour="start-btn" disabled={busy || !canGo || (!!special && !rateWhy)} onClick={() => go(false)} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)] disabled:opacity-60">
              <Play size={18} />{special && !rateWhy ? 'Pick why the price changed' : isPast ? 'Save' : 'Start'}
            </button>
          )}
          {!reserve && from !== 'now' && machines.length === 1 && (
            <button type="button" disabled={busy || !canGo} onClick={() => go(true)} className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-surface font-semibold disabled:opacity-60"><Plus size={16} />Save &amp; add another</button>
          )}
        </div>
      }
    >
      {busyNote && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">{busyNote}</p>}
      <ComingUp items={coming || []} />
      <span className="-mb-2 block text-sm font-semibold text-text-secondary">Here now, or coming later?<Hint id="mode" /></span>
      <div role="group" aria-label="Walk-in or reserve" className="grid grid-cols-2 gap-2">
        {([['walkin', 'Walk-in', 'Playing now', Play], ['reserve', 'Reserve', 'Coming later', CalendarClock]] as const).map(([k, t, sub, I]) => {
          const on = (k === 'reserve') === reserve;
          return (
            <button key={k} type="button" aria-pressed={on} data-tour={k === 'walkin' ? 'mode-walkin' : 'mode-reserve'}
              onClick={() => { setErr(''); if (k === 'walkin') { setModeSel('walkin'); setDate(todayIso()); setFrom('now'); } else setModeSel('reserve'); }}
              className={`flex min-h-[60px] flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-2 font-bold ${on ? 'border-primary bg-primary/10 text-primary-dark' : 'border-transparent bg-surface text-text-primary'}`}>
              <span className="flex items-center gap-2 text-base"><I size={18} />{t}</span>
              <span className="text-xs font-medium text-text-secondary">{sub}</span>
            </button>
          );
        })}
      </div>
      {reserve && (
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-text-secondary">Which day?</span>
          <DateRow value={date} onChange={pickDate} />
        </div>
      )}
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-text-secondary">{reserve ? 'From what time?' : 'Started at'}<Hint id="time" /></span>
        <TimeStrip slots={(reserve && !later ? (slots.data || []).filter((s) => s.minute > nowMin) : slots.data) || []} loading={slots.isLoading} value={from} onPick={pickTime} hideNow={reserve} />
        {!reserve && from !== 'now' && isPast && <p className="mt-1.5 text-sm text-text-secondary">This customer already finished. It goes into today’s money and the Excel.</p>}
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-semibold text-text-secondary">How long?<Hint id="length" /></span>
        <LengthPicker value={len} onChange={setLen} min={setup.min_minutes || 15} cap={cap} defaultMinutes={setup.default_minutes || 60} openOff={lenOff('open')} dayOff={lenOff('day')} />
        {limit !== null && from === 'now' && !reserve && <p className="mt-1.5 text-sm text-text-secondary">Free until <b>{fmt12(hhmmOf(limit))}</b>. Longer would run into what is booked after that.</p>}
      </div>
      <div data-tour="who" className="flex flex-col gap-2">
        <span className="-mb-1 block text-sm font-semibold text-text-secondary">Customer<Hint id="who" /></span>
        <div className="grid grid-cols-2 gap-3">
          <Field label={reserve ? 'WhatsApp number' : 'Phone'}><input className={`${inputCls} ${phoneBad || (reserve && err && phone.replace(/\D/g, '').length !== 10) ? '!border-primary' : ''}`} inputMode="tel" value={phone} onFocus={() => setFocus('phone')} onBlur={() => setTimeout(() => setFocus((f) => (f === 'phone' ? null : f)), 200)}
            onChange={(e) => { let d = e.target.value.replace(/\D/g, ''); if (d.length > 10 && d.startsWith('91')) d = d.slice(2); setPhone(d.slice(0, 10)); }} placeholder={reserve ? '10 digits, needed' : 'Optional, 10 digits'} autoComplete="off" /></Field>
          <Field label={reserve ? 'Customer name' : 'Customer name'}><input className={inputCls} value={name} onFocus={() => setFocus('name')} onBlur={() => setTimeout(() => setFocus((f) => (f === 'name' ? null : f)), 200)} onChange={(e) => setName(e.target.value)} placeholder={reserve ? 'Needed' : 'Optional'} autoComplete="off" maxLength={80} /></Field>
        </div>
        {focus && ok && (sugg.data?.customers.length || 0) > 0 && (
          <ul aria-label="Customers who came before" ref={(el) => el?.scrollIntoView({ block: "nearest" })} className="flex flex-col gap-1 rounded-2xl bg-surface p-1.5">
            {sugg.data!.customers.map((c) => (
              <li key={`${c.phone}-${c.name}`}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setPhone((c.phone || '').replace(/\D/g, '').slice(-10)); setName(c.name || ''); setFocus(null); }}
                  className="flex min-h-[48px] w-full items-center gap-2 rounded-xl bg-card px-3 text-left">
                  <span className="min-w-0 flex-1 truncate font-semibold">{c.name || 'No name'}<small className="ml-2 font-medium text-text-secondary">{c.phone ? phoneFmt(c.phone) : ''}</small></span>
                  <small className="shrink-0 text-text-secondary">{c.visits} {c.visits === 1 ? 'visit' : 'visits'}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
        {known.data?.found && <p className="flex items-center gap-2 rounded-xl bg-green-50 px-3 py-2 text-sm font-semibold text-green-900"><Check size={16} className="shrink-0" />Came before: {known.data.visits} {known.data.visits === 1 ? 'visit' : 'visits'}, last on {dayLabel(known.data.last_visit || '')}</p>}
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
      {!reserve ? (
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-text-secondary">Did they pay already?<Hint id="paid" /></span>
          <ModeRow value={pay} onChange={(m) => { setPay(m); setPayPicked(true); }} allowNone picked tourId="paid" noneLabel="Pays when they finish" />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl border-2 border-green-600/60 bg-green-50 p-3.5 text-green-950">
            <b className="flex items-center text-base">Send a pay link (best)<Hint id="paylink" /></b>
            <p className="mt-0.5 text-sm">They open it, see this exact time{machines.length > 1 ? ` for all ${machines.length} machines` : ''}, and only have to pay. The seat is then theirs, they get a reminder, and you see their name here.</p>
            {typeof len === 'number' ? (
              <>
                <label className="mt-2 flex items-center gap-2 text-sm font-semibold">Keep the seat for
                  <select aria-label="How long the pay link keeps the seat" value={linkMins ?? 0} onChange={(e) => setLinkMins(Number(e.target.value) || null)} className="h-11 rounded-xl border border-border bg-card px-2 font-semibold">
                    <option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>1 hour</option><option value={180}>3 hours</option><option value={1440}>24 hours</option>
                  </select>
                </label>
                <p className="mt-1 text-xs">Not paid by then? The machine goes back to Khelo.</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" disabled={busy} onClick={() => reserveAndSend('whatsapp')} className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-[#1FA855] px-2 text-sm font-bold text-white disabled:opacity-60">Send on WhatsApp</button>
                  <button type="button" disabled={busy} onClick={() => reserveAndSend('copy')} className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-card px-2 text-sm font-bold disabled:opacity-60"><Copy size={16} />Copy link</button>
                </div>
              </>
            ) : <p className="mt-2 text-sm font-semibold">A pay link needs a fixed length, like 2 hr.</p>}
          </div>
          <div className="rounded-2xl bg-amber-50 p-3.5 text-amber-950">
            <b className="block">Hold without taking money</b>
            <p className="mt-0.5 text-sm">No money is taken. They may not come, and the machine stays blocked for nobody. It goes back to Khelo 15 minutes after their start time. Better to send the pay link above.</p>
            <button type="button" disabled={busy} onClick={() => go(false)} className="mt-2 flex h-12 items-center justify-center gap-2 rounded-xl bg-card px-4 font-semibold disabled:opacity-60"><Clock size={16} />Hold, no money</button>
          </div>
        </div>
      )}
      {machines.length === 1 && !busyNote && (
        <button type="button" disabled={busy} className="self-start text-sm font-semibold text-text-secondary underline underline-offset-4"
          onClick={async () => {
            try {
              await counterApi.setMachineWorking(setup.tier_id, first.no, false);
              onDone(`${first.label} marked not working. Khelo stops selling its seat.`, () => counterApi.setMachineWorking(setup.tier_id, first.no, true));
              onClose();
            } catch (e) { setErr(counterError(e)); }
          }}>{first.label} is broken? Mark it not working</button>
      )}
    </Sheet>
  );
}

/** A machine marked not working: say so, and put it back when it is fixed. */
export function OffSheet({ setup, machine, onClose, onDone }: { setup: CounterSetup; machine: CounterMachine; onClose: () => void; onDone: Done }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title={`${machine.label} · not working`} sub={setupLine(setup)} onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary-dark">{err}</p>}
          <button type="button" disabled={busy} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)] disabled:opacity-60"
            onClick={async () => {
              setBusy(true);
              try {
                await counterApi.setMachineWorking(setup.tier_id, machine.no, true);
                onDone(`${machine.label} is working again.`, () => counterApi.setMachineWorking(setup.tier_id, machine.no, false));
                onClose();
              } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
            }}><Check size={18} />It is fixed, mark working</button>
        </div>
      }>
      <p className="rounded-2xl bg-surface p-4 text-[15px]">Nobody can be started on it, and Khelo does not sell its seat. When it works again, tap the button below.</p>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ End and collect (also: still playing? / move / fix) */
export function EndSheet({ session, setup, onClose, onDone, onBookLater, coming }: { coming?: ComingItem[]; session: CounterSession; setup: CounterSetup; onClose: () => void; onDone: Done; onBookLater?: () => void }) {
  const [mode, setMode] = useState<Mode | 'split' | ''>('');
  const [cash, setCash] = useState('');
  const [upi, setUpi] = useState('');
  const [disc, setDisc] = useState('');
  const [reason, setReason] = useState('');
  const [showDisc, setShowDisc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [moving, setMoving] = useState(false);
  const [clearing, setClearing] = useState(false);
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
      help="end"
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
        <div className="flex justify-between text-[15px]"><span className="flex items-center">Bill<Hint id="bill" /></span><b>{rs(bill)}</b></div>
        {session.kind === 'open' && <p className="text-xs text-text-secondary">Billed by time played, rounded up to the next 15 min.</p>}
        {session.rate != null && <p className="text-xs font-semibold text-green-900">Special price {rs(session.rate)}/hr{session.rate_reason ? ` · ${session.rate_reason}` : ''}</p>}
        {session.paid > 0 && <div className="flex justify-between text-[15px] text-text-secondary"><span>Already paid</span><span>−{rs(session.paid)}</span></div>}
        <div className="mt-1 flex items-baseline justify-between border-t border-border pt-2"><span className="font-semibold">To collect</span><b className="font-display text-3xl">{rs(owes)}</b></div>
      </div>
      {onBookLater && <button type="button" className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-primary bg-card text-[15px] font-bold text-primary-dark" onClick={onBookLater}><CalendarClock size={17} />Book this machine for later</button>}
      {owes > 0 && (
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-text-secondary">How did they pay?<Hint id="howpaid" /></span>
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
        {!showDisc ? <span className="flex items-center gap-1"><button type="button" className="text-sm font-semibold text-primary-dark underline" onClick={() => setShowDisc(true)}>Give a discount</button><Hint id="discount" /></span> : (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Discount ₹"><input className={inputCls} inputMode="numeric" value={disc} onChange={(e) => setDisc(e.target.value.replace(/\D/g, ''))} /></Field>
            <Field label="Why (optional)"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} /></Field>
          </div>
        )}
      </div>
      {session.kind === 'timed' && (
        <div data-tour="change-time" className="flex flex-col gap-2">
          <span className="block text-sm font-semibold text-text-secondary">Time · now ends {fmt12(session.to)} · paid {rs(session.paid)} of {rs(session.bill)}<Hint id="changetime" /></span>
          {([
            ['Add time', [[15, '+15 min'], [30, '+30 min'], [60, '+1 hr']]],
            ['Added by mistake? Take it off', [[-15, '−15 min'], [-30, '−30 min']]],
          ] as const).map(([title, opts]) => (
            <div key={title} role="group" aria-label={title}>
              <span className="mb-1 block text-xs text-text-secondary">{title}</span>
              <div className="flex flex-wrap gap-2">
                {opts.map(([m, l]) => (
                  <button key={m} type="button" className={`h-11 rounded-xl px-4 text-sm font-semibold ${m < 0 ? 'bg-surface text-text-secondary' : 'bg-surface'}`}
                    onClick={async () => {
                      try {
                        const r = await counterApi.extend(session.id, m);
                        onDone(m > 0 ? `Added ${m} minutes. Now ends ${fmt12(r.to)}. Bill is ${rs(r.bill)}.` : `Took ${-m} minutes off. Now ends ${fmt12(r.to)}. Bill is ${rs(r.bill)}.${r.overpaid > 0 ? ` They paid ${rs(r.overpaid)} more than that: give ${rs(r.overpaid)} back.` : ''}`, () => counterApi.extend(session.id, -m));
                        onClose();
                      } catch (e) { setErr(counterError(e)); }
                    }}>{l}</button>
                ))}
              </div>
            </div>
          ))}
          <p className="text-xs text-text-secondary">Only time that has not been played yet can come off. If they paid for it already, you are told how much to give back.</p>
        </div>
      )}
      <ComingUp items={coming || []} />
      <div className="flex flex-wrap gap-2 border-t border-border pt-3">
        {free.length > 0 && <button type="button" className="h-11 rounded-xl bg-surface px-4 text-sm font-semibold" onClick={() => setMoving(!moving)}>Move to another machine</button>}
        <Hint id="move" />
      </div>
      {moving && (
        <div className="flex flex-wrap gap-2">{free.map((m) => <Opt key={m.no} onClick={async () => { try { await counterApi.move(session.id, m.no); onDone(`Moved to ${m.label}`); onClose(); } catch (e) { setErr(counterError(e)); } }}>{m.label}</Opt>)}</div>
      )}
      <div className="border-t border-border pt-3">
        {!clearing ? (
          <button type="button" className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm font-semibold text-primary-dark" onClick={() => setClearing(true)}>
            <Trash2 size={15} />Clear this slot
          </button>
        ) : (
          <div className="flex flex-col gap-2 rounded-xl bg-surface p-3">
            <p className="text-sm">Remove this entry and free the machine?{session.paid > 0 ? ` They already paid ${rs(session.paid)}: give it back yourself.` : ''} You can Undo for 10 seconds.</p>
            <div className="flex gap-2">
              <button type="button" className="h-11 flex-1 rounded-xl bg-primary text-sm font-bold text-white" onClick={async () => { try { await counterApi.remove(session.id); onDone('Slot cleared. The machine is free.', () => counterApi.restore(session.id)); onClose(); } catch (e) { setErr(counterError(e)); setClearing(false); } }}>Yes, clear it</button>
              <button type="button" className="h-11 flex-1 rounded-xl bg-card text-sm font-semibold" onClick={() => setClearing(false)}>Keep it</button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ A Khelo booking (amber tile) */
export function KheloSheet({ info, machine, setup, onClose, onDone, onBookLater, coming }: { onBookLater?: () => void; coming?: ComingItem[]; info: KheloInfo; machine: string; setup: CounterSetup; onClose: () => void; onDone: Done }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [mins, setMins] = useState(30);
  const suggested = Math.round((setup.price_per_hour * mins / 60) * info.seats);
  const [amount, setAmount] = useState<string | null>(null);          // null = follow the suggested price
  const [pay, setPay] = useState<Mode | ''>('');
  const amt = amount === null ? suggested : Number(amount) || 0;
  async function extend() {
    if (amt > 0 && !pay) { setErr('Tap how they paid for the extra time.'); return; }
    setBusy(true); setErr('');
    try {
      const r = await counterApi.extendKhelo(info.id, { minutes: mins, amount: amt || undefined, mode: amt > 0 ? (pay as Mode) : undefined });
      onDone(`Added ${mins} minutes for ${info.name || 'the customer'}. Now ends ${fmt12(r.to)}.${amt > 0 ? ` ${rs(amt)} collected · ${MODE_LABEL[pay as Mode]}.` : ''}`,
        async () => { await counterApi.extendKhelo(info.id, { minutes: -mins }); if (r.sale_id) await counterApi.removeSale(r.sale_id); });
      onClose();
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet help="khelo" title="Khelo booking" sub={<KBadge withText="Booked and paid on Khelo" />} onClose={onClose}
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
      {onBookLater && <button type="button" className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-primary bg-card text-[15px] font-bold text-primary-dark" onClick={onBookLater}><CalendarClock size={17} />Book this machine for later</button>}
      <ComingUp items={coming || []} />
      {info.checked_in && (
        <div data-tour="khelo-extend" className="flex flex-col gap-3 rounded-2xl border border-border p-3.5">
          <span className="text-sm font-semibold text-text-secondary">Playing longer?<Hint id="kextend" /></span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Extra time">
            {([[15, '+15 min'], [30, '+30 min'], [60, '+1 hr']] as const).map(([m, l]) => <Opt key={m} on={mins === m} onClick={() => { setMins(m); setAmount(null); setErr(''); }}>{l}</Opt>)}
          </div>
          <Field label="Collect ₹ (change it if you charge differently)">
            <input className={inputCls} inputMode="numeric" value={amount === null ? String(suggested) : amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </Field>
          <ModeRow value={pay} onChange={(m) => setPay(m)} />
          <button type="button" disabled={busy} onClick={extend} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-primary font-bold text-white disabled:opacity-60">
            Add {mins} min{amt > 0 ? ` · collect ${rs(amt)}` : ' · no charge'}
          </button>
          <p className="text-xs text-text-secondary">The money is yours: it goes into today’s sales here. Khelo takes nothing, and the customer is not asked to pay online.</p>
        </div>
      )}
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
    <Sheet help="held" title={`${who ? 'Reserved' : 'Held'} · ${session.machine}`} sub={`${isToday ? '' : `${dayLabel(session.date)} · `}${fmt12(session.from)} – ${fmt12(session.to)}`} onClose={onClose}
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
  const items = useMemo(() => menu.data?.items || [], [menu.data]);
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
  const [sec, setSec] = useState<string | null>(null);
  const sections = useMemo(() => Array.from(new Set(items.map((x) => x.section).filter((v): v is string => !!v))), [items]);
  const found = typed ? items.filter((x) => matches(x, typed) && x !== known).slice(0, 12) : sec ? items.filter((x) => x.section === sec) : sections.length ? [] : items.slice(0, 8);
  const unit = Number(price) || 0;
  const total = unit * qty;
  const off = known && unit > 0 && unit < known.price ? known.price - unit : 0;

  function pick(x: MenuItem) { setItem(x.name); setPrice(String(x.price)); setCat(x.category); setQty(1); setSec(null); }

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
    <Sheet help="sale" title="Food / other sale" sub="Goes into today’s total and the Excel." onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {err && <p role="alert" className="text-sm font-semibold text-primary-dark">{err}</p>}
          <button type="button" disabled={busy || total <= 0} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)] disabled:opacity-50" onClick={add}>Add {total > 0 ? rs(total) : ''}</button>
        </div>
      }>
      <Field label="What was it? (type to search your menu)">
        <input autoFocus data-tour="menu-search" className={inputCls} value={item} maxLength={60} placeholder="e.g. Cold coffee" autoComplete="off"
          onChange={(e) => { setItem(e.target.value); const m = items.find((x) => x.name.toLowerCase() === e.target.value.trim().toLowerCase()); if (m) pick(m); }} />
      </Field>
      {!typed && !sec && sections.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Menu sections">
          {sections.map((v) => <button key={v} type="button" onClick={() => setSec(v)} className="min-h-[44px] rounded-xl bg-surface px-3 text-sm font-semibold">{v}</button>)}
        </div>
      )}
      {sec && !typed && <button type="button" onClick={() => setSec(null)} className="self-start rounded-xl px-1 py-1 text-sm font-bold text-primary-dark underline underline-offset-4">All sections</button>}
      {found.length > 0 && (
        <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto" aria-label="Your menu">
          {found.map((x) => <button key={x.id} type="button" onClick={() => pick(x)} className="flex min-h-[48px] items-center justify-between gap-2 rounded-xl bg-surface px-3 text-left text-sm font-semibold"><span className="min-w-0">{x.name}{typed && x.section ? <small className="block font-medium text-text-secondary">{x.section}</small> : null}</span><b className="shrink-0 text-text-secondary">{rs(x.price)}</b></button>)}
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
      <span className="flex items-center gap-1"><button type="button" data-tour="menu-edit" onClick={() => setView('menu')} className="self-start rounded-xl px-1 py-2 text-sm font-bold text-primary-dark underline underline-offset-4">Edit my menu ({items.length})</button><Hint id="menu" /></span>
    </Sheet>
  );
}

const matches = (x: MenuItem, q: string) => q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => `${x.name} ${x.section || ''}`.toLowerCase().includes(t));

function MenuManager({ items, onBack, onClose }: { items: MenuItem[]; onBack: () => void; onClose: () => void }) {
  const [list, setList] = useState(items);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [section, setSection] = useState('');
  const [cat, setCat] = useState<MenuItem['category']>('food');
  const [find, setFind] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const p = Number(price) || 0;
  const sections = useMemo(() => Array.from(new Set(list.map((x) => x.section).filter((v): v is string => !!v))), [list]);
  const shown = useMemo(() => (find.trim() ? list.filter((x) => matches(x, find)) : list), [list, find]);
  function reset() { setEditId(null); setName(''); setPrice(''); }
  async function save() {
    setBusy(true); setErr('');
    try {
      const r = await counterApi.menuSave({ name: name.trim(), price: p, category: cat, section: section.trim() || null }, editId || undefined);
      setList((l) => [...l.filter((x) => x.id !== r.id), r].sort((a, b) => (a.section || '').localeCompare(b.section || '') || a.name.localeCompare(b.name)));
      reset();
    } catch (e) { setErr(counterError(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet help="menusearch" title="My menu" sub={`${list.length} items. Search, then tap the pencil to change a name or price.`} onClose={onClose}
      footer={<button type="button" onClick={onBack} className="h-14 rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)]">Done, back to the sale</button>}>
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
        <input aria-label="Search the menu" type="search" className={`${inputCls} pl-9`} value={find} placeholder="Search, e.g. fried rice chicken" onChange={(e) => setFind(e.target.value)} />
      </div>
      <div ref={formRef} className="rounded-2xl bg-surface p-3">
        <b className="mb-2 block text-sm">{editId ? 'Change this item' : 'Add a new item'}</b>
        <div className="grid grid-cols-[1fr_110px] gap-2">
          <input aria-label="Item name" className={inputCls} value={name} maxLength={60} placeholder="Item name" onChange={(e) => setName(e.target.value)} />
          <input aria-label="Price" className={inputCls} inputMode="numeric" value={price} placeholder="₹ price" onChange={(e) => setPrice(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </div>
        <input aria-label="Section" list="menu-sections" className={`${inputCls} mt-2`} value={section} maxLength={30} placeholder="Section, e.g. Pizza (optional)" onChange={(e) => setSection(e.target.value)} />
        <datalist id="menu-sections">{sections.map((v) => <option key={v} value={v} />)}</datalist>
        <div className="mt-2 flex flex-wrap gap-2">{(['food', 'drinks', 'other'] as const).map((c) => <Opt key={c} on={cat === c} onClick={() => setCat(c)}>{c[0].toUpperCase() + c.slice(1)}</Opt>)}</div>
        {err && <p role="alert" className="mt-2 text-sm font-semibold text-primary-dark">{err}</p>}
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={busy || !name.trim() || p <= 0} onClick={save} className="h-12 flex-1 rounded-xl bg-primary font-bold text-white disabled:opacity-50">{editId ? 'Save change' : 'Add to menu'}</button>
          {editId && <button type="button" onClick={reset} className="h-12 rounded-xl px-3 font-semibold text-text-secondary">Cancel</button>}
        </div>
      </div>
      {list.length === 0 && <p className="text-sm text-text-secondary">Nothing here yet. Add your first item above.</p>}
      {list.length > 0 && shown.length === 0 && <p className="text-sm text-text-secondary">Nothing matches “{find}”. Add it above if it is new.</p>}
      <ul className="flex flex-col gap-1.5">
        {shown.map((x, i) => (
          <li key={x.id}>
            {x.section && x.section !== shown[i - 1]?.section && <p className="px-1 pb-1 pt-2 text-xs font-bold uppercase tracking-wide text-text-secondary">{x.section}</p>}
            <div className="flex min-h-[52px] items-center gap-2 rounded-xl bg-surface px-3">
              <span className="min-w-0 flex-1 font-semibold leading-tight">{x.name}</span>
              <b className="num">{rs(x.price)}</b>
              <button type="button" aria-label={`Change ${x.name}`} onClick={() => { setEditId(x.id); setName(x.name); setPrice(String(x.price)); setCat(x.category); setSection(x.section || ''); formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-card"><Pencil size={15} /></button>
              <button type="button" aria-label={`Remove ${x.name}`} onClick={async () => { try { await counterApi.menuDrop(x.id); setList((l) => l.filter((y) => y.id !== x.id)); } catch (e) { setErr(counterError(e)); } }} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-card"><Trash2 size={15} /></button>
            </div>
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
    <Sheet help="edit" title="Fix this entry" sub={`${row.machine} · ${fmt12(row.from)} – ${fmt12(row.to)} · ${rs(row.amount)}`} onClose={onClose}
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
    <Sheet help="hold" title="Hold for an event" sub="Take machines off the table for a stretch of time." onClose={onClose}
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
    <Sheet help="rename" title="Rename" sub={`${setup.name} · ${rs(setup.price_per_hour)}/hr`} onClose={onClose}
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
