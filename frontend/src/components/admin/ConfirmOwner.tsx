'use client';

import { useState } from 'react';
import { BottomSheet } from '@/components/ui';
import { btnPrimary, btnSoft } from '@/components/acquisition/bits';
import type { OwnerBlock } from '@/lib/api/acquisition';
import { cn } from '@/lib/cn';

const last10 = (v?: string | null) => (v ?? '').replace(/\D/g, '').slice(-10);

/** "Is this the real owner?" A form link can be forwarded, so the founder says who gets the café, every time. */
export function ConfirmOwner({ cafeName, owner, logins, publicPhones, mode, busy, onYes, onSkip, onClose }: {
  cafeName: string; owner: OwnerBlock; logins: string[]; publicPhones: (string | null | undefined)[]; mode: 'publish' | 'give'; busy: boolean;
  onYes: (email: string) => void; onSkip: () => void; onClose: () => void;
}) {
  const [pick, setPick] = useState(logins.length === 1 ? logins[0] : '');
  const c = owner.contact;
  const given = [c?.whatsapp, c?.phone].map(last10).filter((x) => x.length === 10);
  const known = publicPhones.map(last10).filter((x) => x.length === 10 && x !== '0000000000');
  const same = given.some((g) => known.includes(g));
  const call = c?.phone || c?.whatsapp;
  return (
    <BottomSheet isOpen onClose={onClose} title={`Who runs ${cafeName}?`}>
      <div className="space-y-4" data-testid="confirm-owner">
        <p className="text-body text-text-secondary">They get the café dashboard: prices, bookings and money details. Be sure it’s really them.</p>
        <div className="space-y-1 text-body text-text-primary">
          <p>{[c?.name || owner.claimantName, c?.role].filter(Boolean).join(' · ') || 'No name given'}</p>
          {call && <p><a className="inline-flex min-h-11 items-center font-semibold text-primary-dark underline" href={`tel:${call}`}>{call}</a></p>}
        </div>
        {given.length > 0 && known.length > 0 && <p className={cn('rounded-xl px-3 py-2 text-body', same ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-950')}>{same ? 'Their number is the same as the café’s public number.' : 'Their number is not the café’s public number. Call the café’s number and ask before you say yes.'}</p>}
        <fieldset className="space-y-2">
          <legend className="mb-2 text-caption font-semibold text-text-primary">{logins.length > 1 ? `${logins.length} people signed in for this café. Pick the owner` : 'Their login'}</legend>
          {logins.map((e) => (
            <label key={e} className={cn('flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 text-body', pick === e ? 'border-primary bg-primary/5' : 'border-border')}>
              <input type="radio" name="owner" className="h-5 w-5 flex-none" checked={pick === e} onChange={() => setPick(e)} /><span className="min-w-0 break-all">{e}</span>
            </label>
          ))}
        </fieldset>
        <button type="button" disabled={!pick || busy} onClick={() => onYes(pick)} className={cn(btnPrimary, 'w-full')} data-testid="confirm-owner-yes">{busy ? 'Saving…' : mode === 'publish' ? 'Yes, publish and give the dashboard' : 'Yes, give the dashboard'}</button>
        {mode === 'publish' && <button type="button" disabled={busy} onClick={onSkip} className={cn(btnSoft, 'w-full')}>Not sure: publish only</button>}
      </div>
    </BottomSheet>
  );
}
