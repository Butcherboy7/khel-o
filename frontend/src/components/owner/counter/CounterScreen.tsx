'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, Check, Download, Lock, MoreHorizontal, Pencil, Plus, Search, Tag, Undo2, Users, X } from 'lucide-react';
import { counterApi, counterError, type CounterMachine, type CounterSession, type CounterSetup, type DayRow } from '@/lib/api/counter';
import { downloadDayWorkbook } from './counterExcel';
import { EditSheet, EndSheet, HeldSheet, HoldSheet, KheloSheet, RenameSheet, SaleSheet, StartSheet } from './Sheets';
import { HelpButton, LearnSheet, TourOverlay, type TourControls } from './CounterTour';
import { KBadge, Opt, SetupIcon, dayLabel, dur, fmt12, inputCls, phoneFmt, rs } from './ui';

type View = 'floor' | 'upcoming' | 'list' | 'close';
type SheetState =
  | { t: 'start'; setup: CounterSetup; machines: CounterMachine[] }
  | { t: 'end'; setup: CounterSetup; session: CounterSession }
  | { t: 'khelo'; machine: CounterMachine }
  | { t: 'held'; session: CounterSession }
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

function elapsed(startIso: string | null) {
  if (!startIso) return '';
  const s = Math.max(0, Math.floor((Date.now() - new Date(startIso).getTime()) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`;
}

export function CounterScreen() {
  const qc = useQueryClient();
  const [view, setView] = useState<View>('floor');
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<{ tier: string; no: number }[]>([]);
  const [toast, setToast] = useState<{ msg: string; undo?: () => Promise<unknown>; id: number } | null>(null);
  const [tour, setTour] = useState<number | null>(null);
  const [coachOff, setCoachOff] = useState(true);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'due' | 'khelo' | 'play'>('all');
  const [counted, setCounted] = useState('');
  const [closeErr, setCloseErr] = useState('');
  useTick(1000);

  useEffect(() => { try { setCoachOff(localStorage.getItem('kheloCoachOff') === '1'); } catch { setCoachOff(false); } }, []);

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
  const nowMin = floor.data?.now_min ?? 0;
  const allMachines = useMemo(() => setups.flatMap((s) => s.machines.map((m) => ({ s, m }))), [setups]);
  const firstOf = (state: string) => allMachines.find((x) => x.m.state === state);

  const controls: TourControls = {
    view: (v) => setView(v),
    closeSheet: () => setSheet(null),
    openStart: () => { const f = firstOf('free'); if (f) setSheet({ t: 'start', setup: f.s, machines: [f.m] }); },
    openEnd: () => { const f = allMachines.find((x) => (x.m.state === 'playing' || x.m.state === 'timeup') && x.m.session); if (f?.m.session) setSheet({ t: 'end', setup: f.s, session: f.m.session }); },
    openKhelo: () => { const f = firstOf('khelo'); if (f) setSheet({ t: 'khelo', machine: f.m }); },
    openEdit: () => { const r = day.data?.rows.find((x) => x.kind === 'session' && x.status === 'finished'); if (r) setSheet({ t: 'edit', row: r }); },
    setFrom: () => undefined,
  };

  function tapMachine(s: CounterSetup, m: CounterMachine) {
    if (selecting) {
      if (m.state !== 'free') return;
      setPicked((p) => (p.some((x) => x.tier === s.tier_id && x.no === m.no) ? p.filter((x) => !(x.tier === s.tier_id && x.no === m.no)) : [...p.filter((x) => x.tier === s.tier_id), { tier: s.tier_id, no: m.no }]));
      return;
    }
    if (m.state === 'free') setSheet({ t: 'start', setup: s, machines: [m] });
    else if ((m.state === 'playing' || m.state === 'timeup') && m.session) setSheet({ t: 'end', setup: s, session: m.session });
    else if (m.state === 'khelo' && m.khelo) setSheet({ t: 'khelo', machine: m });
    else if (m.state === 'playing_khelo' && m.khelo) setSheet({ t: 'khelo', machine: m });
    else if (m.state === 'held' && m.session) setSheet({ t: 'held', session: m.session });
    else if (m.state === 'event') setView('upcoming');
  }

  function startGroup() {
    const tierId = picked[0]?.tier;
    const s = setups.find((x) => x.tier_id === tierId);
    if (!s) return;
    const ms = s.machines.filter((m) => picked.some((p) => p.tier === tierId && p.no === m.no));
    setSheet({ t: 'start', setup: s, machines: ms });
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

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pb-28 pt-4 md:pb-10">
      <header className="flex flex-wrap items-center gap-3">
        <div className="mr-auto min-w-0">
          <h1 className="font-display text-2xl font-bold leading-tight">Counter</h1>
          <p className="truncate text-sm text-text-secondary">{floor.data?.cafe.name}</p>
        </div>
        <HelpButton onClick={() => setSheet({ t: 'learn' })} />
      </header>

      <div role="tablist" className="mt-3 inline-flex max-w-full overflow-x-auto rounded-full bg-surface p-1 [scrollbar-width:none]" data-tour="tabs">
        {([['floor', 'Floor'], ['upcoming', 'Upcoming'], ['list', 'Today’s list'], ['close', 'Close day']] as [View, string][]).map(([v, l]) => {
          const n = v === 'upcoming' ? (upcoming.data?.reservations.length || 0) + (upcoming.data?.events.length || 0) : 0;
          return (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`h-11 shrink-0 whitespace-nowrap rounded-full px-4 text-[15px] font-semibold ${view === v ? 'bg-card shadow-sm' : 'text-text-secondary'}`}>
              {l}{n > 0 && <span className="ml-1.5 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-bold text-white">{n}</span>}
            </button>
          );
        })}
      </div>

      {!coachOff && view === 'floor' && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border-2 border-primary bg-card p-3">
          <b className="min-w-[190px] flex-1">New here? Learn the Counter in one minute.</b>
          <button className="h-11 rounded-xl bg-primary px-4 font-bold text-white" onClick={() => setSheet({ t: 'learn' })}>Show me how</button>
          <button className="h-11 rounded-xl px-3 font-semibold text-text-secondary" onClick={() => { setCoachOff(true); try { localStorage.setItem('kheloCoachOff', '1'); } catch { /* private mode */ } }}>Not now</button>
        </div>
      )}

      {view === 'floor' && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full bg-green-100 px-3 py-1 font-semibold text-green-900">{free} free</span>
            <span className="rounded-full bg-primary/10 px-3 py-1 font-semibold text-primary-dark">{playing} playing</span>
            {tally && <span className="ml-auto font-semibold">Today {rs(tally.total)}</span>}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="inline-flex h-12 items-center gap-2 rounded-xl bg-surface px-4 font-semibold" onClick={() => setSheet({ t: 'sale' })}><Plus size={16} />Food / other sale</button>
            <button className="inline-flex h-12 items-center gap-2 rounded-xl bg-surface px-4 font-semibold" onClick={() => setSheet({ t: 'hold' })}><CalendarClock size={16} />Hold for an event</button>
            <button className={`inline-flex h-12 items-center gap-2 rounded-xl px-4 font-semibold ${selecting ? 'bg-primary text-white' : 'bg-surface'}`} onClick={() => { setSelecting(!selecting); setPicked([]); }}><Users size={16} />{selecting ? 'Cancel group' : 'Start a group'}</button>
            {selecting && <button disabled={!picked.length} className="inline-flex h-12 items-center gap-2 rounded-xl bg-primary px-4 font-bold text-white disabled:opacity-50" onClick={startGroup}>Start {picked.length || ''} together</button>}
          </div>
          {setups.map((s) => {
            const fc = s.machines.filter((m) => m.state === 'free').length;
            return (
              <section key={s.tier_id} className="mt-5">
                <div className="mb-2 flex items-center gap-2">
                  <SetupIcon setup={s} className="h-6 w-6 shrink-0 text-text-secondary" />
                  <h2 className="min-w-0 truncate font-display text-lg font-bold">{s.name}</h2>
                  <span className="shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-sm font-semibold">{rs(s.price_per_hour)}<small className="font-medium text-text-secondary">/hr</small></span>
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
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {s.machines.map((m) => {
                    const chosen = picked.some((p) => p.tier === s.tier_id && p.no === m.no);
                    const kind = m.state === 'free' ? 'free' : m.state === 'playing' || m.state === 'timeup' ? 'playing' : m.state === 'khelo' ? 'khelo' : null;
                    const tourAttr = kind && firstTile[kind] === m ? `tile-${kind}` : undefined;
                    return (
                      <button key={m.no} type="button" onClick={() => tapMachine(s, m)} disabled={m.state === 'off'}
                        data-tour={tourAttr}
                        aria-label={`${m.label}, ${m.state}`}
                        className={`relative flex min-h-[116px] flex-col items-start gap-1 rounded-2xl border-2 p-3 text-left transition active:scale-[0.98] ${TILE[m.state]} ${chosen ? '!border-primary ring-4 ring-primary/25' : ''}`}>
                        <div className="flex w-full items-center gap-2"><span className="font-display font-bold">{m.label}</span>{(m.khelo) && <span className="ml-auto"><KBadge /></span>}</div>
                        <TileBody m={m} />
                      </button>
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
        <UpcomingView data={upcoming.data} loading={upcoming.isLoading} onHold={() => setSheet({ t: 'hold' })}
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
            <h2 className="font-display text-lg font-bold">Count the drawer</h2>
            <p className="text-sm text-text-secondary">Cash the Counter expects: <b>{rs(tally.cash)}</b>{tally.advance_held > 0 ? ` (+ ${rs(tally.advance_held)} taken in advance for later slots)` : ''}</p>
            <input data-tour="count-cash" className={`${inputCls} mt-3`} inputMode="numeric" placeholder="Cash you counted ₹" value={counted} onChange={(e) => setCounted(e.target.value.replace(/\D/g, ''))} />
            {counted !== '' && (() => { const d = Number(counted) - tally.cash - tally.advance_held; return <p className={`mt-2 font-bold ${d === 0 ? 'text-green-700' : 'text-primary-dark'}`}>{d === 0 ? 'Spot on.' : d < 0 ? `Short by ${rs(-d)}` : `Extra ${rs(d)}`}</p>; })()}
            {tally.still_to_collect > 0 && <p className="mt-2 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{rs(tally.still_to_collect)} is still to collect (below). It is in the total but not in the drawer.</p>}
            <div className="mt-3 flex flex-col gap-2">
              <button data-tour="excel" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-surface font-semibold" onClick={() => downloadDayWorkbook(day.data!, counted === '' ? null : Math.max(0, Number(counted) - tally.advance_held))}><Download size={16} />Download Excel</button>
              <button data-tour="close-day" disabled={stillPlaying || counted === ''} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary font-bold text-white disabled:opacity-50"
                onClick={async () => { setCloseErr(''); try { const r = await counterApi.closeDay({ counted_cash: Number(counted) + 0 - tally.advance_held }); say(r.difference === 0 ? 'Day closed. Cash matches.' : `Day closed. ${r.difference < 0 ? 'Short' : 'Extra'} ${rs(Math.abs(r.difference))}.`); } catch (e) { setCloseErr(counterError(e)); } }}>
                <Lock size={16} />{day.data.closed ? 'Close again' : 'Close day'}
              </button>
              {stillPlaying && <p className="text-sm text-text-secondary">Someone is still playing. End their session first.</p>}
              {counted === '' && !stillPlaying && <p className="text-sm text-text-secondary">Type the cash you counted to close the day.</p>}
              {closeErr && <p role="alert" className="text-sm font-semibold text-primary-dark">{closeErr}</p>}
              {day.data.closed && <p className="text-sm text-text-secondary">Closed at {new Date(day.data.closed.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}. Counted {rs(day.data.closed.counted_cash)}.</p>}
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
            <h2 className="font-display text-lg font-bold">Still to collect</h2>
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

      {sheet?.t === 'start' && <StartSheet setup={sheet.setup} machines={sheet.machines} nowMin={nowMin} cafeId={floor.data!.cafe.id} onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'end' && <EndSheet setup={sheet.setup} session={sheet.session} onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'khelo' && sheet.machine.khelo && <KheloSheet info={sheet.machine.khelo} machine={sheet.machine.label} onClose={() => setSheet(null)} onDone={say} />}
      {sheet?.t === 'held' && <HeldSheet session={sheet.session} onClose={() => setSheet(null)} onDone={say} />}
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
  if (m.state === 'off') return <span className="mt-auto text-sm">Not working</span>;
  if (m.state === 'khelo' && m.khelo) return (<><span className="rounded-full bg-amber-600 px-2.5 py-0.5 text-xs font-bold text-white">KHELO BOOKING</span><span className="mt-auto text-sm font-semibold">{m.khelo.name || 'Customer'} · {fmt12(m.khelo.from)}</span></>);
  if (m.state === 'playing_khelo' && m.khelo) return (<><span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-white">PLAYING</span><span className="mt-auto text-sm font-semibold">{m.khelo.name || 'Customer'} · till {fmt12(m.khelo.to)}</span></>);
  if (m.state === 'held' && s) return (<><span className="rounded-full bg-amber-700 px-2.5 py-0.5 text-xs font-bold text-white">HELD {fmt12(s.from)}</span><span className="mt-auto text-sm font-semibold">{s.name || 'Walk-in'}</span></>);
  if (s) return (
    <>
      <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold text-white ${m.state === 'timeup' ? 'bg-primary-dark' : 'bg-primary'}`}>{m.state === 'timeup' ? 'TIME UP' : 'PLAYING'}</span>
      <span className="num font-display text-xl font-bold tabular-nums">{elapsed(s.started_at)}</span>
      <span className="mt-auto text-sm">{s.name ? `${s.name} · ` : ''}{s.owes > 0 ? `${rs(s.bill)} so far` : `${rs(s.bill)} paid`}</span>
    </>
  );
  return null;
}

function TallyCard({ t }: { t: import('@/lib/api/counter').Tally }) {
  const ok = Math.abs(t.difference) < 0.5;
  const parts: [string, number][] = [['Cash', t.cash], ['UPI', t.upi], ['Card', t.card], ['Khelo online', t.khelo], ['Still to collect', t.still_to_collect]];
  return (
    <section data-tour="tally" className={`rounded-2xl border-2 bg-card p-4 ${ok ? 'border-green-600/40' : 'border-primary'}`}>
      <div className="flex items-baseline justify-between gap-2"><b>Total sales today</b><b className="font-display text-3xl">{rs(t.total)}</b></div>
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
      <p className="text-sm text-text-secondary">{rows.length === day.rows.length ? `${rows.length} entries` : `${rows.length} of ${day.rows.length} entries`}, in time order. <KBadge /> = booked and paid on Khelo. Tap a line to fix it or collect money.</p>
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


function UpcomingView({ data, loading, onHold, onRemoveRes, onCancelEvent }: {
  data: import('@/lib/api/counter').Upcoming | undefined; loading: boolean; onHold: () => void;
  onRemoveRes: (id: string) => void; onCancelEvent: (id: string) => void;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  if (loading) return <p className="mt-4 text-text-secondary">Loading…</p>;
  const res = data?.reservations || [];
  const ev = data?.events || [];
  return (
    <div className="mt-4 flex flex-col gap-4">
      <p className="rounded-2xl bg-surface p-3 text-sm text-text-secondary">Everything you set aside for later. Khelo bookings come first: these only use machines Khelo customers have not booked, and a reservation nobody comes for gives its seat back after 15 minutes.</p>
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
      <section>
        <h2 className="font-display text-lg font-bold">Reservations</h2>
        {!res.length ? <p className="mt-2 rounded-2xl bg-card p-4 text-sm text-text-secondary">None. To reserve for a friend or yourself, tap a free machine on the Floor and pick another day.</p> : res.map((r) => (
          <div key={r.id} className="mt-2 flex items-center justify-between gap-3 rounded-2xl border border-dashed border-amber-600/60 bg-card p-3.5">
            <div className="min-w-0"><b className="block">{dayLabel(r.date)} · {fmt12(r.from)} – {fmt12(r.to)}</b>
              <small className="text-text-secondary">{r.machine}{r.name ? ` · ${r.name}` : ''}{r.reserved_for ? ` · ${r.reserved_for === 'owner' ? 'owner' : r.reserved_for}` : ''}{r.phone ? ` · ${phoneFmt(r.phone)}` : ''}</small></div>
            <button className="h-11 shrink-0 rounded-xl bg-surface px-3 font-semibold text-primary-dark" onClick={() => onRemoveRes(r.id)}>Remove</button>
          </div>
        ))}
      </section>
    </div>
  );
}
