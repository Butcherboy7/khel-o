'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Phone } from 'lucide-react';
import { counterApi, type NewBooking, type SeatClash } from '@/lib/api/counter';
import { KBadge, dayLabel, fmt12, rs, todayIso } from './ui';

/**
 * The Counter hears Khelo on its own. Every few seconds it asks for bookings paid on Khelo; one it has not
 * shown yet pops up big in the middle of the screen with a sound and a buzz: who, which setup, what time, paid.
 * The owner taps Got it and the seat is already counted everywhere. Nobody has to call the café.
 *
 * It also warns when a coming Khelo customer will not find a seat because walk-ins with no end time (or
 * past their time) are still playing. Khelo keeps an "until they leave" seat only an hour ahead, so this is
 * the moment to ask one of them to finish.
 */
const SEEN_KEY = 'counter_seen_khelo_v1';
const CLASH_KEY = 'counter_seen_clash_v1';

function readSet(key: string): Set<string> | null {
  try { const v = localStorage.getItem(key); return v == null ? null : new Set(JSON.parse(v) as string[]); } catch { return new Set(); }
}
function writeSet(key: string, s: Set<string>) {
  try { localStorage.setItem(key, JSON.stringify(Array.from(s).slice(-400))); } catch { /* private window */ }
}

function ding() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    [0, 0.22, 0.44].forEach((t, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = [880, 1175, 1568][i];
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.2);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.22);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1200);
  } catch { /* no audio here */ }
  try { navigator.vibrate?.([200, 100, 200, 100, 300]); } catch { /* no buzz */ }
}

export function KheloAlerts() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['counter', 'alerts'], queryFn: counterApi.alerts, refetchInterval: 8_000, refetchOnWindowFocus: true, refetchIntervalInBackground: true });
  const [queue, setQueue] = useState<NewBooking[]>([]);
  const [clashPop, setClashPop] = useState<SeatClash | null>(null);
  const title = useRef<string | null>(null);

  useEffect(() => {
    const data = q.data;
    if (!data) return;
    // First time this phone opens the Counter: everything already there counts as seen (no flood of old pop-ups).
    let seen = readSet(SEEN_KEY);
    if (seen === null) { writeSet(SEEN_KEY, new Set(data.bookings.map((b) => b.id))); seen = new Set(data.bookings.map((b) => b.id)); }
    const fresh = data.bookings.filter((b) => !seen!.has(b.id) && !b.checked_in);
    if (fresh.length) {
      fresh.forEach((b) => seen!.add(b.id));
      writeSet(SEEN_KEY, seen);
      setQueue((qu) => [...qu, ...fresh.filter((f) => !qu.some((x) => x.id === f.id))]);
      ding();
      qc.invalidateQueries({ queryKey: ['counter', 'floor'] });
      qc.invalidateQueries({ queryKey: ['counter', 'upcoming'] });
      qc.invalidateQueries({ queryKey: ['counter', 'day'] });
    }
    const cseen = readSet(CLASH_KEY) ?? new Set<string>();
    const newClash = data.clashes.find((c) => !cseen.has(`${c.booking_id}:${c.machines.join(',')}`));
    if (newClash && !fresh.length) {
      cseen.add(`${newClash.booking_id}:${newClash.machines.join(',')}`);
      writeSet(CLASH_KEY, cseen);
      setClashPop(newClash);
      ding();
    }
  }, [q.data, qc]);

  // Tab in the background: the tab title blinks until someone looks.
  useEffect(() => {
    if (!queue.length) { if (title.current) { document.title = title.current; title.current = null; } return; }
    title.current = title.current ?? document.title;
    let on = false;
    const id = setInterval(() => { on = !on; document.title = on ? `● New Khelo booking (${queue.length})` : (title.current || ''); }, 1000);
    return () => clearInterval(id);
  }, [queue.length]);

  const b = queue[0];
  const clashes = q.data?.clashes || [];

  return (
    <>
      {clashes.length > 0 && (
        <div role="alert" className="mt-3 flex flex-col gap-1.5 rounded-2xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-950">
          {clashes.map((c) => (
            <p key={c.booking_id} className="flex items-start gap-2 text-[15px]">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
              <span><b>{c.name || 'A Khelo customer'}</b> booked {c.setup}{c.seats > 1 ? ` ×${c.seats}` : ''} at <b>{fmt12(c.from)}</b>, but no seat will be free if {c.machines.join(', ')} keep playing. Ask {c.machines.length > 1 ? 'one of them' : 'them'} to finish by {fmt12(c.from)}.</span>
            </p>
          ))}
        </div>
      )}

      {b && (
        <div className="fixed inset-0 z-[90] grid place-items-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="New Khelo booking">
          <div className="w-full max-w-sm rounded-3xl bg-card p-5 text-text-primary shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <KBadge withText="New Khelo booking" />
              {queue.length > 1 && <span className="rounded-full bg-surface px-2.5 py-1 text-xs font-bold">1 of {queue.length}</span>}
            </div>
            <p className="mt-3 font-display text-2xl font-bold leading-tight">{b.name || 'A customer'}</p>
            <p className="mt-1 text-lg font-semibold">{b.setup}{b.seats > 1 ? ` × ${b.seats}` : ''}</p>
            <p className="text-lg">{b.date === todayIso() ? 'Today' : dayLabel(b.date)}, {fmt12(b.from)} – {fmt12(b.to)}</p>
            <p className="mt-3 rounded-2xl bg-green-50 p-3 text-[15px] font-semibold text-green-900">
              Paid {rs(b.amount)} on Khelo. Nothing to collect. This slot is now taken on your floor and on Khelo.
            </p>
            <div className="mt-4 flex gap-2">
              {b.phone && (
                <a href={`tel:${b.phone}`} className="inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl border border-border bg-card font-semibold"><Phone size={18} />Call</a>
              )}
              <button type="button" autoFocus className="h-14 flex-[2] rounded-2xl bg-primary text-lg font-bold text-white shadow-[0_3px_0_var(--primary-dark)]"
                onClick={() => setQueue((qu) => qu.slice(1))}>Got it</button>
            </div>
          </div>
        </div>
      )}

      {!b && clashPop && (
        <div className="fixed inset-0 z-[90] grid place-items-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Seat warning">
          <div className="w-full max-w-sm rounded-3xl bg-card p-5 text-text-primary shadow-2xl">
            <p className="flex items-center gap-2 font-display text-xl font-bold"><AlertTriangle className="text-amber-500" aria-hidden />Seat needed at {fmt12(clashPop.from)}</p>
            <p className="mt-2 text-[15px]">
              <b>{clashPop.name || 'A Khelo customer'}</b> paid for {clashPop.setup}{clashPop.seats > 1 ? ` ×${clashPop.seats}` : ''} at {fmt12(clashPop.from)}.
              {' '}{clashPop.machines.join(', ')} {clashPop.machines.length > 1 ? 'have' : 'has'} no end time, so no seat will be free if they keep playing.
              Ask {clashPop.machines.length > 1 ? 'one of them' : 'them'} to finish by {fmt12(clashPop.from)}.
            </p>
            <button type="button" autoFocus className="mt-4 h-14 w-full rounded-2xl bg-primary text-lg font-bold text-white" onClick={() => setClashPop(null)}>Got it</button>
          </div>
        </div>
      )}
    </>
  );
}
