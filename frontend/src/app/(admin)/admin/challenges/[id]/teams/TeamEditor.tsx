'use client';

import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { adminTeams, type DeskTeam, type Member } from '@/lib/api/teamChallenges';

const RANKS = ['Unrated', 'Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ascendant', 'Immortal', 'Radiant'];
const field = 'h-10 w-full min-w-0 rounded-xl border border-border bg-card px-3 text-body-sm text-text-primary';
const btn = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-caption font-semibold text-text-primary hover:bg-surface disabled:opacity-50';
const btnPrimary = 'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-caption font-semibold text-white hover:bg-primary/90 disabled:opacity-50';

type Act = (k: string, fn: () => Promise<unknown>, done: string) => Promise<unknown>;

/** Fix a team's name and each player's details (name, Riot ID, rank, WhatsApp number). Checked like the sign-up form. */
export function TeamEditor({ t, id, act, busy }: { t: DeskTeam; id: string; act: Act; busy: string | null }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(t.name);
  if (!open) {
    return <button type="button" className={`${btn} mt-3`} onClick={() => { setName(t.name); setOpen(true); }}><Pencil className="h-4 w-4" /> Edit team and players</button>;
  }
  return (
    <div className="mt-3 rounded-2xl border border-primary/40 bg-surface p-3">
      <p className="text-body-sm font-bold text-text-primary">Edit {t.name}</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-caption font-semibold text-text-secondary">Team name
          <input className={`${field} mt-1`} value={name} onChange={(e) => setName(e.target.value)} maxLength={20} />
        </label>
        <button type="button" className={btnPrimary} disabled={busy === `tn${t.id}` || name.trim() === t.name}
          onClick={() => act(`tn${t.id}`, () => adminTeams.renameTeam(id, t.id, name.trim()), 'Team name saved.')}>Save name</button>
      </div>
      <ul className="mt-3 flex flex-col gap-2">
        {t.members.filter((m) => m.status === 'active' || m.status === 'waitlist').map((m) => (
          <PlayerRow key={m.id} m={m} t={t} id={id} act={act} busy={busy} />
        ))}
      </ul>
      <button type="button" className={`${btn} mt-3`} onClick={() => setOpen(false)}>Done</button>
    </div>
  );
}

function PlayerRow({ m, t, id, act, busy }: { m: Member; t: DeskTeam; id: string; act: Act; busy: string | null }) {
  const [v, setV] = useState({ fullName: m.fullName, riotId: m.riotId, rank: m.rank ?? 'Unrated', phone: m.phone ?? '' });
  const dirty = v.fullName !== m.fullName || v.riotId !== m.riotId || v.rank !== (m.rank ?? 'Unrated') || v.phone !== (m.phone ?? '');
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <li className="rounded-xl border border-border bg-card p-2.5">
      <p className="mb-1.5 text-caption font-semibold uppercase tracking-wide text-text-secondary">{m.role}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <input className={field} value={v.fullName} onChange={set('fullName')} aria-label="Full name" placeholder="Full name" />
        <input className={field} value={v.riotId} onChange={set('riotId')} aria-label="Riot ID" placeholder="Name#TAG" />
        <select className={field} value={v.rank} onChange={set('rank')} aria-label="Rank">{RANKS.map((r) => <option key={r}>{r}</option>)}</select>
        <input className={field} value={v.phone} onChange={set('phone')} aria-label="WhatsApp number" placeholder="WhatsApp number" inputMode="tel" />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={!dirty || busy === `pe${m.id}`}
          onClick={() => act(`pe${m.id}`, () => adminTeams.editPlayer(id, m.id, v), `${v.fullName} saved.`)}>Save player</button>
        {t.kind === 'solo_group' && m.role === 'player' && (
          <button type="button" className={btn} disabled={busy === `pc${m.id}`}
            onClick={() => act(`pc${m.id}`, () => adminTeams.editPlayer(id, m.id, { makeCaptain: true }), `${m.fullName} is now the captain.`)}>Make captain</button>
        )}
      </div>
    </li>
  );
}
