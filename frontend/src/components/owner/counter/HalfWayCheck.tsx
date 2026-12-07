'use client';

import { useEffect, useState } from 'react';
import { Clock, Ban } from 'lucide-react';
import { counterApi, counterError, type CounterSetup } from '@/lib/api/counter';
import { fmt12 } from './ui';

/**
 * Half way through a walk-in's time, one compact line asks: playing longer?
 *  - Yes adds the time now, so the seat is really theirs and Khelo stops selling it. Leaving early? Take it off.
 *  - No leaves the next slot open for Khelo.
 *  - If a booking already needs the machine, it does not ask. It says so, so the owner tells the customer early.
 * Answered lines stay answered on this phone.
 */
const KEY = 'counter_halfway_v1';
const read = (): Record<string, 1> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

export function HalfWayCheck({ setups, say }: { setups: CounterSetup[]; say: (m: string, undo?: () => Promise<unknown>) => void }) {
  const [done, setDone] = useState<Record<string, 1>>({});
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { setDone(read()); }, []);

  const answer = (id: string) => {
    const next = { ...read(), [id]: 1 as const };
    const ids = Object.keys(next);
    if (ids.length > 300) ids.slice(0, ids.length - 300).forEach((k) => delete next[k]);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private window */ }
    setDone(next);
  };

  const rows = setups.flatMap((s) => s.machines
    .filter((m) => (m.state === 'playing' || m.state === 'timeup') && m.session?.half_way && !done[m.session.id])
    .map((m) => ({ m, s, ss: m.session! })))
    .sort((a, b) => a.ss.to.localeCompare(b.ss.to));
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 2);

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-border bg-card" aria-label="Half way check">
      {shown.map(({ m, ss }) => {
        const room = ss.room ?? 0;
        const who = ss.name || m.label;
        return (
          <div key={ss.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-border px-3 py-2 first:border-t-0">
            <span className="min-w-0 flex-1 basis-[11rem] text-sm leading-tight">
              <b className="block truncate">{m.label}{ss.name ? ` · ${ss.name}` : ''}</b>
              {room > 0
                ? <span className="inline-flex items-center gap-1 text-text-secondary"><Clock size={13} aria-hidden />Ends {fmt12(ss.to)}. Playing longer?</span>
                : <span className="inline-flex items-start gap-1 font-semibold text-primary-dark"><Ban size={13} className="mt-0.5 shrink-0" aria-hidden />Cannot extend. {ss.blocked} Tell {ss.name || 'them'} now.</span>}
            </span>
            <div className="flex shrink-0 gap-1.5">
              {room > 0 ? (
                <>
                  {([15, 30, 60] as const).filter((x) => x <= room && (x !== 15 || room < 30)).map((x) => (
                    <button key={x} type="button" disabled={busy === ss.id} className="h-10 rounded-xl bg-primary px-3 text-sm font-bold text-white disabled:opacity-60"
                      onClick={async () => {
                        setBusy(ss.id);
                        try {
                          const r = await counterApi.extend(ss.id, x);
                          answer(ss.id);
                          say(`${who}: +${x === 60 ? '1 hr' : `${x} min`}, now ends ${fmt12(r.to)}. Khelo will not sell that time.`, () => counterApi.extend(ss.id, -x));
                        } catch (e) { say(counterError(e)); } finally { setBusy(null); }
                      }}>+{x === 60 ? '1 hr' : x}</button>
                  ))}
                  <button type="button" className="h-10 rounded-xl border border-border px-3 text-sm font-semibold" onClick={() => answer(ss.id)}>No</button>
                </>
              ) : (
                <button type="button" className="h-10 rounded-xl border border-border px-3 text-sm font-semibold" onClick={() => answer(ss.id)}>Told them</button>
              )}
            </div>
          </div>
        );
      })}
      {rows.length > 2 && (
        <button type="button" className="w-full border-t border-border py-2 text-xs font-semibold text-text-secondary" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `+${rows.length - 2} more half way`}
        </button>
      )}
    </div>
  );
}
