'use client';

import { useMemo, useState } from 'react';
import { Shuffle, Wand2 } from 'lucide-react';
import type { Bracket } from '@/lib/api/challenges';
import type { DeskTeam } from '@/lib/api/teamChallenges';

const btn = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-caption font-semibold text-text-primary hover:bg-surface disabled:opacity-50';
const btnPrimary = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-caption font-semibold text-white hover:bg-primary/90 disabled:opacity-50';

const TIERS = ['iron', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'ascendant', 'immortal', 'radiant'];

/** Valorant rank text ("Diamond 2", "Ascendant") to a number: 1 (Iron) to 9 (Radiant). Unknown ranks are skipped. */
export function rankScore(rank: string | null | undefined): number | null {
  const t = (rank ?? '').toLowerCase();
  const i = TIERS.findIndex((x) => t.includes(x));
  if (i < 0) return null;
  const sub = /([123])/.exec(t);
  return i + 1 + (sub ? (Number(sub[1]) - 2) * 0.25 : 0);
}

/** A team's power: the average rank of the players who play (substitutes left out). */
export function teamPower(t: DeskTeam): number | null {
  const s = t.members.filter((m) => m.role !== 'sub' && m.status === 'active').map((m) => rankScore(m.rank)).filter((x): x is number => x !== null);
  return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null;
}

const powerLabel = (p: number | null) => (p === null ? 'no ranks' : `${TIERS[Math.min(8, Math.max(0, Math.round(p) - 1))]} avg`);

/** Same order the server uses: 1 meets the last seed, 1 and 2 can only meet in the final. */
function seedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const total = order.length * 2 + 1;
    order = order.flatMap((s) => [s, total - s]);
  }
  return order;
}

const sizeFor = (n: number) => { let s = 2; while (s < n) s *= 2; return s; };

/** Teams sorted strongest first, then placed so the best meet the weakest early and the top seeds only meet late. */
function seededSlots(list: DeskTeam[]): (string | null)[] {
  const size = sizeFor(list.length);
  const ranked = [...list].sort((a, b) => (teamPower(b) ?? 0) - (teamPower(a) ?? 0) || a.number - b.number);
  return seedOrder(size).map((seed) => ranked[seed - 1]?.id ?? null);
}

function shuffledSlots(list: DeskTeam[]): (string | null)[] {
  const size = sizeFor(list.length);
  const ids: (string | null)[] = list.map((t) => t.id);
  while (ids.length < size) ids.push(null);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  // Two empty spots must not face each other.
  for (let k = 0; k < size / 2; k++) {
    if (ids[2 * k] === null && ids[2 * k + 1] === null) return shuffledSlots(list);
  }
  return ids;
}

/** Arrange the first round by hand: who meets whom, who gets a bye. Strength shown so fair pairs are easy to see. */
export function Arranger({ teams, bracket, drawn, busy, onApply }: {
  teams: DeskTeam[]; bracket: Bracket | null; drawn: boolean; busy: boolean;
  onApply: (slots: (string | null)[], redo: boolean) => Promise<string | null>;
}) {
  const list = useMemo(() => teams.filter((t) => t.status === 'confirmed'), [teams]);
  const size = sizeFor(Math.max(2, list.length));
  const current = (): (string | null)[] => {
    const first = bracket?.rounds[0]?.matches.filter((m) => !m.isThirdPlace) ?? [];
    if (drawn && first.length === size / 2) {
      return [...first].sort((a, b) => a.position - b.position).flatMap((m) => [m.a?.entryId ?? null, m.b?.entryId ?? null]);
    }
    return seededSlots(list);
  };
  const [slots, setSlots] = useState<(string | null)[]>(current);
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const byId = useMemo(() => new Map(list.map((t) => [t.id, t])), [list]);

  const set = (i: number, id: string | null) => {
    const next = [...slots];
    const was = next.indexOf(id);
    if (id !== null && was >= 0) next[was] = next[i]; // picking a team that sits elsewhere swaps the two
    next[i] = id;
    setSlots(next);
  };
  const valid = slots.length === size && list.every((t) => slots.includes(t.id))
    && Array.from({ length: size / 2 }).every((_, k) => slots[2 * k] !== null || slots[2 * k + 1] !== null);

  if (list.length < 2) return null;
  if (!open) {
    return <button type="button" className={btn} onClick={() => { setSlots(current()); setOpen(true); }}><Wand2 className="h-4 w-4" /> Arrange by hand</button>;
  }
  return (
    <div className="mt-3 rounded-xl border border-border bg-surface p-3">
      <p className="text-body-sm font-semibold text-text-primary">Pick who plays whom in round 1</p>
      <p className="text-caption text-text-secondary">Choosing a team that is already placed swaps the two. “Bye” gives that team a free pass to round 2. Strength is the average rank of the players.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={() => setSlots(seededSlots(list))}><Wand2 className="h-4 w-4" /> Fair seeding by rank</button>
        <button type="button" className={btn} onClick={() => setSlots(shuffledSlots(list))}><Shuffle className="h-4 w-4" /> Shuffle</button>
        {drawn && <button type="button" className={btn} onClick={() => setSlots(current())}>Back to current</button>}
      </div>
      <ul className="mt-3 flex flex-col gap-2">
        {Array.from({ length: size / 2 }).map((_, k) => {
          const a = slots[2 * k] ? byId.get(slots[2 * k] as string) : undefined;
          const b = slots[2 * k + 1] ? byId.get(slots[2 * k + 1] as string) : undefined;
          const pa = a ? teamPower(a) : null; const pb = b ? teamPower(b) : null;
          const gap = pa !== null && pb !== null ? Math.abs(pa - pb) : 0;
          return (
            <li key={k} className="rounded-xl bg-card p-2.5">
              <p className="text-caption font-semibold text-text-secondary">Match {k + 1}{gap >= 1.5 ? <span className="ml-2 text-warning">big strength gap</span> : null}</p>
              <div className="mt-1 grid gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                {[0, 1].map((side) => {
                  const idx = 2 * k + side;
                  const t = side === 0 ? a : b;
                  return (
                    <div key={side} className={side === 1 ? 'sm:order-3' : ''}>
                      <select aria-label={`Match ${k + 1} team ${side === 0 ? 'A' : 'B'}`} value={slots[idx] ?? ''} onChange={(e) => set(idx, e.target.value || null)}
                        className="h-11 w-full rounded-lg border border-border bg-surface px-2 text-body-sm text-text-primary">
                        <option value="">Bye (empty)</option>
                        {list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                      <p className="mt-0.5 text-caption text-text-secondary">{t ? `${powerLabel(teamPower(t))}${teamPower(t) !== null ? ` (${teamPower(t)!.toFixed(1)})` : ''}` : 'free pass'}</p>
                    </div>
                  );
                })}
                <span className="text-center text-caption font-bold text-text-secondary sm:order-2">vs</span>
              </div>
            </li>
          );
        })}
      </ul>
      {!valid && <p className="mt-2 text-caption text-error">Every paid team must be placed once, and no match can be two empty spots.</p>}
      {!drawn || sure ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {drawn && <span className="text-caption text-text-secondary">This replaces every match and time, and teams are told their new match.</span>}
          <button type="button" className={btnPrimary} disabled={!valid || busy} onClick={async () => { const c = await onApply(slots, drawn); if (!c) { setOpen(false); setSure(false); } }}>
            {drawn ? 'Yes, redraw with this' : 'Draw with this arrangement'}
          </button>
          <button type="button" className={btn} onClick={() => { setOpen(false); setSure(false); }}>Cancel</button>
        </div>
      ) : (
        <div className="mt-3 flex gap-2">
          <button type="button" className={btnPrimary} disabled={!valid} onClick={() => setSure(true)}>Use this arrangement…</button>
          <button type="button" className={btn} onClick={() => setOpen(false)}>Cancel</button>
        </div>
      )}
    </div>
  );
}
