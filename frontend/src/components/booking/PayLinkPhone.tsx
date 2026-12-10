'use client';

import { useState } from 'react';
import { Check, Phone } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { updateMe } from '@/lib/api/auth';

/**
 * On a café's pay link: the café is holding this slot for the customer, so it needs a number to reach them on.
 * Google sign-in never gives one. Shows only to a signed-in customer with no number on file; no OTP.
 */
export function PayLinkPhone({ onSaved, hold = false }: { onSaved?: () => void; hold?: boolean }) {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  if (!user || user.phoneNumber) return null;

  const save = async () => {
    if (!/^[6-9]\d{9}$/.test(phone)) { setError('Enter a 10-digit mobile number starting with 6 to 9.'); return; }
    setError(''); setSaving(true);
    try {
      const res = await updateMe({ phoneNumber: `+91 ${phone}` });
      setUser(res.user);
      onSaved?.();
    } catch (e) {
      setError((e as { message?: string })?.message || 'Could not save. Please try again.');
    } finally { setSaving(false); }
  };

  return (
    <div data-testid="paylink-phone" className="rounded-2xl border border-[#F0D9A0] bg-[#FFF8E8] p-3.5">
      <p className="flex items-center gap-2 text-body font-bold text-text-primary"><Phone className="h-4 w-4" aria-hidden />Your phone number</p>
      <p className="mt-0.5 text-caption text-text-secondary">{hold ? 'The café is holding this slot for you and may need to reach you. Add it, then pay.' : 'So the café and KHEL-O can reach you about this booking. Add it, then pay.'}</p>
      <div className="mt-2.5 flex gap-2">
        <div className="relative flex-1">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-caption font-bold text-text-secondary">+91</span>
          <input
            type="tel" inputMode="numeric" value={phone} maxLength={10} aria-label="10-digit mobile number"
            onChange={(e) => { setPhone(e.target.value.replace(/\D/g, '')); setError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
            className="h-12 w-full rounded-xl border-2 border-border bg-card pl-11 pr-3 text-body outline-none focus:border-primary"
          />
        </div>
        <button type="button" onClick={save} disabled={saving} className="inline-flex h-12 items-center gap-1.5 rounded-xl bg-primary px-4 font-bold text-white disabled:opacity-60">
          <Check className="h-4 w-4" aria-hidden />{saving ? 'Saving' : 'Save'}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-caption font-semibold text-primary-dark">{error}</p>}
    </div>
  );
}
