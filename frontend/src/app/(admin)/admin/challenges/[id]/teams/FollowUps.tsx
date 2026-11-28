'use client';

import { useEffect, useState } from 'react';
import { Download, Mail, MessageCircle, Phone } from 'lucide-react';
import { adminFollowUps, type FollowUp } from '@/lib/api/teamChallenges';

const digits = (p: string) => p.replace(/\D/g, '').replace(/^0+/, '');
const wa = (p: string) => `https://wa.me/${digits(p).length === 10 ? '91' + digits(p) : digits(p)}`;

function csv(rows: FollowUp[]): string {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return ['Name,Phone,Email,Last step,When,Amount', ...rows.map((r) => [r.name, r.phone, r.email, r.step, r.at, r.amount].map(q).join(','))].join('\n');
}

/** People who tapped Sign up or started paying but are not registered: who to message and ask why. */
export function FollowUps({ id }: { id: string }) {
  const [rows, setRows] = useState<FollowUp[] | null>(null);
  const [anon, setAnon] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    adminFollowUps(id).then((d) => { setRows(d.people); setAnon(d.tappedWithoutAccount); }).catch(() => setFailed(true));
  }, [id]);

  const download = () => {
    const url = URL.createObjectURL(new Blob([csv(rows ?? [])], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'signup-follow-ups.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="mt-4 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-body font-semibold text-text-primary">People to follow up{rows ? ` (${rows.length})` : ''}</h2>
        {rows && rows.length > 0 && (
          <button type="button" onClick={download} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-caption font-semibold text-text-primary hover:bg-surface">
            <Download className="h-4 w-4" aria-hidden /> CSV
          </button>
        )}
      </div>
      <p className="mt-1 text-body-sm text-text-secondary">Tapped Sign up or started paying, but didn’t finish. Message them and ask why.</p>
      {failed && <p className="mt-2 text-body-sm text-error">Couldn’t load. Refresh to try again.</p>}
      {rows && rows.length === 0 && <p className="mt-2 text-body-sm text-text-secondary">Nobody with an account yet.</p>}
      <ul className="mt-3 flex flex-col gap-2">
        {(rows ?? []).map((r, i) => (
          <li key={i} className="rounded-xl bg-surface p-3">
            <p className="text-body font-semibold text-text-primary">{r.name}</p>
            <p className="text-caption text-text-secondary">
              {r.step}{r.amount ? ` · Rs ${r.amount}` : ''} · {new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
            </p>
            <p className="mt-1 break-all text-caption text-text-primary">{r.phone || 'No number'} · {r.email}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {r.phone && (
                <>
                  <a href={wa(r.phone)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-success/15 px-2.5 text-caption font-semibold text-success"><MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp</a>
                  <a href={`tel:${r.phone}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-caption font-semibold text-text-primary"><Phone className="h-4 w-4" aria-hidden /> Call</a>
                </>
              )}
              <a href={`mailto:${r.email}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-caption font-semibold text-text-primary"><Mail className="h-4 w-4" aria-hidden /> Email</a>
            </div>
          </li>
        ))}
      </ul>
      {anon > 0 && <p className="mt-3 text-caption text-text-secondary">{anon} more tapped Sign up without an account, so there’s no contact for them.</p>}
    </section>
  );
}
