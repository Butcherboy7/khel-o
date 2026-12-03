'use client';

import { MessageCircle } from 'lucide-react';
import type { DeskTeam, TeamDesk } from '@/lib/api/teamChallenges';

const btn = 'inline-flex min-h-[40px] flex-shrink-0 items-center gap-1.5 rounded-xl bg-[#25D366] px-3 text-caption font-bold text-[#06210F]';

/** The teams made from solo players: one tap opens WhatsApp to each member with their team, their teammates and ranks. */
export function SoloTeams({ desk }: { desk: TeamDesk }) {
  const groups = desk.teams.filter((t) => t.kind === 'solo_group');
  if (!groups.length) return null;
  const link = `https://khel-o.com/challenge/${desk.challenge.slug}/me`;
  const text = (t: DeskTeam, first: string) => {
    const mates = t.members.filter((x) => x.status === 'active' && x.role !== 'sub');
    const list = mates.map((x, i) => `${i + 1}. ${x.fullName}: ${x.riotId}, ${x.rank ?? 'Unrated'}`).join('\n');
    return [
      `Hi ${first}, this is Abdullah from KHEL-O. I am organising the Valorant 5v5 at XQZ, Gachibowli, on Sat 5 Dec, where you signed up as a solo player.`,
      '',
      `You are in *${t.name}* with these players:`,
      list,
      '',
      'What I need from you:',
      '1. Pick a team name.',
      '2. Decide who your captain is.',
      '3. Reply here with both. If you want a change, tell me too.',
      '',
      `I am making a WhatsApp group named ${t.name} for all of you.`,
      `Your team and everyone's number: ${link}`,
    ].join('\n');
  };
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="text-body font-bold text-text-primary">Teams made from solos: message each player</h2>
      <p className="mt-1 text-body-sm text-text-secondary">One tap opens WhatsApp with their team, their teammates (names, Riot IDs, ranks) and the group plan, ready to send.</p>
      <div className="mt-3 flex flex-col gap-4">
        {groups.map((t) => (
          <div key={t.id}>
            <p className="text-body-sm font-bold text-text-primary">{t.name}</p>
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {t.members.filter((m) => m.status === 'active' && m.role !== 'sub').map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2">
                  <span className="min-w-0 break-words text-body-sm text-text-primary"><b>{m.fullName}</b> <span className="text-text-secondary">· {m.rank ?? 'Unrated'}{m.role === 'captain' ? ' · captain' : ''}</span></span>
                  <a className={btn} target="_blank" rel="noopener noreferrer"
                    href={`https://wa.me/${(m.phone ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(text(t, m.fullName.trim().split(/\s+/)[0]))}`}>
                    <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
