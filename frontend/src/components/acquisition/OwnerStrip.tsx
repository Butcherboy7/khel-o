'use client';

import { useState } from 'react';
import { BellRing, MapPin, Phone, Smartphone, UserCheck } from 'lucide-react';
import { takeBackCafe, type OwnerBlock } from '@/lib/api/acquisition';
import type { ApiError } from '@/lib/api/errors';
import { ago } from '@/lib/acquisition/words';
import { btnSmall } from './bits';
import { LinkOpened } from './LinkOpened';

const chip = (on: boolean) => `inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-caption font-semibold ${on ? 'bg-emerald-100 text-emerald-900' : 'bg-surface text-text-secondary'}`;

/** Who applied, how to reach them, and whether a push will land. Admin also sees the sign-in email and can take owner access back. */
export function OwnerStrip({ cafeId, owner, isAdmin, noIntern, onChanged }: { cafeId: string; owner?: OwnerBlock; isAdmin: boolean; noIntern?: boolean; onChanged?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!owner) return null;
  const c = owner.contact ?? {};
  const has = owner.source === 'self' || owner.claimed || c.whatsapp || c.phone || owner.installedAt || owner.alertsOnAt || owner.submittedAt || owner.opens?.sentAt;
  if (!has) return null;
  const takeBack = async () => {
    if (!window.confirm('Take the café login back from this owner? The café stays published.')) return;
    setBusy(true); setMsg('');
    try { await takeBackCafe(cafeId); setMsg('Owner access taken back.'); onChanged?.(); } catch (e) { setMsg((e as ApiError)?.message || 'Could not do that.'); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-2 rounded-2xl border border-border bg-card p-4" aria-label="The owner">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-h3">The owner</h2>
        {owner.source === 'self' && <span className="rounded-full bg-primary/10 px-2.5 py-1 text-caption font-semibold text-primary">Applied themselves</span>}
        {noIntern && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-caption font-semibold text-amber-900">No intern yet</span>}
      </div>
      <p className="text-body text-text-primary">
        {[c.name, c.role].filter(Boolean).join(' · ') || owner.claimantName || 'Name not given yet'}
        {owner.claimed && <span className="ml-2 inline-flex items-center gap-1 text-caption text-text-secondary"><UserCheck className="h-4 w-4" aria-hidden /> signed in {owner.claimedAt ? ago(owner.claimedAt) : ''}</span>}
      </p>
      {(c.whatsapp || c.phone) && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body">
          {c.whatsapp && <a className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary" href={`https://wa.me/91${c.whatsapp.replace(/\D/g, '').slice(-10)}`} target="_blank" rel="noopener noreferrer">WhatsApp {c.whatsapp}</a>}
          {c.phone && c.phone !== c.whatsapp && <a className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary" href={`tel:${c.phone}`}><Phone className="h-4 w-4" aria-hidden /> Call {c.phone}</a>}
        </p>
      )}
      {owner.submittedAt && <p className="text-caption text-text-secondary">Form sent {ago(owner.submittedAt)}{owner.fixedAt ? ` · fixed your notes ${ago(owner.fixedAt)}` : ''}{owner.skipped?.length ? `. Skipped: ${owner.skipped.join(', ')}` : '. Nothing skipped'}</p>}
      <div className="flex flex-wrap gap-2">
        {!owner.handedOverAt && <LinkOpened opens={owner.opens} />}
        <span className={chip(!!(owner.installedAt || owner.installSaidAt))}><Smartphone className="h-4 w-4" aria-hidden /> {owner.installedAt ? 'App installed' : owner.installSaidAt ? 'Says app is added' : 'App not installed'}</span>
        <span className={chip(!!owner.alertsOnAt)}><BellRing className="h-4 w-4" aria-hidden /> {owner.alertsOnAt ? 'Alerts on' : 'Alerts off'}</span>
        {owner.mapsWebsiteAt && <span className={chip(true)}><MapPin className="h-4 w-4" aria-hidden /> Link on Google Maps</span>}
      </div>
      {isAdmin && owner.claimantEmail && <p className="text-caption text-text-secondary">Login: {owner.claimantEmail}{owner.claimantOwns ? ` · already owns “${owner.claimantOwns}”` : ''}</p>}
      {isAdmin && owner.otherSubmitters.length > 0 && <p className="text-caption text-amber-900">Also signed in for this café: {owner.otherSubmitters.join(', ')}</p>}
      {isAdmin && owner.handedOverAt && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
          <p className="text-caption text-text-secondary">Owner access given {ago(owner.handedOverAt)}.</p>
          <button type="button" disabled={busy} onClick={() => void takeBack()} className={btnSmall}>Take back access</button>
        </div>
      )}
      {msg && <p className="text-caption font-semibold text-text-primary" role="status">{msg}</p>}
    </section>
  );
}
