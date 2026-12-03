'use client';

import { MessageCircle } from 'lucide-react';
import type { TeamDesk } from '@/lib/api/teamChallenges';

/** People who left their details after sign-ups closed (for the next challenge, and teams to scout). */
export function Interested({ desk }: { desk: TeamDesk }) {
  const rows = desk.interested;
  if (!rows.length) return <p className="text-body-sm text-text-secondary">Nobody yet. After sign-ups close, the challenge page offers “Get the next Valorant challenge first”.</p>;
  const text = (name: string) => `Hi ${name.trim().split(/\s+/)[0]}, this is Abdullah from KHEL-O. Thanks for your interest in the next Valorant challenge. I will message you here as soon as it is announced.`;
  return (
    <ul className="flex flex-col gap-1.5">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2">
          <span className="min-w-0 break-words text-body-sm text-text-primary">
            <b>{r.fullName}</b> <span className="text-text-secondary">· {r.riotId} · {r.rank ?? 'Unrated'}{r.team ? ` · team ${r.team}` : ''}</span>
          </span>
          <a href={`https://wa.me/${(r.phone ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(text(r.fullName))}`} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-[40px] flex-shrink-0 items-center gap-1.5 rounded-xl bg-[#25D366] px-3 text-caption font-bold text-[#06210F]">
            <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
          </a>
        </li>
      ))}
    </ul>
  );
}
