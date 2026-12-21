'use client';

import { useState } from 'react';
import { revealContact } from '@/lib/api/adminBehaviour';

/** Masked contact; named admins get a button that shows the real phone/email (each press is logged). */
export function ContactReveal({ userId, phone, email, allowed }: { userId: string; phone: string | null; email: string | null; allowed: boolean }) {
  const [real, setReal] = useState<{ phone: string | null; email: string } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const show = async () => {
    setBusy(true);
    setErr('');
    try {
      setReal(await revealContact(userId));
    } catch {
      setErr('Not allowed, or something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      {real ? (
        <>
          {real.phone && <a href={`tel:${real.phone}`} className="font-semibold text-primary underline">{real.phone}</a>}
          <span className="text-text-primary">{real.email}</span>
        </>
      ) : (
        <>
          <span className="text-text-secondary">{phone ?? 'no phone'}</span>
          <span className="text-text-secondary">{email ?? ''}</span>
          {allowed && (
            <button type="button" onClick={show} disabled={busy} className="min-h-[32px] rounded-lg border border-border px-2 text-caption font-semibold text-text-primary hover:bg-surface">
              {busy ? '…' : 'Show contact'}
            </button>
          )}
        </>
      )}
      {err && <span className="text-caption text-error">{err}</span>}
    </span>
  );
}
