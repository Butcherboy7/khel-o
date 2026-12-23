'use client';

import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { gameKey } from '@/lib/pricing';
import type { GamePrice, GamePrices } from '@/types';

const digits = (v: string): number | null => { const d = v.replace(/[^\d]/g, ''); return d && Number(d) > 0 ? Number(d) : null; };
const lengthLabel = (m: number) => `${m / 60} hours`;

/** What is sent to the server: only games that have a 1 hour price. */
export const gamePricesPayload = (v: GamePrices): GamePrices =>
  Object.fromEntries(Object.entries(v).filter(([, g]) => g.hour > 0).map(([k, g]) => [k, { name: g.name, hour: g.hour, half: g.half || null, lengths: Object.fromEntries(Object.entries(g.lengths ?? {}).filter(([, p]) => p > 0)) }]));
/** Games added without their 1 hour price: they can't be saved yet. */
export const gamesMissingPrice = (v: GamePrices): string[] => Object.values(v).filter((g) => !(g.hour > 0)).map((g) => g.name);

function Rupees({ label, value, onChange, hint }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; hint?: string }) {
  return (
    <label className="block min-w-0 text-caption text-text-secondary">{label}
      <span className="mt-1 flex items-center gap-1">
        <span className="text-body text-text-primary" aria-hidden>₹</span>
        <input inputMode="numeric" value={value || ''} placeholder={hint} onChange={(e) => onChange(digits(e.target.value))}
          className="h-11 w-full min-w-0 rounded-xl border border-border bg-card px-2.5 font-data text-body text-text-primary placeholder:font-sans placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30" />
      </span>
    </label>
  );
}

/** Games that cost different on this setup. Players are asked what they will play and charged this price. */
export function GamePricesEditor({ value, gta6, onChange }: { value: GamePrices; gta6: boolean; onChange: (v: GamePrices) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const rows = Object.entries(value);
  const set = (k: string, p: Partial<GamePrice>) => onChange({ ...value, [k]: { ...value[k], ...p } });
  const setLength = (k: string, m: number, p: number | null) => {
    const lengths = { ...(value[k].lengths ?? {}) };
    if (p) lengths[String(m)] = p; else delete lengths[String(m)];
    set(k, { lengths });
  };
  const add = (name: string) => {
    const k = gameKey(name);
    if (k && !value[k]) onChange({ ...value, [k]: { name: k === 'gta6' ? 'GTA 6' : name.trim(), hour: 0, half: null, lengths: {} } });
    setTyping(null);
  };
  const small = 'inline-flex min-h-11 items-center gap-1 rounded-xl border border-dashed border-primary px-3 text-caption font-semibold text-primary-dark';
  return (
    <section className="rounded-xl border border-border bg-card p-3" aria-label="Games with a different price" data-testid="game-prices">
      <p className="text-body font-semibold text-text-primary">Games with a different price</p>
      <p className="text-caption text-text-secondary">For example GTA 6. Players say what they will play and pay this price.</p>
      {rows.map(([k, g]) => (
        <div key={k} className="mt-3 rounded-xl bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-body font-bold text-text-primary">{g.name}</span>
            <button type="button" aria-label={`Remove the ${g.name} price`} onClick={() => { const next = { ...value }; delete next[k]; onChange(next); }} className="-mr-2 -mt-1 grid h-11 w-11 flex-none place-items-center text-text-secondary"><X className="h-4 w-4" aria-hidden /></button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Rupees label="1 hour" value={g.hour} onChange={(v) => set(k, { hour: v ?? 0 })} hint="Price" />
            <Rupees label="30 minutes" value={g.half} onChange={(v) => set(k, { half: v })} hint="Optional" />
            {Array.from(new Set([180, 300, ...Object.keys(g.lengths ?? {}).map(Number)])).sort((a, b) => a - b).map((m) => (
              <Rupees key={m} label={lengthLabel(m)} value={g.lengths?.[String(m)]} onChange={(v) => setLength(k, m, v)} hint="Optional" />
            ))}
          </div>
          {!(g.hour > 0) && <p className="mt-2 text-caption font-semibold text-error">Type the 1 hour price, or it won’t be saved.</p>}
        </div>
      ))}
      {typing === null ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {gta6 && !value.gta6 && <button type="button" onClick={() => add('GTA 6')} className={small}><Plus className="h-4 w-4" aria-hidden /> GTA 6 price</button>}
          <button type="button" onClick={() => setTyping('')} className={small}><Plus className="h-4 w-4" aria-hidden /> Another game</button>
        </div>
      ) : (
        <div className="mt-3 flex gap-2">
          <input autoFocus aria-label="Game name" value={typing} maxLength={40} onChange={(e) => setTyping(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(typing); } }} placeholder="Game name" className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-card px-3 text-body text-text-primary focus:border-primary focus:outline-none" />
          <button type="button" onClick={() => add(typing)} className="h-11 rounded-xl border border-border bg-card px-4 text-body font-semibold text-text-primary">Add</button>
        </div>
      )}
    </section>
  );
}
