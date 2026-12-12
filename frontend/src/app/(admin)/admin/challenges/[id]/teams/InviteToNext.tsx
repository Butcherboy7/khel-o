'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import type { TeamDesk } from '@/lib/api/teamChallenges';

const KEY = (slug: string) => `khelo-invite-next-${slug}`;

/**
 * "We are planning another one. Would you join?" One tap per person opens WhatsApp with the message ready.
 * Everyone who played, waited or asked about the next one is listed once (by WhatsApp number). A tick shows who
 * you already messaged (kept in this browser only). Nothing is sent from here and nobody's status changes.
 */
export function InviteToNext({ desk, slug, nextLink, text }: { desk: TeamDesk; slug: string; nextLink: string; text: (firstName: string, link: string) => string }) {
  const [sent, setSent] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    try { setSent(JSON.parse(localStorage.getItem(KEY(slug)) || '[]')); } catch { /* private window: no ticks */ }
  }, [slug]);

  const people = useMemo(() => {
    const seen = new Set<string>();
    const out: { key: string; name: string; riotId: string; phone: string; where: string }[] = [];
    const add = (m: { fullName: string; riotId: string; phone?: string; isTest?: boolean; status?: string }, where: string) => {
      const digits = (m.phone ?? '').replace(/\D/g, '').slice(-10);
      if (!digits || m.isTest || seen.has(digits)) return;
      if (m.status && !['active', 'waitlist'].includes(m.status)) return;
      seen.add(digits);
      out.push({ key: digits, name: m.fullName, riotId: m.riotId, phone: `91${digits}`, where });
    };
    for (const t of desk.teams) if (!t.isTest) for (const m of t.members) add(m, t.name);
    for (const t of desk.waitlist) if (!t.isTest) for (const m of t.members) add(m, `${t.name} (waitlist)`);
    for (const s of desk.solos) add(s, 'solo');
    for (const i of desk.interested) add(i, 'asked about the next one');
    return out;
  }, [desk]);

  const done = people.filter((p) => sent.includes(p.key)).length;
  const mark = (key: string) => {
    const next = Array.from(new Set([...sent, key]));
    setSent(next);
    try { localStorage.setItem(KEY(slug), JSON.stringify(next)); } catch { /* ignore */ }
  };
  const first = (n: string) => n.trim().split(/\s+/)[0] || 'there';

  if (!people.length) return null;
  return (
    <details className="mt-4 rounded-2xl border border-primary/40 bg-card p-4">
      <summary className="cursor-pointer list-none text-body font-bold text-text-primary">
        Invite everyone to the next one · {done} of {people.length} messaged
      </summary>
      <p className="mt-2 text-body-sm text-text-secondary">One tap opens WhatsApp with this message ready to send:</p>
      <p className="mt-1 whitespace-pre-line rounded-xl bg-surface p-3 text-body-sm text-text-primary">{text('Name', nextLink)}</p>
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
                <b>{p.name}</b> <span className="text-text-secondary">· {p.riotId} · {p.where}</span>
              </span>
              <a
                href={`https://wa.me/${p.phone}?text=${encodeURIComponent(text(first(p.name), nextLink))}`}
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
