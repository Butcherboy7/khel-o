'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { adminInterest, downloadInterestCsv } from '@/lib/api/tournamentInterest';
import { Panel, when } from './ui';

/** Everyone who tapped "Count me in" for the next tournament, with where they came from. */
export function NextTournament() {
  const { data, isLoading } = useQuery({ queryKey: ['admin', 'tournament-interest'], queryFn: () => adminInterest() });
  const [busy, setBusy] = useState(false);
  const items = data?.items ?? [];
  return (
    <Panel
      title="Next tournament list"
      hint="People who said they want in on the next one. Message them first when it is announced."
      action={
        <button
          type="button"
          disabled={busy || items.length === 0}
          onClick={async () => { setBusy(true); try { await downloadInterestCsv(); } finally { setBusy(false); } }}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border px-4 text-caption font-bold text-text-primary disabled:opacity-50"
        >
          <Download className="h-4 w-4" aria-hidden /> Download CSV
        </button>
      }
    >
      <p className="text-body-emphasis font-bold text-text-primary">{isLoading ? 'Loading…' : `${data?.total ?? 0} people`}</p>
      {!isLoading && items.length === 0 && <p className="text-body text-text-secondary">Nobody yet. The sign-up is on the Valorant champions page, Explore and Home.</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-body">
          <thead>
            <tr className="text-caption uppercase tracking-wider text-text-secondary">
              <th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Contact</th><th className="py-2 pr-3">Game</th><th className="py-2 pr-3">From</th><th className="py-2">Joined</th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <tr key={r.id} className="border-t border-border align-top">
                <td className="py-2 pr-3 font-semibold text-text-primary">{r.name || '—'}</td>
                <td className="py-2 pr-3 text-text-secondary">{[r.phone, r.email].filter(Boolean).join(' · ') || '—'}</td>
                <td className="py-2 pr-3 capitalize">{r.game}</td>
                <td className="py-2 pr-3 text-text-secondary">{r.source || '—'}</td>
                <td className="py-2 text-text-secondary">{when(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
