'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, Check, ChevronDown, Download, GraduationCap, Lock, MessageCircle, MoreHorizontal, Pencil, Phone, Plus, Search, Tag, Undo2, Users, X } from 'lucide-react';
import { counterApi, counterError, counterErrorCode, type CounterMachine, type CounterSession, type CounterSetup, type DayRow } from '@/lib/api/counter';
import { downloadDayWorkbook } from './counterExcel';
import { EditSheet, EndSheet, HeldSheet, HoldSheet, KheloSheet, OffSheet, RenameSheet, SaleSheet, StartSheet } from './Sheets';
import { HelpButton, LearnSheet, TourOverlay, lessonIndex, type TourControls } from './CounterTour';
import { Hint, HintContext } from './Hint';
import { AlertsPrompt } from './AlertsPrompt';
import { KheloAlerts } from './KheloAlerts';
import { HalfWayCheck } from './HalfWayCheck';
import { LeaveCheck } from './LeaveCheck';
import { KBadge, type ComingItem, Opt, SetupIcon, dayLabel, dur, fmt12, confirmMessage, inputCls, payLinkUrl, phoneFmt, rs, shareLink, addDaysIso, todayIso, waUrl } from './ui';

type View = 'floor' | 'upcoming' | 'list' | 'close';
type SheetState =
  | { t: 'start'; setup: CounterSetup; machines: CounterMachine[]; later?: { note: string } }
  | { t: 'end'; setup: CounterSetup; session: CounterSession }
  | { t: 'khelo'; machine: CounterMachine; setup: CounterSetup }
  | { t: 'held'; session: CounterSession }
  | { t: 'off'; setup: CounterSetup; machine: CounterMachine }
  | { t: 'edit'; row: DayRow }
  | { t: 'sale' }
  | { t: 'hold'; preset?: string }
  | { t: 'rename'; setup: CounterSetup }
  | { t: 'learn' };

const TILE: Record<string, string> = {
  free: 'border-green-600/40 bg-green-50 text-green-900',
  playing: 'border-primary/50 bg-primary/10 text-text-primary',
  timeup: 'border-primary bg-primary/15 animate-pulse text-text-primary',
  held: 'border-dashed border-amber-600/60 bg-amber-50 text-amber-900',
  event: 'border-dashed border-text-secondary/60 bg-surface text-text-primary',
  khelo: 'border-amber-600/60 bg-amber-100 text-amber-950',
  playing_khelo: 'border-primary/50 bg-primary/10 text-text-primary',
  off: 'border-border bg-surface text-text-secondary opacity-70',
};

function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => { const id = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(id); }, [ms]);
}

/** Seconds left on a timed session, or null when there is no fixed end (open, day pass, held). */
function leftSecs(s: CounterSession | null): number | null {
  if (!s || s.kind !== 'timed' || !s.started_at || !s.planned_minutes) return null;
  return Math.floor(s.planned_minutes * 60 - (Date.now() - new Date(s.started_at).getTime()) / 1000);
}

function elapsed(startIso: string | null) {
  if (!startIso) return '';
  const s = Math.max(0, Math.floor((Date.now() - new Date(startIso).getTime()) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`;
}

export function CounterScreen() {
  const qc = useQueryClient();
  const [checkingIn, setCheckingIn] = useState<string | null>(null);
  const [view, setView] = useState<View>('floor');
  useEffect(() => { try { if (new URLSearchParams(window.location.search).get('tab') === 'later') setView('upcoming'); } catch { /* ignore */ } }, []);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<{ tier: string; no: number }[]>([]);
  const [toast, setToast] = useState<{ msg: string; undo?: () => Promise<unknown>; id: number } | null>(null);
  const [tour, setTour] = useState<number | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'due' | 'khelo' | 'play'>('all');
  const [counted, setCounted] = useState('');
  const [closeErr, setCloseErr] = useState('');
  const [unpaidAsk, setUnpaidAsk] = useState(false);   // the server listed customers who still owe: close anyway?
  useTick(1000);


  const floor = useQuery({ queryKey: ['counter', 'floor'], queryFn: counterApi.floor, refetchInterval: 15_000, refetchOnWindowFocus: true });
  const day = useQuery({ queryKey: ['counter', 'day'], queryFn: () => counterApi.day(), refetchInterval: 15_000, refetchOnWindowFocus: true });
  const upcoming = useQuery({ queryKey: ['counter', 'upcoming'], queryFn: counterApi.upcoming, refetchInterval: 60_000 });
  const refresh = useCallback(() => { qc.invalidateQueries({ queryKey: ['counter'] }); }, [qc]);

  const say = useCallback((msg: string, undo?: () => Promise<unknown>) => {
    const id = Date.now();
    setToast({ msg, undo, id });
    refresh();
    setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), 10_000);
  }, [refresh]);

  const setups = floor.data?.setups || [];
  // Consoles first, big PC rooms last: a café with 20 PCs should not push its PS5s off the screen.
  const isPcSetup = (x: CounterSetup) => (x.platform || '').toLowerCase() === 'pc' || /(pc|rtx)|gaming pc/i.test(x.name);
  const shown = useMemo(() => [...setups.filter((x) => !isPcSetup(x)), ...setups.filter(isPcSetup)], [setups]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each setup folds away. A big PC room (6+) starts folded; the choice is remembered on this device.
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  useEffect(() => { try { setOpenMap(JSON.parse(localStorage.getItem('counter_open_setups_v1') || '{}')); } catch { /* ignore */ } }, []);
  const isOpen = (x: CounterSetup) => openMap[x.tier_id] ?? !(isPcSetup(x) && x.machines.length >= 6);
  const toggleOpen = (x: CounterSetup) => setOpenMap((m) => {
    const n = { ...m, [x.tier_id]: !isOpen(x) };
    try { localStorage.setItem('counter_open_setups_v1', JSON.stringify(n)); } catch { /* ignore */ }
    return n;
  });
  const nowMin = floor.data?.now_min ?? 0;
  const allMachines = useMemo(() => setups.flatMap((s) => s.machines.map((m) => ({ s, m }))), [setups]);
  const firstOf = (state: string) => allMachines.find((x) => x.m.state === state);

  const controls: TourControls = {
    view: (v) => setView(v),
    closeSheet: () => setSheet(null),
    openStart: () => { const f = firstOf('free'); if (f) setSheet({ t: 'start', setup: f.s, machines: [f.m] }); },
    openEnd: () => { const f = allMachines.find((x) => (x.m.state === 'playing' || x.m.state === 'timeup') && x.m.session); if (f?.m.session) setSheet({ t: 'end', setup: f.s, session: f.m.session }); },
    openKhelo: () => { const f = firstOf('khelo'); if (f) setSheet({ t: 'khelo', machine: f.m, setup: f.s }); },
    openEdit: () => { const r = day.data?.rows.find((x) => x.kind === 'session' && x.status === 'finished'); if (r) setSheet({ t: 'edit', row: r }); },
    openSale: () => setSheet({ t: 'sale' }),
    setFrom: () => undefined,
  };

  /** A "Show me how" button on an ⓘ: close whatever is open, then run that lesson. */
  const learn = useCallback((id: string) => {
    const i = lessonIndex(id);
    if (i < 0) return;
    setSheet(null);
    setTimeout(() => setTour(i), 300);
  }, []);
  const hintCtx = useMemo(() => ({ learn }), [learn]);

  // First visit: offer the 1-minute tour once.
  const [welcome, setWelcome] = useState(false);
  useEffect(() => { try { if (!localStorage.getItem('counter_welcome_v1')) setWelcome(true); } catch { /* private window */ } }, []);
  const hideWelcome = () => { setWelcome(false); try { localStorage.setItem('counter_welcome_v1', '1'); } catch { /* ignore */ } };

  /** Everything booked on this machine (and paid Khelo bookings on its setup) from now on, soonest first. */
  function comingFor(s: CounterSetup, m: CounterMachine): ComingItem[] {
    const u = upcoming.data;
    const out: ComingItem[] = [];
    (u?.reservations || []).filter((r) => r.tier_id === s.tier_id && r.machine === m.label).forEach((r) => out.push({ key: `r${r.id}`, khelo: r.pay?.state === 'paid', name: r.name, date: r.date, from: r.from, to: r.to, note: r.pay?.state === 'paid' ? 'paid on Khelo' : 'reserved' }));
    (u?.bookings || []).filter((b) => b.setup === s.name).forEach((b) => out.push({ key: `b${b.id}`, khelo: true, name: b.name, date: b.date, from: b.from, to: b.to, note: `${b.seats} seat${b.seats > 1 ? 's' : ''}, any ${s.name}` }));
    if (s.upcoming_khelo.length) s.upcoming_khelo.forEach((k) => { if (!out.some((o) => o.key === `b${k.id}`) && !out.some((o) => o.from === k.from && o.name === k.name)) out.push({ key: `k${k.id}`, khelo: true, name: k.name, date: today, from: k.from, to: k.to, note: `any ${s.name}` }); });
    return out.sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from));
  }

  function tapMachine(s: CounterSetup, m: CounterMachine) {
    if (selecting) {
      if (!['free', 'playing', 'timeup', 'held'].includes(m.state)) return;   // busy ones can still be reserved for later
      setPicked((p) => (p.some((x) => x.tier === s.tier_id && x.no === m.no) ? p.filter((x) => !(x.tier === s.tier_id && x.no === m.no)) : [...p.filter((x) => x.tier === s.tier_id), { tier: s.tier_id, no: m.no }]));
      return;
    }
    if (m.state === 'free') setSheet({ t: 'start', setup: s, machines: [m] });
    else if ((m.state === 'playing' || m.state === 'timeup') && m.session) setSheet({ t: 'end', setup: s, session: m.session });
    else if (m.state === 'khelo' && m.khelo) setSheet({ t: 'khelo', machine: m, setup: s });
    else if (m.state === 'playing_khelo' && m.khelo) setSheet({ t: 'khelo', machine: m, setup: s });
    else if (m.state === 'held' && m.session) setSheet({ t: 'held', session: m.session });
    else if (m.state === 'event') setView('upcoming');
    else if (m.state === 'off') setSheet({ t: 'off', setup: s, machine: m });
  }

  async function closeDay(acceptUnpaid: boolean) {
    if (!tally) return;
    setCloseErr(''); setUnpaidAsk(false);
    try {
      // The drawer also holds money taken ahead for later slots; that is not today's cash.
      const r = await counterApi.closeDay({ counted_cash: Math.max(0, Number(counted) - tally.advance_held), accept_unpaid: acceptUnpaid });
      say(r.difference === 0 ? 'Day closed. Cash matches.' : `Day closed. ${r.difference < 0 ? 'Short' : 'Extra'} ${rs(Math.abs(r.difference))}.`);
    } catch (e) {
      setCloseErr(counterError(e));
      setUnpaidAsk(counterErrorCode(e) === 'UNPAID');
    }
  }

  function startGroup() {
    const tierId = picked[0]?.tier;
    const s = setups.find((x) => x.tier_id === tierId);
    if (!s) return;
    const ms = s.machines.filter((m) => picked.some((p) => p.tier === tierId && p.no === m.no));
    const busy = ms.filter((m) => m.state !== 'free');
    const until = busy.map((m) => m.session?.to || '').filter(Boolean).sort().pop();
    setSheet({ t: 'start', setup: s, machines: ms, later: busy.length ? { note: `${busy.map((m) => m.label).join(', ')} ${busy.length > 1 ? 'are' : 'is'} busy${until ? ` until ${fmt12(until)}` : ' now'}. Pick the time you want them from.` } : undefined });
    setSelecting(false); setPicked([]);
  }

  function openRow(r: DayRow) {
    if (r.kind !== 'session') return;
    const fm = allMachines.find((x) => x.m.session?.id === r.id);
    if (r.status === 'playing' && fm?.m.session) setSheet({ t: 'end', setup: fm.s, session: fm.m.session });
    else if (r.status === 'held' && fm?.m.session) setSheet({ t: 'held', session: fm.m.session });
    else setSheet({ t: 'edit', row: r });
  }

  const tally = day.data?.tally;
  const firstTile = useMemo(() => ({
    free: allMachines.find((x) => x.m.state === 'free')?.m,
    playing: allMachines.find((x) => x.m.state === 'playing' || x.m.state === 'timeup')?.m,
    khelo: allMachines.find((x) => x.m.state === 'khelo')?.m,
  }), [allMachines]);
  const free = allMachines.filter((x) => x.m.state === 'free').length;
  const playing = allMachines.filter((x) => x.m.state === 'playing' || x.m.state === 'timeup').length;
  const stillPlaying = (day.data?.rows || []).some((r) => r.kind === 'session' && r.status === 'playing');

  if (floor.isLoading) return <div className="p-6 text-text-secondary">Loading the Counter…</div>;
  if (floor.error) return <div className="p-6"><p className="font-semibold">The Counter could not load.</p><p className="text-sm text-text-secondary">{counterError(floor.error)}</p><button className="mt-3 rounded-xl bg-primary px-4 py-2 font-bold text-white" onClick={refresh}>Try again</button></div>;
  if (!setups.length) return <div className="p-6"><h1 className="font-display text-2xl font-bold">Counter</h1><p className="mt-2 text-text-secondary">Add a setup under Setups &amp; prices first. Then your machines show up here.</p></div>;

  // Paid customers still to arrive, today and tomorrow (Khelo bookings and paid pay links), soonest first.
  const nowHHMM = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  const today = todayIso();
  const tomorrow = addDaysIso(today, 1);
  const comingToday = [
    ...(upcoming.data?.bookings || []).map((b) => ({ key: b.id, bookingId: b.id, date: b.date, name: b.name, from: b.from, to: b.to })),
    ...(upcoming.data?.reservations || []).filter((r) => r.pay?.state === 'paid').map((r) => ({ key: r.id, bookingId: r.pay?.booking_id || '', date: r.date, name: r.name, from: r.from, to: r.to })),
  ].filter((c) => (c.date === today && c.to > nowHHMM) || c.date === tomorrow).sort((x, y) => (x.date + x.from).localeCompare(y.date + y.from));

  return (
    <HintContext.Provider value={hintCtx}>
    <div className="mx-auto w-full max-w-[1100px] px-4 pb-28 pt-4 md:pb-10">
      <header className="flex flex-wrap items-center gap-3">
        <div className="mr-auto min-w-0">
          <h1 className="font-display text-2xl font-bold leading-tight">Counter<Hint id="counter" className="ml-1" /></h1>
          <p className="truncate text-sm text-text-secondary">{floor.data?.cafe.name}</p>
        </div>
        <HelpButton onClick={() => setSheet({ t: 'learn' })} />
      </header>

      <AlertsPrompt />
      <KheloAlerts />

      {welcome && (
        <div className="mt-3 flex items-center gap-2.5 rounded-2xl border border-border bg-card px-3.5 py-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary-dark"><GraduationCap size={18} aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-[15px] font-bold leading-tight">New here?</p>
            <p className="text-[13px] leading-snug text-text-secondary">Take the tour.</p>
          </div>
          <button type="button" onClick={() => { hideWelcome(); learn('tour'); }} className="h-11 shrink-0 rounded-xl bg-primary px-4 font-bold text-white">Start</button>
          <button type="button" onClick={hideWelcome} aria-label="Not now" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-text-secondary hover:bg-surface"><X size={18} aria-hidden /></button>
        </div>
      )}

      <div role="tablist" className="mt-3 flex w-full rounded-full bg-surface p-1" data-tour="tabs">
        {([['floor', 'Live'], ['upcoming', 'Later'], ['list', 'Today'], ['close', 'Close day']] as [View, string][]).map(([v, l]) => {
          const n = v === 'upcoming' ? (upcoming.data?.reservations.length || 0) + (upcoming.data?.events.length || 0) + (upcoming.data?.bookings.length || 0) : 0;
          return (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`h-11 min-w-0 flex-1 whitespace-nowrap rounded-full px-1 text-sm font-semibold sm:px-4 sm:text-[15px] ${view === v ? 'bg-card shadow-sm' : 'text-text-secondary'}`}>
              {l}{n > 0 && <span className="ml-1.5 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-bold text-white">{n}</span>}
            </button>
          );
        })}
      </div>

      {view === 'floor' && (
        <>
          <div data-tour="chips" className="mt-3 flex flex-wrap gap-2 text-sm">
            <span className="flex min-h-11 flex-1 basis-[calc(50%-0.25rem)] items-center justify-center sm:basis-0 rounded-xl bg-green-100 px-3 font-semibold text-green-900"><b className="mr-1 text-base">{free}</b> free</span>
            <span className="flex min-h-11 flex-1 basis-[calc(50%-0.25rem)] items-center justify-center sm:basis-0 gap-1 rounded-xl bg-primary/10 px-3 font-semibold text-primary-dark"><b className="mr-0.5 text-base">{playing}</b> playing<Hint id="colours" /></span>
            {tally && tally.still_to_collect > 0 && <button type="button" onClick={() => setView('close')} className="flex min-h-11 flex-1 basis-[calc(50%-0.25rem)] items-center justify-center sm:basis-0 rounded-xl bg-amber-100 px-3 font-semibold text-amber-950"><b className="mr-1 text-base">{rs(tally.still_to_collect)}</b> to collect</button>}
            {tally && <button type="button" aria-label="See today's money, cash UPI and card" onClick={() => setView('list')} className="flex min-h-11 flex-1 basis-[calc(50%-0.25rem)] items-center justify-center sm:basis-0 rounded-xl border border-border bg-card px-3 font-semibold"><span className="mr-1 text-text-secondary">Today</span><b className="text-base">{rs(tally.total)}</b></button>}
          </div>
          <HalfWayCheck setups={setups} say={say} />
          <LeaveCheck setups={setups} say={say} />
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="relative"><button data-tour="sale-btn" aria-label="Food / other sale" className="flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-card px-1 text-[13px] font-semibold leading-tight" onClick={() => setSheet({ t: 'sale' })}><Plus size={16} />Food / sale</button></div>
            <div className="relative"><button data-tour="hold-btn" aria-label="Hold for an event" className="flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-card px-1 text-[13px] font-semibold leading-tight" onClick={() => setSheet({ t: 'hold' })}><CalendarClock size={16} />Event hold</button></div>
            <div className="relative"><button data-tour="group-btn" aria-label={selecting ? 'Cancel group' : 'Start several machines'} className={`flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[13px] font-semibold leading-tight ${selecting ? 'bg-primary text-white' : 'border border-border bg-card'}`} onClick={() => { setSelecting(!selecting); setPicked([]); }}><Users size={16} />{selecting ? 'Cancel' : 'Several at once'}</button></div>
          </div>
          {comingToday.length > 0 && (
            <div className="mt-3 rounded-2xl border border-green-600/50 bg-green-50 p-3 text-green-950">
              <div className="flex items-center justify-between gap-2 text-sm font-bold"><span className="flex items-center">Paid and coming up<Hint id="coming" /></span><button type="button" onClick={() => setView('upcoming')} className="text-xs font-semibold underline decoration-dotted underline-offset-4">See all</button></div>
              <ul className="mt-1.5 space-y-1.5">
                {comingToday.slice(0, 3).map((c) => (
                  <li key={c.key} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0"><b className="block truncate">{c.name || 'Customer'}</b><span className="text-xs">{c.date === today ? '' : 'Tomorrow · '}{fmt12(c.from)} – {fmt12(c.to)}</span></span>
                    {c.date === today ? <button type="button" disabled={!c.bookingId || checkingIn === c.key} aria-label={`Check in ${c.name || 'customer'}`} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 font-bold text-white disabled:opacity-60"
                      onClick={async () => {
                        if (!c.bookingId) return;
                        setCheckingIn(c.key);
                        try { await counterApi.checkin(c.bookingId); say(`${c.name || 'Customer'} checked in`); refresh(); } catch (e) { say(counterError(e)); } finally { setCheckingIn(null); }
                      }}><Check size={16} />Check in</button> : <span className="shrink-0 rounded-full bg-green-100 px-2.5 py-1 text-xs font-bold text-green-900">Paid</span>}
                  </li>
                ))}
              </ul>
              {comingToday.length > 3 && <button type="button" onClick={() => setView('upcoming')} className="mt-1 text-xs font-semibold underline decoration-dotted underline-offset-4">+{comingToday.length - 3} more</button>}
            </div>
          )}
          {selecting && <button disabled={!picked.length} className="mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 font-bold text-white disabled:opacity-50" onClick={startGroup}>{picked.length ? `Continue with ${picked.length} machine${picked.length > 1 ? 's' : ''}` : 'Tap the machines you want'}</button>}
          {shown.map((s) => {
            const fc = s.machines.filter((m) => m.state === 'free').length;
            const open = isOpen(s);
            const pcRoom = isPcSetup(s);
            return (
              <section key={s.tier_id} className="mt-5">
                <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <button type="button" aria-expanded={open} aria-label={`${open ? 'Fold' : 'Open'} ${s.name}`} onClick={() => toggleOpen(s)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-surface text-text-secondary"><ChevronDown size={18} className={`transition-transform ${open ? '' : '-rotate-90'}`} /></button>
                  <SetupIcon setup={s} className="h-6 w-6 shrink-0 text-text-secondary" />
                  <h2 className="min-w-0 flex-1 basis-[9rem] font-display text-lg font-bold leading-tight">{s.name}{s.model && s.model.trim().toLowerCase() !== s.name.trim().toLowerCase() && <small className="ml-2 text-sm font-medium text-text-secondary">{s.model}</small>}</h2>
                  <span className="shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-sm font-semibold">{rs(s.price_per_hour)}<small className="font-medium text-text-secondary">/hr</small></span>
                  {s === shown[0] && <Hint id="setup" />}
                  <span className="ml-auto shrink-0 text-sm text-text-secondary">{fc} free of {s.machines.length}</span>
                  <div className="relative shrink-0">
                    <button type="button" aria-label={`Options for ${s.name}`} aria-haspopup="menu" aria-expanded={menuFor === s.tier_id} onClick={() => setMenuFor(menuFor === s.tier_id ? null : s.tier_id)} className="grid h-11 w-11 place-items-center rounded-full bg-surface"><MoreHorizontal size={18} /></button>
                    {menuFor === s.tier_id && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setMenuFor(null)} />
                        <div role="menu" className="absolute right-0 z-20 mt-1 w-60 rounded-2xl border border-border bg-card p-1.5 shadow-xl">
                          <button role="menuitem" className="flex h-12 w-full items-center gap-2.5 rounded-xl px-3 text-left font-semibold hover:bg-surface" onClick={() => { setMenuFor(null); setSheet({ t: 'rename', setup: s }); }}><Pencil size={16} />Rename</button>
                          <a role="menuitem" href="/owner/tiers" className="flex h-12 w-full items-center gap-2.5 rounded-xl px-3 font-semibold hover:bg-surface"><Tag size={16} />Change price</a>
                          <button role="menuitem" className="flex h-12 w-full items-center gap-2.5 rounded-xl px-3 text-left font-semibold hover:bg-surface" onClick={() => { setMenuFor(null); setSheet({ t: 'hold', preset: s.tier_id }); }}><CalendarClock size={16} />Hold for an event</button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
                {!open && (
                  <button type="button" onClick={() => toggleOpen(s)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2 text-left">
                    <span className="font-semibold text-success">{pcRoom ? 'Always open for booking' : `${fc} free now`}</span>
                    <span className="text-sm text-text-secondary">{pcRoom ? `${s.machines.length} PCs · tap to see each` : 'Tap to open'}</span>
                  </button>
                )}
                <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 ${open ? '' : 'hidden'}`}>
                  {s.machines.map((m) => {
                    const chosen = picked.some((p) => p.tier === s.tier_id && p.no === m.no);
                    const kind = m.state === 'free' ? 'free' : m.state === 'playing' || m.state === 'timeup' ? 'playing' : m.state === 'khelo' ? 'khelo' : null;
                    const tourAttr = kind && firstTile[kind] === m ? `tile-${kind}` : undefined;
                    const left = m.state === 'playing' ? leftSecs(m.session) : null;
                    const soon = left !== null && left <= 600 && left > 0;
                    const canExtend = (m.state === 'playing' || m.state === 'timeup') && m.session?.kind === 'timed' && !(m.session.half_way && (m.session.room ?? 0) < 30);   // no +30 when the next slot is taken
                    return (
                      <div key={m.no} className="relative">
                        <button type="button" onClick={() => tapMachine(s, m)}
                          data-tour={tourAttr}
                          aria-label={`${m.label}, ${m.state}`}
                          className={`relative flex min-h-[116px] w-full flex-col items-start gap-1 rounded-2xl border-2 p-3 text-left transition active:scale-[0.98] ${TILE[m.state]} ${soon ? '!border-amber-500 ring-4 ring-amber-400/40' : ''} ${chosen ? '!border-primary ring-4 ring-primary/25' : ''}`}>
                          <div className="flex w-full items-center gap-2"><SetupIcon setup={s} className="h-5 w-5 shrink-0 text-text-secondary" /><span className="min-w-0 break-words font-display font-bold leading-tight [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden">{m.label}</span>{(m.khelo) && <span className="ml-auto"><KBadge /></span>}</div>
                          <TileBody m={m} />
                        </button>
                        {canExtend && m.session && (
                          <button type="button" aria-label={`Add 30 minutes to ${m.label}`} className="absolute bottom-2 right-2 h-10 rounded-full bg-card px-3 text-sm font-bold text-primary-dark shadow ring-1 ring-border active:scale-95"
                            onClick={async () => { try { const sid = m.session!.id; const r = await counterApi.extend(sid, 30); say(`Added 30 minutes to ${m.label}. Now ends ${fmt12(r.to)}.`, () => counterApi.extend(sid, -30)); } catch (e) { say(counterError(e)); } }}>+30</button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {s.upcoming_khelo.length > 0 && <p className="mt-2 text-sm text-text-secondary"><KBadge /> Coming later: {s.upcoming_khelo.map((u) => `${u.name || 'Customer'} ${fmt12(u.from)}`).join(', ')}</p>}
              </section>
            );
          })}
        </>
      )}

      {view === 'upcoming' && (
        <UpcomingView cafeId={floor.data?.cafe.id || ''} cafeName={floor.data?.cafe.name || 'the café'} say={say} data={upcoming.data} loading={upcoming.isLoading} onHold={() => setSheet({ t: 'hold' })}
          onRemoveRes={async (id) => { try { await counterApi.remove(id); say('Reservation removed. The seat is back on Khelo.', () => counterApi.restore(id)); } catch (e) { say(counterError(e)); } }}
          onCancelEvent={async (id) => { try { await counterApi.dropHold(id); say('Hold cancelled. Customers can book those machines again.'); } catch (e) { say(counterError(e)); } }} />
      )}

      {view === 'list' && day.data && (
        <ListView day={day.data} q={q} setQ={setQ} filter={filter} setFilter={setFilter} onOpen={openRow} />
      )}

      {view === 'close' && day.data && tally && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <TallyCard t={tally} />
          <section className="rounded-2xl border border-border bg-card p-4">
            <h2 className="font-display text-lg font-bold">Count the drawer<Hint id="count" className="ml-1" /></h2>
            <p className="text-sm text-text-secondary">Cash the Counter expects: <b>{rs(tally.cash)}</b>{tally.advance_held > 0 ? ` (+ ${rs(tally.advance_held)} taken in advance for later slots)` : ''}</p>
            <input data-tour="count-cash" className={`${inputCls} mt-3`} inputMode="numeric" placeholder="Cash you counted ₹" value={counted} onChange={(e) => setCounted(e.target.value.replace(/\D/g, ''))} />
            {counted !== '' && (() => { const d = Number(counted) - tally.cash - tally.advance_held; return <p className={`mt-2 font-bold ${d === 0 ? 'text-green-700' : 'text-primary-dark'}`}>{d === 0 ? 'Spot on.' : d < 0 ? `Short by ${rs(-d)}` : `Extra ${rs(d)}`}</p>; })()}
            {tally.still_to_collect > 0 && <p className="mt-2 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{rs(tally.still_to_collect)} is still to collect (below). It is in the total but not in the drawer.</p>}
            <div className="mt-3 flex flex-col gap-2">
              <div className="flex items-center gap-1"><button data-tour="excel" className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-surface font-semibold" onClick={() => downloadDayWorkbook(day.data!, counted === '' ? null : Math.max(0, Number(counted) - tally.advance_held), floor.data?.cafe.name)}><Download size={16} />Download Excel</button><Hint id="excel" /></div>
              <div className="flex items-center gap-1"><button data-tour="close-day" disabled={stillPlaying || counted === ''} className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary font-bold text-white disabled:opacity-50"
                onClick={() => closeDay(false)}>
                <Lock size={16} />{day.data.closed ? 'Close again' : 'Close day'}
              </button><Hint id="closeday" /></div>
              {stillPlaying && <p className="text-sm text-text-secondary">Someone is still playing. End their session first.</p>}
              {counted === '' && !stillPlaying && <p className="text-sm text-text-secondary">Type the cash you counted to close the day.</p>}
              {closeErr && <p role="alert" className="text-sm font-semibold text-primary-dark">{closeErr}</p>}
              {unpaidAsk && (
                <div className="flex gap-2">
                  <button type="button" className="h-11 flex-1 rounded-xl border border-border bg-card text-sm font-semibold" onClick={() => { setUnpaidAsk(false); setCloseErr(''); setView('list'); }}>Collect first</button>
                  <button type="button" className="h-11 flex-1 rounded-xl bg-amber-500 text-sm font-bold text-white" onClick={() => closeDay(true)}>Close anyway</button>
                </div>
              )}
              {day.data.closed && <p className="text-sm text-text-secondary">Closed at {new Date(day.data.closed.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}. Counted {rs(day.data.closed.counted_cash)}.</p>}
              {day.data.closed?.changed && <p role="status" className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle size={16} className="mt-0.5 shrink-0" />Cash changed after you closed (was {rs(day.data.closed.expected_cash)}, now {rs(tally.cash)}). Count again and tap Close again.</p>}
            </div>
          </section>
          {day.data.sales.length > 0 && (
            <section className="rounded-2xl border border-border bg-card p-4 md:col-span-2">
              <h2 className="font-display text-lg font-bold">Food &amp; other sales</h2>
              {day.data.sales.map((x) => (
                <div key={x.id} className="mt-2 flex items-center justify-between gap-3 border-t border-border pt-2">
                  <span className="min-w-0"><b>{rs(x.amount)}</b> · {x.category[0].toUpperCase() + x.category.slice(1)} · {x.mode.toUpperCase()}<small className="block text-text-secondary">{x.at}</small></span>
                  <button className="h-10 shrink-0 rounded-xl px-3 text-sm font-semibold text-primary-dark" onClick={async () => { try { await counterApi.removeSale(x.id); say('Sale removed'); } catch (e) { setCloseErr(counterError(e)); } }}>Remove</button>
                </div>
              ))}
            </section>
          )}
          <section className="rounded-2xl border border-border bg-card p-4 md:col-span-2">
            <h2 className="font-display text-lg font-bold">Still to collect<Hint id="collect" className="ml-1" /></h2>
            {(() => {
              const owed = day.data.rows.filter((r) => r.kind === 'session' && r.status === 'finished' && r.owes > 0);
              if (!owed.length) return <p className="mt-1 text-sm text-text-secondary">Nothing. Everyone has paid.</p>;
              return owed.map((r) => (
                <div key={r.id} className="mt-2 flex items-center justify-between gap-3 border-t border-border pt-2">
                  <div className="min-w-0"><b>{r.machine}{r.name ? ` · ${r.name}` : ''}</b><small className="block text-text-secondary">{fmt12(r.from)} – {fmt12(r.to)} · {rs(r.owes)} to collect</small></div>
                  <button className="h-11 shrink-0 rounded-xl bg-surface px-4 font-semibold" onClick={() => setSheet({ t: 'edit', row: r })}>Collect</button>
                </div>
              ));
            })()}
          </section>
        </div>
      )}

      {sheet?.t === 'start' && <StartSheet coming={sheet.machines.length === 1 ? comingFor(sheet.setup, sheet.machines[0]) : undefined} setup={sheet.setup} machines={sheet.machines} nowMin={nowMin} cafeId={floor.data!.cafe.id} initialReserve={!!sheet.later} busyNote={sheet.later?.note} onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'end' && <EndSheet coming={(() => { const m = sheet.setup.machines.find((x) => x.no === sheet.session.machine_no); return m ? comingFor(sheet.setup, m) : []; })()} setup={sheet.setup} session={sheet.session} onClose={() => setSheet(null)} onDone={say}
        onBookLater={() => { const m = sheet.setup.machines.find((x) => x.no === sheet.session.machine_no); if (m) setSheet({ t: 'start', setup: sheet.setup, machines: [m], later: { note: `${m.label} is in use until ${fmt12(sheet.session.to)}. Pick a time after that.` } }); }} />}
      {sheet?.t === 'khelo' && sheet.machine.khelo && <KheloSheet coming={comingFor(sheet.setup, sheet.machine)} onBookLater={sheet.machine.khelo.checked_in ? undefined : () => setSheet({ t: 'start', setup: sheet.setup, machines: [sheet.machine], later: { note: `${sheet.machine.label} is held for ${sheet.machine.khelo!.name || 'a Khelo customer'} at ${fmt12(sheet.machine.khelo!.from)}. Pick a time after ${fmt12(sheet.machine.khelo!.to)}.` } })} info={sheet.machine.khelo} machine={sheet.machine.label} setup={sheet.setup} onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'held' && <HeldSheet session={sheet.session} onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'off' && <OffSheet setup={sheet.setup} machine={sheet.machine} onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'edit' && <EditSheet row={sheet.row} sessionId={sheet.row.id} onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'sale' && <SaleSheet onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'hold' && <HoldSheet setups={setups} preset={sheet.preset} onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'rename' && <RenameSheet setup={sheet.setup} onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'learn' && <LearnSheet onClose={() => setSheet(null)} onStart={(i) => { setSheet(null); setTimeout(() => setTour(i), 300); }} />}
      {tour !== null && <TourOverlay lesson={tour} controls={controls} onEnd={() => { setTour(null); setSheet(null); setView('floor'); }} />}

      {toast && (
        <div role="status" className="fixed inset-x-4 top-3 z-[80] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-secondary px-4 py-3 text-white shadow-2xl md:bottom-6 md:top-auto">
          <Check size={18} className="shrink-0 text-green-400" />
          <span className="min-w-0 flex-1 text-[15px]">{toast.msg}</span>
          {toast.undo && <button className="inline-flex h-10 items-center gap-1 rounded-lg bg-white/15 px-3 font-bold" onClick={async () => { try { await toast.undo!(); setToast(null); refresh(); } catch (e) { setToast({ msg: counterError(e), id: Date.now() }); } }}><Undo2 size={14} />Undo</button>}
          <button aria-label="Dismiss" onClick={() => setToast(null)} className="grid h-8 w-8 place-items-center"><X size={16} /></button>
        </div>
      )}
    </div>
    </HintContext.Provider>
  );
}

function TileBody({ m }: { m: CounterMachine }) {
  const s = m.session;
  if (m.state === 'free') return (
    <div className="mt-auto flex flex-col items-start gap-1">
      <span className="inline-flex items-center gap-1 rounded-full bg-green-600 px-2.5 py-0.5 text-xs font-bold text-white"><Check size={12} />FREE</span>
      {m.free_until && <span className="text-xs font-semibold text-green-900">Free until {fmt12(m.free_until)}</span>}
    </div>
  );
  if (m.state === 'event' && m.event) return (<><span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-bold text-white">ON HOLD</span><span className="mt-auto text-sm font-semibold">{m.event.reason}<small className="block font-medium text-text-secondary">until {fmt12(m.event.until)}</small></span></>);
  if (m.state === 'off') return <span className="mt-auto text-sm">Not working · tap to fix</span>;
  if (m.state === 'khelo' && m.khelo) return (<><span className="rounded-full bg-amber-600 px-2.5 py-0.5 text-xs font-bold text-white">KHELO BOOKING</span><span className="mt-auto text-sm font-semibold">{m.khelo.name || 'Customer'} · {fmt12(m.khelo.from)}</span></>);
  if (m.state === 'playing_khelo' && m.khelo) return (<><span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-white">PLAYING</span><span className="mt-auto text-sm font-semibold">{m.khelo.name || 'Customer'} · till {fmt12(m.khelo.to)}</span></>);
  if (m.state === 'held' && s) return (<><span className="rounded-full bg-amber-700 px-2.5 py-0.5 text-xs font-bold text-white">HELD {fmt12(s.from)}</span><span className="mt-auto text-sm font-semibold">{s.name || 'Walk-in'}</span></>);
  if (s) return (
    <>
      <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold text-white ${m.state === 'timeup' ? 'bg-primary-dark' : 'bg-primary'}`}>{m.state === 'timeup' ? 'TIME UP' : 'PLAYING'}</span>
      <span className="num font-display text-xl font-bold tabular-nums">{elapsed(s.started_at)}</span>
      {(() => { const l = m.state === 'playing' ? leftSecs(s) : null; return l !== null && l > 0 ? <span className={`text-xs font-bold ${l <= 600 ? 'text-amber-800' : 'text-text-secondary'}`}>{Math.ceil(l / 60)} min left</span> : null; })()}
      <span className="mt-auto pr-12 text-sm">{s.name ? `${s.name} · ` : ''}{s.owes > 0 ? `${rs(s.bill)} so far` : `${rs(s.bill)} paid`}</span>
    </>
  );
  return null;
}

function TallyCard({ t }: { t: import('@/lib/api/counter').Tally }) {
  const ok = Math.abs(t.difference) < 0.5;
  const parts: [string, number][] = [['Cash', t.cash], ['UPI', t.upi], ['Card', t.card], ['Khelo online', t.khelo], ['Still to collect', t.still_to_collect]];
  return (
    <section data-tour="tally" className={`rounded-2xl border-2 bg-card p-4 ${ok ? 'border-green-600/40' : 'border-primary'}`}>
      <div className="flex items-baseline justify-between gap-2"><b className="flex items-center">Total sales today<Hint id="tally" /></b><b className="font-display text-3xl">{rs(t.total)}</b></div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="font-bold text-text-secondary">=</span>
        {parts.map(([l, v], i) => (
          <span key={l} className="contents">
            {i > 0 && <span className="font-bold text-text-secondary">+</span>}
            <span className={`inline-flex min-w-[76px] flex-col rounded-xl px-2.5 py-1.5 text-xs font-semibold text-text-secondary ${l === 'Still to collect' && t.still_to_collect_finished > 0 ? 'bg-primary/10' : 'bg-surface'}`}>{l}<b className="text-base text-text-primary">{rs(v)}</b></span>
          </span>
        ))}
      </div>
      <p className={`mt-3 flex items-center gap-2 font-bold ${ok ? 'text-green-700' : 'text-primary-dark'}`}>{ok ? <><Check size={16} />Adds up. Every rupee is accounted for.</> : <><AlertTriangle size={16} />Off by {rs(Math.abs(t.difference))}. Something is not counted.</>}</p>
      {t.advance_held > 0 && <p className="mt-1 text-sm text-text-secondary">{rs(t.advance_held)} taken in advance for later slots is in the drawer. It is not today’s sales.</p>}
    </section>
  );
}

function ListView({ day, q, setQ, filter, setFilter, onOpen }: {
  day: import('@/lib/api/counter').CounterDay; q: string; setQ: (s: string) => void; filter: string; setFilter: (f: 'all' | 'due' | 'khelo' | 'play') => void; onOpen: (r: DayRow) => void;
}) {
  const rows = day.rows.filter((r) => {
    if (filter === 'due' && !(r.kind === 'session' && r.owes > 0 && r.status !== 'held')) return false;
    if (filter === 'khelo' && r.source !== 'khelo') return false;
    if (filter === 'play' && r.status !== 'playing') return false;
    const s = q.trim().toLowerCase();
    return !s || `${r.name || ''} ${r.phone || ''} ${r.machine || ''} ${r.setup}`.toLowerCase().includes(s);
  });
  return (
    <div className="mt-4 flex flex-col gap-3">
      <TallyCard t={day.tally} />
      <div className="flex flex-col gap-2">
        <div className="relative"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" /><input className={`${inputCls} pl-9`} type="search" placeholder="Search name, phone or machine" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search today’s list" /></div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          {([['all', 'All'], ['due', 'Not paid yet'], ['khelo', 'Khelo'], ['play', 'Playing']] as const).map(([k, l]) => <Opt key={k} on={filter === k} onClick={() => setFilter(k)} className="!min-h-[40px] !px-3.5 !text-[13px]">{l}</Opt>)}
        </div>
      </div>
      <p className="text-sm text-text-secondary">{rows.length === day.rows.length ? `${rows.length} entries` : `${rows.length} of ${day.rows.length} entries`}, in time order. <KBadge /> = booked and paid on Khelo. Tap a line to fix it or collect money.<Hint id="today" /></p>
      {!rows.length ? <div className="rounded-2xl bg-card p-6 text-center text-text-secondary">{day.rows.length ? 'No entries match. Clear the search or pick All.' : 'No customers yet today.'}</div> : (
        <div className="flex flex-col gap-2" role="table" aria-label="Today’s customers">
          <div className="hidden grid-cols-[1.3fr_1.2fr_1.4fr_1.1fr_.8fr_1fr] gap-3 px-4 text-xs font-bold uppercase tracking-wide text-text-secondary lg:grid" aria-hidden><span>From – To</span><span>Machine</span><span>Customer</span><span>Paid by</span><span>Amount</span><span>Status</span></div>
          {rows.map((r, i) => {
            const kh = r.source === 'khelo';
            const status = r.status === 'playing' ? ['Playing', 'bg-primary/10 text-primary-dark'] : r.status === 'held' && r.released ? ['Did not come', 'bg-surface text-text-secondary'] : r.status === 'held' ? [r.reserved_for ? 'Reserved' : 'Held', 'bg-amber-100 text-amber-900'] : kh && r.status === 'confirmed' ? ['Booked on Khelo', 'bg-amber-100 text-amber-900'] : r.owes > 0 ? ['Not paid yet', 'bg-primary text-white'] : ['Done', 'bg-green-100 text-green-900'];
            const clickable = r.kind === 'session';
            const Tag = clickable ? 'button' : 'div';
            return (
              <Tag key={r.id} {...(clickable ? { type: 'button' as const, onClick: () => onOpen(r) } : {})} data-tour={i === 0 ? 'reg-row' : undefined}
                className={`grid w-full grid-cols-[1fr_auto] gap-x-3 gap-y-1 rounded-2xl border bg-card px-4 py-3 text-left lg:grid-cols-[1.3fr_1.2fr_1.4fr_1.1fr_.8fr_1fr] lg:items-center ${kh ? 'border-l-[5px] border-l-primary border-border' : 'border-border'} ${r.status === 'held' || (kh && r.status === 'confirmed') ? 'border-dashed' : ''}`}>
                <div><b>{fmt12(r.from)} – {r.status === 'playing' && r.session_kind === 'open' ? 'playing' : fmt12(r.to)}</b><small className="block text-text-secondary">{r.status === 'playing' ? 'so far ' : ''}{dur(r.minutes)}</small></div>
                <div className="col-start-2 row-start-1 text-right text-lg font-bold lg:hidden">{rs(r.amount)}</div>
                <div><b>{r.machine || `Any ${r.setup}`}</b><small className="block text-text-secondary">{r.setup} · {kh ? <KBadge withText="Booked on Khelo" /> : 'Walk-in'}</small></div>
                <div><b>{r.name || <span className="font-medium text-text-secondary">No name</span>}</b><small className="block text-text-secondary">{r.phone ? phoneFmt(r.phone) : 'no phone'}</small></div>
                <div className="col-start-2 text-right lg:col-start-auto lg:text-left"><span className={`inline-block rounded-md px-2 py-0.5 text-xs font-bold ${kh ? 'bg-primary/10 text-primary-dark' : 'bg-surface'}`}>{kh ? <KBadge withText="Paid on Khelo" /> : r.modes.length ? r.modes.map((m) => m[0].toUpperCase() + m.slice(1)).join(' + ') : r.status === 'playing' ? 'Pays at end' : r.status === 'held' ? 'Not paid' : 'Not paid yet'}</span></div>
                <div className="hidden text-lg font-bold lg:block">{rs(r.amount)}</div>
                <div className="col-start-2 text-right lg:col-start-auto lg:text-left"><span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${status[1]}`}>{status[0]}</span></div>
              </Tag>
            );
          })}
        </div>
      )}
    </div>
  );
}


/** "Seat kept for 12 more minutes." from the link's expiry time. */
function leftText(iso: string): string {
  const mins = Math.ceil((new Date(iso).getTime() - Date.now()) / 60000);
  if (mins <= 0) return 'The link has just run out.';
  if (mins < 90) return `Seat kept for ${mins} more minute${mins === 1 ? '' : 's'}.`;
  return `Seat kept until ${new Date(iso).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}.`;
}

function UpcomingView({ cafeId, cafeName, say, data, loading, onHold, onRemoveRes, onCancelEvent }: {
  cafeId: string; cafeName: string; say: (m: string) => void;
  data: import('@/lib/api/counter').Upcoming | undefined; loading: boolean; onHold: () => void;
  onRemoveRes: (id: string) => void; onCancelEvent: (id: string) => void;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  useTick(30000);   // so "Clear it" appears by itself once a payment has been stuck for 10 minutes
  if (loading) return <p className="mt-4 text-text-secondary">Loading…</p>;
  const res = data?.reservations || [];
  const ev = data?.events || [];
  const bks = data?.bookings || [];

  // Everyone who has PAID, from a pay link or a normal Khelo booking, soonest first. This is the list to check.
  const paid = [
    ...res.filter((r) => r.pay?.state === 'paid').map((r) => ({ key: r.id, via: 'link' as const, date: r.date, from: r.from, to: r.to, name: r.name, phone: r.phone, what: r.machine, amount: r.pay!.amount, ref: r.pay!.reference, bookingId: r.pay!.booking_id })),
    ...bks.map((b) => ({ key: b.id, via: 'khelo' as const, date: b.date, from: b.from, to: b.to, name: b.name, phone: b.phone, what: `${b.setup}${b.seats > 1 ? ` · ${b.seats} machines` : ''}`, amount: b.amount, ref: b.ref, bookingId: b.id })),
  ].sort((x, y) => (x.date + x.from).localeCompare(y.date + y.from));
  const waiting = res.filter((r) => r.pay?.state === 'paying' || (!r.pay && !!r.link_expires_at));
  const free = res.filter((r) => !r.pay && !r.link_expires_at);
  const link = (r: typeof res[number], how: 'copy' | 'whatsapp') => async () => {
    try { for (const id of r.ids) await counterApi.payLink(id, 15); } catch (e) { say(counterError(e)); return; }
    const url = payLinkUrl({ cafeId, tierId: r.tier_id, date: r.date, from: r.from, minutes: r.minutes!, hold: r.ids.join(','), seats: r.count });
    const hi = (r.name || '').trim().split(' ')[0];
    const ok = await shareLink(url, how, `${hi ? `Hi ${hi}! ` : ''}Your ${dayLabel(r.date)} ${fmt12(r.from)} slot is held for you. Pay here and it is confirmed:`, r.phone);
    say(ok ? (how === 'copy' ? 'Pay link copied. Send it to the customer.' : 'WhatsApp opened with the pay link.') : `Copy this pay link: ${url}`);
  };
  const stuckMins = (r: typeof res[number]) => (r.pay?.started_at ? Math.max(0, Math.floor((Date.now() - new Date(r.pay.started_at).getTime()) / 60000)) : 0);
  const unpaidCard = (r: typeof res[number]) => (
    <div key={r.id} className="mt-2 rounded-2xl border border-dashed border-amber-600/60 bg-card p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0"><b className="block truncate">{r.name || 'No name'}{r.phone ? <small className="ml-2 font-medium text-text-secondary">{phoneFmt(r.phone)}</small> : null}</b>
          <small className="text-text-secondary">{dayLabel(r.date)} · {fmt12(r.from)} – {fmt12(r.to)} · {r.machine}{r.reserved_for && !r.link_expires_at ? ` · ${r.reserved_for === 'owner' ? 'owner' : r.reserved_for}` : ''}</small></div>
        {r.pay ? <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-950">{stuckMins(r) >= 10 ? 'Not paid yet' : 'Paying now'}</span>
          : <button className="h-11 shrink-0 rounded-xl bg-surface px-3 font-semibold text-primary-dark" onClick={async () => { for (const id of r.ids) await onRemoveRes(id); }}>Remove</button>}
      </div>
      {r.pay?.state === 'paying' && (stuckMins(r) >= 10 ? (
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-xs text-text-secondary">Started {stuckMins(r)} minutes ago and no money has come in. If it failed and they have not tried again, clear it.</p>
          <button type="button" className="h-11 rounded-xl border border-border bg-surface px-3 text-sm font-bold text-primary-dark" onClick={async () => {
            try { for (const id of r.ids) await counterApi.cancelPayLink(id, false); say('Cleared. The machine is free for Khelo again.'); } catch (e) { say(counterError(e)); }
          }}>Payment failed? Clear this slot</button>
        </div>
      ) : <p className="mt-1 text-xs text-text-secondary">They are paying now. You can clear it if nothing comes in after 10 minutes.</p>)}
      {!r.pay && r.link_expires_at && <p className="mt-1 text-xs text-text-secondary">Waiting for them to pay. {leftText(r.link_expires_at)} Not paid by then, the machine goes back to Khelo by itself.</p>}
      {!r.pay && !r.link_expires_at && <p className="mt-1 text-xs text-text-secondary">No money taken. It goes back to Khelo 15 minutes after the start time.</p>}
      {!r.pay && r.minutes && cafeId && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" className="h-11 rounded-xl bg-[#1FA855] px-3 text-sm font-bold text-white" onClick={link(r, 'whatsapp')}>{r.link_expires_at ? 'Send link again' : 'Send pay link'}</button>
          <button type="button" className="h-11 rounded-xl bg-surface px-3 text-sm font-semibold" onClick={link(r, 'copy')}>Copy link</button>
        </div>
      )}
      {!r.pay && r.link_expires_at && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" className="h-11 rounded-xl bg-surface px-3 text-sm font-semibold text-primary-dark" onClick={async () => {
            try { for (const id of r.ids) await counterApi.cancelPayLink(id, false); say('Pay link cancelled. The machine is free for Khelo again.'); } catch (e) { say(counterError(e)); }
          }}>Cancel link, free the seat</button>
          <button type="button" className="h-11 rounded-xl bg-surface px-3 text-sm font-semibold" onClick={async () => {
            try { for (const id of r.ids) await counterApi.cancelPayLink(id, true); say('Kept as a hold with no money. It goes back to Khelo 15 minutes after the start time.'); } catch (e) { say(counterError(e)); }
          }}>Keep it, no money</button>
        </div>
      )}
    </div>
  );
  let lastDay = '';
  return (
    <div className="mt-4 flex flex-col gap-5">
      <section>
        <h2 className="font-display text-lg font-bold">Paid on Khelo<Hint id="later" className="ml-1" />{paid.length ? <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-sm text-green-900">{paid.length}</span> : null}</h2>
        {!paid.length ? <p className="mt-2 rounded-2xl bg-card p-4 text-sm text-text-secondary">Nobody yet. When a customer pays on Khelo, or through your pay link, they show here with their name and number.</p> : paid.map((p) => {
          const head = p.date !== lastDay ? dayLabel(p.date) : null;
          lastDay = p.date;
          return (
            <div key={p.key}>
              {head && <p className="mt-3 text-sm font-bold uppercase tracking-wide text-text-secondary">{head}</p>}
              <div className="mt-2 rounded-2xl border border-green-600/50 bg-card p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><b className="flex items-center gap-1.5 truncate">{p.via === 'khelo' && <KBadge />}{p.name || 'Customer'}</b>
                    <small className="text-text-secondary">{fmt12(p.from)} – {fmt12(p.to)} · {p.what}</small></div>
                  <span className="shrink-0 rounded-full bg-green-100 px-2.5 py-1 text-xs font-bold text-green-900">Paid {rs(p.amount)}</span>
                </div>
                <ContactRow name={p.name} phone={p.phone} msg={confirmMessage({ name: p.name, cafe: cafeName, date: p.date, from: p.from, to: p.to, cafeId, bookingId: p.bookingId })} say={say} />
                <p className="mt-1 text-xs text-text-secondary">{p.via === 'link' ? 'Your pay link' : 'Booked on Khelo'} · <a href={`/owner/bookings?ref=${encodeURIComponent(p.ref)}`} className="underline decoration-dotted underline-offset-4">Open booking {p.ref}</a></p>
              </div>
            </div>
          );
        })}
      </section>
      <section>
        <h2 className="font-display text-lg font-bold">Waiting for payment{waiting.length ? <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-sm text-amber-950">{waiting.length}</span> : null}</h2>
        {!waiting.length ? <p className="mt-2 rounded-2xl bg-card p-4 text-sm text-text-secondary">None. Reserve a customer and send them a pay link; they wait here until they pay.</p> : waiting.map(unpaidCard)}
      </section>
      <section>
        <h2 className="font-display text-lg font-bold">Held without money{free.length ? <span className="ml-2 rounded-full bg-surface px-2 py-0.5 text-sm">{free.length}</span> : null}</h2>
        {!free.length ? <p className="mt-2 rounded-2xl bg-card p-4 text-sm text-text-secondary">None. To reserve someone, tap a free machine, then Reserve.</p> : free.map(unpaidCard)}
      </section>
      <section>
        <div className="flex items-center justify-between gap-2"><h2 className="font-display text-lg font-bold">Event holds</h2><button className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-4 font-bold text-white" onClick={onHold}><CalendarClock size={16} />New hold</button></div>
        {!ev.length ? <p className="mt-2 rounded-2xl bg-card p-4 text-sm text-text-secondary">No events. Use this to take machines off Khelo for a tournament, a party or maintenance. Customers see the reason.</p> : ev.map((e) => (
          <div key={e.id} className="mt-2 rounded-2xl border border-border bg-card p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><b className="block">{e.reason}</b><small className="text-text-secondary">{dayLabel(e.date)} · {fmt12(e.from)} – {fmt12(e.to)}</small></div>
              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${e.show_public ? 'bg-green-100 text-green-900' : 'bg-surface text-text-secondary'}`}>{e.show_public ? 'Customers see why' : 'Shown as taken'}</span>
            </div>
            <p className="mt-1.5 text-sm">{e.setups.map((x) => `${x.name}: ${x.machines === 'all' ? `all ${x.seats}` : x.machines}`).join(' · ')}</p>
            {confirm === e.id ? (
              <div className="mt-2 flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">Customers can book these again.</span>
                <button className="h-11 rounded-xl bg-primary px-4 font-bold text-white" onClick={() => { setConfirm(null); onCancelEvent(e.id); }}>Yes, cancel the hold</button>
                <button className="h-11 rounded-xl bg-surface px-4 font-semibold" onClick={() => setConfirm(null)}>Keep it</button></div>
            ) : <button className="mt-2 h-11 rounded-xl bg-surface px-4 font-semibold text-primary-dark" onClick={() => setConfirm(e.id)}>Cancel this hold</button>}
          </div>
        ))}
      </section>
    </div>
  );
}


/** Call and WhatsApp a customer. The WhatsApp message confirms their slot, asks them to be on time, and links back to Khelo. */
function ContactRow({ name, phone, msg, say }: { name: string | null; phone: string | null; msg: string; say: (m: string) => void }) {
  if (!phone) return <p className="mt-2 text-xs text-text-secondary">No phone number on this booking yet.</p>;
  const cls = 'inline-flex h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold';
  return (
    <>
    <p className="mt-1.5 text-sm font-semibold">{phoneFmt(phone)}</p>
    <div className="mt-1.5 grid grid-cols-2 gap-2">
      <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} aria-label={`Call ${name || 'the customer'}`} className={`${cls} bg-surface text-text-primary`}><Phone size={16} />Call</a>
      <a href={waUrl(phone, msg)} target="_blank" rel="noopener noreferrer" onClick={() => say('WhatsApp opened with a confirmation message.')} aria-label={`WhatsApp ${name || 'the customer'}`} className={`${cls} bg-[#1FA855] text-white`}><MessageCircle size={16} />WhatsApp</a>
    </div>
    </>
  );
}
