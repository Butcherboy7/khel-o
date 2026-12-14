'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import { getChallenge } from '@/lib/api/challenges';
import { adminTeams, type TeamDesk } from '@/lib/api/teamChallenges';

const KEY = (slug: string) => `khelo-invite-next-${slug}`;

export type InviteRole = 'champion' | 'runnerUp' | 'captain' | 'player' | 'waitlist' | 'other';
export type InvitePerson = { first: string; team: string; role: InviteRole };

const TAG: Record<InviteRole, string> = {
  champion: 'Champions', runnerUp: 'Runners-up', captain: 'Captain', player: 'Player', waitlist: 'Waitlist', other: 'Solo / asked',
};

const digits10 = (phone?: string) => (phone ?? '').replace(/\D/g, '').slice(-10);

/**
 * Invite last time's players to the next edition. One tap per person opens WhatsApp with a message written for
 * them (champions, runners-up, captains, players, waitlist). The link in it shows the next edition's banner as
 * its preview. People already signed up for the next one are left out. Ticks are kept in this browser only.
 * Nothing is sent from here and nobody's status changes.
 */
export function InviteToNext({ desk, slug, nextSlug, message }: {
  desk: TeamDesk;
  slug: string;
  nextSlug: string;
  message: (p: InvitePerson) => string;
}) {
  const [sent, setSent] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  // Phones already in the next edition (null while loading or if it can't be read: then nobody is hidden).
  const [inNext, setInNext] = useState<Set<string> | null>(null);
  useEffect(() => {
    try { setSent(JSON.parse(localStorage.getItem(KEY(slug)) || '[]')); } catch { /* private window: no ticks */ }
  }, [slug]);
  useEffect(() => {
    let live = true;
    getChallenge(nextSlug)
      .then((c) => adminTeams.desk(c.id))
      .then((d) => {
        const s = new Set<string>();
        for (const t of [...d.teams, ...d.waitlist]) if (!t.isTest) for (const m of t.members) { const p = digits10(m.phone); if (p) s.add(p); }
        for (const m of d.solos) { const p = digits10(m.phone); if (p) s.add(p); }
        if (live) setInNext(s);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [nextSlug]);

  const { people, already } = useMemo(() => {
    const seen = new Set<string>();
    const out: { key: string; name: string; riotId: string; phone: string; role: InviteRole; team: string }[] = [];
    let skipped = 0;
    const top = desk.rewards.ready ? desk.rewards.top?.id : undefined;
    const second = desk.rewards.ready ? desk.rewards.second?.id : undefined;
    const add = (m: { fullName: string; riotId: string; phone?: string; isTest?: boolean; status?: string }, role: InviteRole, team: string) => {
      const d = digits10(m.phone);
      if (!d || m.isTest || seen.has(d)) return;
      if (m.status && !['active', 'waitlist'].includes(m.status)) return;
      seen.add(d);
      if (inNext?.has(d)) { skipped += 1; return; }
      out.push({ key: d, name: m.fullName, riotId: m.riotId, phone: `91${d}`, role, team });
    };
    for (const t of desk.teams) {
      if (t.isTest) continue;
      for (const m of t.members) {
        const role: InviteRole = t.id === top ? 'champion' : t.id === second ? 'runnerUp' : m.role === 'captain' ? 'captain' : 'player';
        add(m, role, t.name);
      }
    }
    for (const t of desk.waitlist) if (!t.isTest) for (const m of t.members) add(m, 'waitlist', t.name);
    for (const s of desk.solos) add(s, s.status === 'waitlist' ? 'waitlist' : 'other', '');
    for (const i of desk.interested) add(i, 'other', i.team ?? '');
    return { people: out, already: skipped };
  }, [desk, inNext]);

  const done = people.filter((p) => sent.includes(p.key)).length;
  const mark = (key: string) => {
    const next = Array.from(new Set([...sent, key]));
    setSent(next);
    try { localStorage.setItem(KEY(slug), JSON.stringify(next)); } catch { /* ignore */ }
  };
  const first = (n: string) => n.trim().split(/\s+/)[0] || 'there';
  const samples: InvitePerson[] = [
    { first: 'Name', team: 'NHK', role: 'champion' },
    { first: 'Name', team: 'Code Esports', role: 'runnerUp' },
    { first: 'Name', team: 'Your team', role: 'captain' },
    { first: 'Name', team: 'Your team', role: 'player' },
    { first: 'Name', team: '', role: 'waitlist' },
    { first: 'Name', team: '', role: 'other' },
  ];

  if (!people.length && !already) return null;
  return (
    <details className="mt-4 rounded-2xl border border-primary/40 bg-card p-4">
      <summary className="cursor-pointer list-none text-body font-bold text-text-primary">
        Invite last time&apos;s players to 2.0 · {done} of {people.length} messaged
        {already > 0 && <span className="font-normal text-text-secondary"> · {already} already signed up (hidden)</span>}
      </summary>
      <p className="mt-2 text-body-sm text-text-secondary">
        Tip: send the 1.0 film first (<b>VALO-1.0-film-for-whatsapp.mp4</b>), then tap WhatsApp below. Wait for the link&apos;s
        banner to load in the chat before you press send. Each person gets the message for their role.
      </p>
      <details className="mt-2 rounded-xl bg-surface p-3">
        <summary className="cursor-pointer text-body-sm font-bold text-text-primary">See the messages</summary>
        {samples.map((s) => (
          <div key={s.role} className="mt-3">
            <p className="text-caption font-bold uppercase tracking-wide text-text-secondary">{TAG[s.role]}</p>
            <p className="mt-1 whitespace-pre-line text-body-sm text-text-primary">{message(s)}</p>
          </div>
        ))}
      </details>
      <button
        type="button"
        onClick={() => { navigator.clipboard?.writeText(people.map((p) => `${p.name}: +${p.phone}`).join('\n')).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => undefined); }}
        className="mt-2 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border px-3 text-caption font-bold text-text-primary"
      >
        {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} Copy all numbers
      </button>
      <ul className="mt-3 flex flex-col gap-1.5">
        {people.map((p) => {
          const was = sent.includes(p.key);
          return (
            <li key={p.key} className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2">
              <span className="min-w-0 text-body-sm text-text-primary">
                <b>{p.name}</b>{' '}
                <span className="text-text-secondary">· {TAG[p.role]}{p.team ? ` · ${p.team}` : ''}</span>
              </span>
              <a
                href={`https://wa.me/${p.phone}?text=${encodeURIComponent(message({ first: first(p.name), team: p.team, role: p.role }))}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => mark(p.key)}
                className="inline-flex min-h-[40px] flex-shrink-0 items-center gap-1.5 rounded-xl bg-[#25D366] px-3 text-caption font-bold text-[#06210F]"
              >
                {was ? <Check className="h-4 w-4" aria-hidden /> : <MessageCircle className="h-4 w-4" aria-hidden />} {was ? 'Sent' : 'WhatsApp'}
              </a>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
