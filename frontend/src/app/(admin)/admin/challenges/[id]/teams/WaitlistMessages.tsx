'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, MessageCircle } from 'lucide-react';
import type { TeamDesk } from '@/lib/api/teamChallenges';
import { waitlistToTwoPointO } from './waitlistInvite';

const KEY = (slug: string) => `khelo-waitlist-msg-${slug}`;

/**
 * One tap per person: opens WhatsApp with the "sorry, not this time, join the community" message ready to send.
 * A tick shows who you already messaged (kept in this browser only). Nobody's status changes.
 */
export function WaitlistMessages({ desk, slug, community, next = false }: { desk: TeamDesk; slug: string; community: string; next?: boolean }) {
  const [sent, setSent] = useState<string[]>([]);
  useEffect(() => {
    try { setSent(JSON.parse(localStorage.getItem(KEY(slug)) || '[]')); } catch { /* private window: no ticks */ }
  }, [slug]);

  const people = useMemo(() => {
    const seen = new Set<string>();
    const out: { key: string; name: string; riotId: string; phone: string; team: string | null }[] = [];
    const add = (name: string, riotId: string, phone: string | undefined, team: string | null) => {
      const digits = (phone ?? '').replace(/\D/g, '');
      if (!digits || seen.has(digits)) return;
      seen.add(digits);
      out.push({ key: digits, name, riotId, phone: digits, team });
    };
    for (const t of desk.waitlist) for (const m of t.members) if (m.status === 'waitlist' || m.status === 'active') add(m.fullName, m.riotId, m.phone, t.name);
    for (const s of desk.solos) if (s.status === 'waitlist') add(s.fullName, s.riotId, s.phone, null);
    return out;
  }, [desk]);

  const mark = (key: string) => {
    const next = Array.from(new Set([...sent, key]));
    setSent(next);
    try { localStorage.setItem(KEY(slug), JSON.stringify(next)); } catch { /* ignore */ }
  };
  const text = (name: string) => next
    ? waitlistToTwoPointO(name.trim().split(/\s+/)[0] || 'there')
    : `Hi ${name.trim().split(/\s+/)[0]}, we are from KHEL-O. We are sorry we could not onboard you in this tournament because of the limited number of PCs we have. For the next tournament, we will make sure you join. Please join our community so you stay updated and get to know about everything: ${community}`;

  if (!people.length) return null;
  return (
    <section className="mb-5 rounded-2xl border border-border bg-card p-4">
      <h2 className="text-body font-bold text-text-primary">Message the waitlist on WhatsApp</h2>
      <p className="mt-1 text-body-sm text-text-secondary">
        {next ? 'One tap opens WhatsApp with the VALO 2.0 invite for people who waited, ready to send, with the banner link.' : 'One tap opens WhatsApp with “sorry, not this time, join the community” ready to send.'} {sent.filter((k) => people.some((p) => p.key === k)).length} of {people.length} messaged.
      </p>
      <ul className="mt-3 flex flex-col gap-1.5">
        {people.map((p) => {
          const done = sent.includes(p.key);
          return (
            <li key={p.key} className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2">
              <span className="min-w-0 text-body-sm text-text-primary">
                <b>{p.name}</b> <span className="text-text-secondary">· {p.riotId}{p.team ? ` · ${p.team}` : ' · solo'}</span>
              </span>
              <a
                href={`https://wa.me/${p.phone}?text=${encodeURIComponent(text(p.name))}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => mark(p.key)}
                className="inline-flex min-h-[40px] flex-shrink-0 items-center gap-1.5 rounded-xl bg-[#25D366] px-3 text-caption font-bold text-[#06210F]"
              >
                {done ? <Check className="h-4 w-4" aria-hidden /> : <MessageCircle className="h-4 w-4" aria-hidden />} {done ? 'Sent' : 'WhatsApp'}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
