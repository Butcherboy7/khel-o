'use client';

import { useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { counterApi, counterError, type CounterSetup } from '@/lib/api/counter';
import { fmt12 } from './ui';

/**
 * A customer who plays "until they leave" has no end time, so Khelo has to keep the machine blocked an hour ahead
 * all the time. One compact line asks when they will go; the answer lets Khelo show the machine free from then on.
 * "Not sure" waits 30 minutes before asking again. A time that has passed counts as unknown, so it asks once more.
 */
const KEY = 'counter_leave_snooze_v1';
const SNOOZE_MS = 30 * 60 * 1000;
const read = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

export function LeaveCheck({ setups, say }: { setups: CounterSetup[]; say: (m: string, undo?: () => Promise<unknown>) => void }) {
  const qc = useQueryClient();
  const [snooze, setSnooze] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [clock, setClock] = useState('');
  const [all, setAll] = useState(false);
  useEffect(() => { setSnooze(read()); }, []);

  const later = (id: string) => {
    const next = { ...read(), [id]: Date.now() + SNOOZE_MS };
    Object.keys(next).forEach((k) => { if (next[k] < Date.now() - 86_400_000) delete next[k]; });
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private window */ }
    setSnooze(next);
  };

  const rows = setups.flatMap((s) => s.machines
    .filter((m) => (m.state === 'playing' || m.state === 'timeup') && m.session?.ask_leave && !((snooze[m.session.id] ?? 0) > Date.now()))
    .map((m) => ({ m, ss: m.session! })));
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 2);

  const save = async (id: string, who: string, body: { at?: string; minutes?: number }) => {
    setBusy(id);
    try {
      const r = await counterApi.leaveBy(id, body);
      setPicking(null);
      setClock('');
      qc.invalidateQueries({ queryKey: ['counter', 'floor'] });
      qc.invalidateQueries({ queryKey: ['counter', 'alerts'] });
      say(`${who}: leaving at ${fmt12(r.leave_by || '')}. Khelo shows it free after that.`, () => counterApi.leaveBy(id, {}));
    } catch (e) { say(counterError(e)); } finally { setBusy(null); }
  };

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-amber-300 bg-amber-50 text-amber-950" aria-label="When will they leave">
      {shown.map(({ m, ss }) => {
        const who = ss.name || m.label;
        return (
          <div key={ss.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-amber-200 px-3 py-2 first:border-t-0">
            <span className="min-w-0 flex-1 basis-[11rem] text-sm leading-tight">
              <b className="block truncate">{m.label}{ss.name ? ` · ${ss.name}` : ''}</b>
              <span className="inline-flex items-start gap-1"><LogOut size={13} className="mt-0.5 shrink-0" aria-hidden />When will they leave? Khelo keeps this machine blocked until you say.</span>
            </span>
            {picking === ss.id ? (
              <div className="flex min-w-0 basis-full flex-wrap items-center gap-1.5">
                <input type="time" aria-label="Leaving at" value={clock} onChange={(e) => setClock(e.target.value)} className="h-10 rounded-xl border border-border bg-card px-2 text-sm text-text-primary" />
                <button type="button" disabled={!clock || busy === ss.id} className="h-10 rounded-xl bg-primary px-3 text-sm font-bold text-white disabled:opacity-60" onClick={() => save(ss.id, who, { at: clock })}>Save</button>
                <button type="button" className="h-10 rounded-xl border border-border bg-card px-3 text-sm font-semibold text-text-primary" onClick={() => setPicking(null)}>Back</button>
              </div>
            ) : (
              <div className="flex min-w-0 basis-full flex-wrap gap-1.5">
                {[60, 120, 180].map((x) => (
                  <button key={x} type="button" disabled={busy === ss.id} className="h-10 rounded-xl bg-primary px-3 text-sm font-bold text-white disabled:opacity-60" onClick={() => save(ss.id, who, { minutes: x })}>In {x / 60} hr</button>
                ))}
                <button type="button" className="h-10 rounded-xl border border-border bg-card px-3 text-sm font-semibold text-text-primary" onClick={() => setPicking(ss.id)}>Pick time</button>
                <button type="button" className="h-10 rounded-xl px-2 text-sm font-semibold underline" onClick={() => later(ss.id)}>Not sure</button>
              </div>
            )}
          </div>
        );
      })}
      {rows.length > 2 && (
        <button type="button" className="w-full border-t border-amber-200 py-2 text-xs font-semibold" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `+${rows.length - 2} more to ask`}
        </button>
      )}
    </div>
  );
}
