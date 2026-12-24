'use client';

import { useState } from 'react';
import { BottomSheet } from '@/components/ui';
import { useAuthStore } from '@/store/authStore';
import { updateMe } from '@/lib/api/auth';

/**
 * Signed in but no number on file (Google never gives one): asked here, over checkout, and saving it
 * carries straight on to payment. One button, so nobody has to save and then find Pay again.
 */
export function CheckoutPhoneSheet({ isOpen, onClose, onSaved, action, hold = false }: {
  isOpen: boolean; onClose: () => void; onSaved: () => void; action: string; hold?: boolean;
}) {
  const setUser = useAuthStore((s) => s.setUser);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    if (!/^[6-9]\d{9}$/.test(phone)) { setError('Enter a 10-digit mobile number starting with 6 to 9.'); return; }
    setError(''); setSaving(true);
    try {
      const res = await updateMe({ phoneNumber: `+91 ${phone}` });
      onSaved();
      setUser(res.user);
    } catch (e) {
      setError((e as { message?: string })?.message || 'Could not save. Please try again.');
    } finally { setSaving(false); }
  };

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Last step: your phone number">
      <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
        <p className="-mt-1 text-caption text-text-secondary">
          {hold ? 'The café is holding this slot and may need to reach you.' : 'So the café and KHEL-O can reach you about this booking.'} You only do this once.
        </p>
        <div className="relative mt-3">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-body font-bold text-text-secondary" aria-hidden>+91</span>
          <input
            type="tel" inputMode="numeric" autoComplete="tel-national" value={phone} aria-label="10-digit mobile number"
            aria-invalid={Boolean(error)}
            // Autofill and paste often bring the country code or a leading 0: keep the last 10 digits.
            onChange={(e) => { const d = e.target.value.replace(/\D/g, ''); setPhone(d.length > 10 ? d.slice(-10) : d); setError(''); }}
            className="h-14 w-full rounded-xl border-2 border-border bg-card pl-14 pr-3 text-body-emphasis font-semibold outline-none focus:border-primary"
          />
        </div>
        {error && <p role="alert" className="mt-2 text-caption font-semibold text-error">{error}</p>}
        <button type="submit" disabled={saving} className="btn-depth mt-4 min-h-[52px] w-full rounded-2xl bg-primary px-6 font-heading text-btn font-bold text-white disabled:opacity-60">
          {saving ? 'Saving' : action}
        </button>
      </form>
    </BottomSheet>
  );
}
