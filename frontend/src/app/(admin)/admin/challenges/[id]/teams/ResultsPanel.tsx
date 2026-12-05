'use client';

import { useState } from 'react';
import { Check, Copy, ExternalLink, Flag, Trophy } from 'lucide-react';
import { adminFinish, type Bracket, type BracketMatch } from '@/lib/api/challenges';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';

const btn = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-caption font-semibold text-text-primary hover:bg-surface disabled:opacity-50';
const btnPrimary = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-caption font-semibold text-white hover:bg-primary/90 disabled:opacity-50';

interface Row {
  place: number;
  name: string;
  how: string;
}

function score(m: BracketMatch, winnerFirst: boolean): string {
  if (m.scoreA == null || m.scoreB == null) return '';
  const w = m.winner === 'a' ? [m.scoreA, m.scoreB] : [m.scoreB, m.scoreA];
  return ` ${winnerFirst ? w[0] : w[1]}–${winnerFirst ? w[1] : w[0]}`;
}

/** Final placings from the bracket: champion, runner-up, then joint places by the round a team went out in. */
export function leaderboard(b: Bracket): Row[] {
  const rounds = b.rounds.length;
  const final = b.rounds[rounds - 1]?.matches[0];
  if (!final?.winner) return [];
  const rows: Row[] = [];
  const win = final.winner === 'a' ? final.a : final.b;
  const lose = final.winner === 'a' ? final.b : final.a;
  if (win) rows.push({ place: 1, name: win.name, how: `Won the final${score(final, true)}` });
  if (lose) rows.push({ place: 2, name: lose.name, how: `Lost the final${score(final, false)}` });
  for (let r = rounds - 2; r >= 0; r--) {
    const place = 2 ** (rounds - 1 - r) + 1;
    for (const m of b.rounds[r].matches) {
      if (!m.winner || m.bye) continue;
      const out = m.winner === 'a' ? m.b : m.a;
      const beat = m.winner === 'a' ? m.a : m.b;
      if (out) rows.push({ place, name: out.name, how: `Out in the ${b.rounds[r].name.toLowerCase()} to ${beat?.name ?? '—'}${score(m, false)}` });
    }
  }
  return rows;
}

function placeLabel(p: number, rows: Row[]): string {
  const joint = rows.filter((r) => r.place === p).length > 1;
  const n = p === 1 ? '1st' : p === 2 ? '2nd' : p === 3 ? '3rd' : `${p}th`;
  return joint ? `Joint ${n}` : n;
}

/** Under the bracket: Finish once the final has a winner, then the leaderboard and links to share. */
export function ResultsPanel({ id, bracket, onDone }: { id: string; bracket: Bracket; onDone: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const rows = leaderboard(bracket);
  const finished = bracket.challenge.status === 'finished';
  const slug = bracket.challenge.slug;
  const resultsUrl = `https://khel-o.com/challenge/${slug}/bracket`;
  const championUrl = `https://khel-o.com/challenge/${slug}/champion`;

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-4">
        <p className="flex items-center gap-2 text-body font-bold text-text-primary"><Flag className="h-4 w-4" /> Finish and results</p>
        <p className="text-body-sm text-text-secondary">Once the final has a winner, the Finish button and the leaderboard show up here.</p>
      </div>
    );
  }

  const text = [
    `🏆 ${bracket.challenge.title}: results`,
    '',
    ...rows.map((r) => `${placeLabel(r.place, rows)}: ${r.name}`),
    '',
    `Full results: ${resultsUrl}`,
  ].join('\n');

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setErr('Could not copy. Long-press the link to copy it.');
    }
  };

  const finish = async () => {
    setBusy(true);
    setErr(null);
    try {
      await adminFinish(id);
      await onDone();
    } catch (e) {
      setErr((e as Error).message || 'Finish didn’t work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <p className="flex items-center gap-2 text-body font-bold text-text-primary">
        <Trophy className="h-4 w-4 text-warning" /> {finished ? 'Finished: leaderboard' : 'The final has a winner'}
      </p>
      {!finished && (
        <>
          <p className="mt-1 text-body-sm text-text-secondary">
            Check the results below, then press Finish. It shows the results on the public page and makes the 1st and 2nd place rewards.
          </p>
          <button type="button" className={`${btnPrimary} mt-3`} disabled={busy} onClick={finish}>
            <Flag className="h-4 w-4" /> {busy ? 'Finishing…' : 'Finish the challenge'}
          </button>
        </>
      )}
      {err && <p className="mt-2 rounded-xl bg-error/10 px-3 py-2 text-body-sm text-error">{err}</p>}

      <ol className="mt-3 divide-y divide-border rounded-xl border border-border">
        {rows.map((r) => (
          <li key={`${r.place}-${r.name}`} className="flex items-center gap-3 px-3 py-2">
            <span className={`w-20 shrink-0 text-caption font-bold ${r.place === 1 ? 'text-warning' : 'text-text-secondary'}`}>{placeLabel(r.place, rows)}</span>
            <span className="min-w-0">
              <span className="block truncate text-body-sm font-semibold text-text-primary">{r.name}</span>
              <span className="block text-caption text-text-secondary">{r.how}</span>
            </span>
          </li>
        ))}
      </ol>

      {finished && (
        <div className="mt-3 flex flex-col gap-2">
          <p className="text-body-sm font-semibold text-text-primary">Share the results</p>
          {[
            ['results', 'Results and bracket', resultsUrl],
            ['champion', 'Champion page', championUrl],
          ].map(([key, label, url]) => (
            <div key={key} className="flex flex-wrap items-center gap-2">
              <span className="w-36 text-caption text-text-secondary">{label}</span>
              <a href={url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-caption font-semibold text-primary">{url.replace('https://', '')}</a>
              <button type="button" className={btn} onClick={() => copy(key, url)}>
                {copied === key ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied === key ? 'Copied' : 'Copy'}
              </button>
              <a href={url} target="_blank" rel="noopener noreferrer" className={btn}><ExternalLink className="h-4 w-4" /> Open</a>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className={btnPrimary}>
              <WhatsAppIcon className="h-4 w-4" /> Send leaderboard on WhatsApp
            </a>
            <button type="button" className={btn} onClick={() => copy('text', text)}>
              {copied === 'text' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied === 'text' ? 'Copied' : 'Copy leaderboard text'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
