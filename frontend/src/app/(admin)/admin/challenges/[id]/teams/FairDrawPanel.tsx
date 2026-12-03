'use client';

import { useState } from 'react';
import { Shuffle } from 'lucide-react';
import { adminTeams, type FairDraw } from '@/lib/api/teamChallenges';

const btn = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-caption font-semibold text-text-primary hover:bg-surface disabled:opacity-50';
const btnPrimary = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-caption font-semibold text-white hover:bg-primary/90 disabled:opacity-50';

/**
 * Suggest a fair draw, show the numbers that prove it, and let the admin try again until it feels right.
 * A suggestion saves nothing and emails nobody. "Use this draw" makes it real.
 */
export function FairDrawPanel({ id, drawn, busy, onUse }: {
  id: string;
  drawn: boolean;
  busy: boolean;
  onUse: (slots: (string | null)[], seed: number, notify: boolean, redo: boolean) => Promise<unknown>;
}) {
  const [d, setD] = useState<FairDraw | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notify, setNotify] = useState(false);

  const suggest = async () => {
    setLoading(true);
    setErr(null);
    try {
      setD(await adminTeams.drawPreview(id));
    } catch (e) {
      setErr((e as Error).message || 'Could not make a suggestion.');
    } finally {
      setLoading(false);
    }
  };
  const tone = (s: number) => (s >= 85 ? 'text-success' : s >= 70 ? 'text-text-primary' : 'text-warning');

  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <p className="text-body font-bold text-text-primary">Fair draw</p>
      <p className="text-body-sm text-text-secondary">
        Each team gets a strength: the average rank of its five players (Iron 1 … Radiant 9). I try thousands of arrangements and keep the one with the
        closest first-round matches and the least luck. Nothing is saved or emailed until you press “Use this draw”.
      </p>
      <button type="button" className={`${btnPrimary} mt-3`} disabled={loading} onClick={suggest}>
        <Shuffle className="h-4 w-4" /> {d ? 'Try another fair draw' : 'Suggest a fair draw'}
      </button>
      {err && <p className="mt-2 text-body-sm text-error">{err}</p>}
      {d && (
        <div className="mt-4 flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-surface p-2"><p className={`text-h3 font-bold ${tone(d.fairness.score)}`}>{d.fairness.score}/100</p><p className="text-caption text-text-secondary">Fairness</p></div>
            <div className="rounded-xl bg-surface p-2"><p className="text-h3 font-bold text-text-primary">{d.fairness.avgFavouriteChance}%</p><p className="text-caption text-text-secondary">Stronger team wins, round 1 (50% = coin flip)</p></div>
            <div className="rounded-xl bg-surface p-2"><p className="text-h3 font-bold text-text-primary">±{d.fairness.maxLuckPoints}</p><p className="text-caption text-text-secondary">Most any team’s title chance moves because of the draw (points)</p></div>
          </div>

          <div>
            <p className="text-body-sm font-bold text-text-primary">First round</p>
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {d.pairs.map((p, i) => (
                <li key={i} className="rounded-xl bg-surface px-3 py-2 text-body-sm">
                  <span className="font-semibold text-text-primary">{p.a ? `${p.a.name} (${p.a.strength})` : 'Empty'}</span>
                  <span className="text-text-secondary"> vs </span>
                  <span className="font-semibold text-text-primary">{p.b ? `${p.b.name} (${p.b.strength})` : 'Empty (bye)'}</span>
                  {p.favouriteChance != null && <span className="block text-caption text-text-secondary">Gap {p.gap} · stronger team {p.favouriteChance}% to win</span>}
                </li>
              ))}
            </ul>
          </div>

          <div className="overflow-x-auto">
            <p className="text-body-sm font-bold text-text-primary">Chance to win it all</p>
            <table className="mt-1.5 w-full min-w-[360px] text-left text-caption">
              <thead className="text-text-secondary"><tr><th className="py-1 pr-2">Team</th><th className="px-2">Strength</th><th className="px-2">With this draw</th><th className="px-2">Average over random draws</th></tr></thead>
              <tbody>
                {d.teams.map((t) => (
                  <tr key={t.id} className="border-t border-border">
                    <td className="py-1 pr-2 font-semibold text-text-primary">{t.name}</td>
                    <td className="px-2 tabular-nums">{t.strength}</td>
                    <td className="px-2 tabular-nums">{t.titleChance}%</td>
                    <td className="px-2 tabular-nums text-text-secondary">{t.averageChance}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-caption text-text-secondary">If the two percentages are close for every team, the draw is not helping or hurting anyone.</p>
          </div>

          <label className="flex items-center gap-2 text-body-sm text-text-primary">
            <input type="checkbox" className="h-5 w-5" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            Also email each team its first match now
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => onUse(d.slots, d.seed, notify, drawn)}>
              {drawn ? 'Use this draw instead (replaces the current one)' : 'Use this draw'}
            </button>
            <button type="button" className={btn} onClick={() => setD(null)}>Clear</button>
          </div>
        </div>
      )}
    </div>
  );
}
