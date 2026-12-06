'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { HardwareTier } from '@/types';

function Toggle({ open, onClick, openLabel, closedLabel }: { open: boolean; onClick: () => void; openLabel: string; closedLabel: string }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} className="flex items-center gap-1.5 self-start text-caption font-semibold text-primary-dark hover:underline">
      {open ? openLabel : closedLabel}
      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
}

type Fact = { label: string; get: (t: HardwareTier) => string | null };
const clean = (v: unknown): string | null => {
  const t = String(v ?? '').trim();
  return t && t !== '-' ? t : null;
};
const same = (vals: (string | null)[]) => new Set(vals.map((v) => (v ?? '').toLowerCase())).size <= 1;

/** A small table: one column per setup, only the rows where setups actually differ. */
function FactTable({ tiers, facts, price }: { tiers: HardwareTier[]; facts: Fact[]; price: (t: HardwareTier) => string }) {
  const rows = [...facts.map((f) => ({ label: f.label, vals: tiers.map((t) => f.get(t)) })), { label: 'Price', vals: tiers.map((t) => price(t)) }]
    .filter((r) => !same(r.vals) && r.vals.some(Boolean));
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
      <table className="w-full min-w-[320px] border-collapse text-caption">
        <thead>
          <tr className="border-b border-border/60 text-left">
            <th scope="col" className="sticky left-0 bg-card p-2.5 font-semibold text-text-secondary"><span className="sr-only">Spec</span></th>
            {tiers.map((t) => <th key={t.id} scope="col" className="p-2.5 font-bold text-text-primary">{t.name}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-border/40 last:border-0">
              <th scope="row" className="sticky left-0 bg-card p-2.5 text-left font-semibold text-text-secondary">{r.label}</th>
              {r.vals.map((v, i) => <td key={tiers[i].id} className="p-2.5 text-text-primary">{v ?? '-'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PC_FACTS: Fact[] = [
  { label: 'Graphics card', get: (t) => clean(t.specs?.gpu) },
  { label: 'Processor', get: (t) => clean(t.specs?.cpu) },
  { label: 'Memory (RAM)', get: (t) => clean(t.specs?.ram) },
  { label: 'Screen speed', get: (t) => (t.refreshRateHz ? `${t.refreshRateHz} Hz` : null) },
  { label: 'Monitor', get: (t) => clean(t.specs?.monitor) },
  { label: 'Storage', get: (t) => clean(t.specs?.storage) },
];

/**
 * Only for PCs, and only when they are actually different: a row shows up only where the PCs differ
 * (graphics card, processor, RAM, screen speed, monitor, storage, price). Identical PCs show nothing.
 */
export function PcCompare({ tiers, price }: { tiers: HardwareTier[]; price: (t: HardwareTier) => string }) {
  const [open, setOpen] = useState(false);
  const pcs = tiers.filter((t) => Boolean(t.specs?.gpu));
  if (pcs.length < 2) return null;
  const differs = [...PC_FACTS.map((f) => pcs.map((t) => f.get(t))), pcs.map((t) => price(t))].some((vals) => !same(vals) && vals.some(Boolean));
  if (!differs) return null;
  return (
    <div className="flex flex-col gap-2">
      <Toggle open={open} onClick={() => setOpen((v) => !v)} openLabel="Hide PC comparison" closedLabel="Compare PCs" />
      {open && <FactTable tiers={pcs} facts={PC_FACTS} price={price} />}
    </div>
  );
}

/**
 * Consoles. Same console in every setup (the usual case: one PS5 with sofa and bean-bag seats) is not a
 * comparison, so it says "Same PS5, different seat" and shows only what changes (the price). Different
 * consoles (PS5 and PS5 Pro, Xbox) get a short table of plain facts: picture quality and game speed.
 */
export function ConsoleCompare({ tiers, price }: { tiers: HardwareTier[]; price?: (t: HardwareTier) => string }) {
  const [open, setOpen] = useState(false);
  const consoles = tiers.filter((t) => t.consoleInfo);
  if (consoles.length < 2) return null;
  const showPrice = price ?? ((t: HardwareTier) => `₹${t.pricePerHour}/hr`);
  const keys = new Set(consoles.map((t) => t.consoleInfo!.key));

  if (keys.size === 1) {
    const label = consoles[0].consoleInfo!.label;
    if (same(consoles.map((t) => showPrice(t)))) return null; // same console, same price: nothing to compare
    return (
      <div className="flex flex-col gap-1.5 rounded-2xl border border-border/80 bg-card p-3 text-caption">
        <p className="font-bold text-text-primary">Same {label}, different seat</p>
        <ul className="flex flex-col divide-y divide-border/60">
          {consoles.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-1.5"><span className="font-semibold text-text-primary">{t.name}</span><span className="text-text-primary">{showPrice(t)}</span></li>
          ))}
        </ul>
      </div>
    );
  }

  const games = new Map<string, string>();
  consoles.forEach((t) => t.expectedFps?.forEach((g) => games.set(g.key, g.game)));
  const facts: Fact[] = [
    { label: 'Console', get: (t) => t.consoleInfo!.label },
    { label: 'Picture quality', get: (t) => clean(t.consoleInfo!.resolution) },
    ...Array.from(games.entries()).map(([k, g]) => ({ label: `${g} speed`, get: (t: HardwareTier) => { const f = t.expectedFps?.find((x) => x.key === k); return f ? `~${f.fps} FPS` : null; } })),
  ];
  const seen = new Set<string>();
  const blurbs = consoles.filter((t) => !seen.has(t.consoleInfo!.key) && seen.add(t.consoleInfo!.key));
  return (
    <div className="flex flex-col gap-2">
      <Toggle open={open} onClick={() => setOpen((v) => !v)} openLabel="Hide console differences" closedLabel="How these consoles differ" />
      {open && (
        <>
          <FactTable tiers={consoles} facts={facts} price={showPrice} />
          <ul className="flex flex-col gap-1.5 text-caption text-text-secondary">
            {blurbs.map((t) => (
              <li key={t.id}><span className="font-semibold text-text-primary">{t.consoleInfo!.label}:</span> {t.consoleInfo!.blurb}</li>
            ))}
          </ul>
          <p className="text-[11px] text-text-tertiary">Game speeds are rough figures for each console&apos;s usual settings, not measured at this café.</p>
        </>
      )}
    </div>
  );
}
