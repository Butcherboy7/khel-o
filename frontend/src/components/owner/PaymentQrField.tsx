'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { uploadPaymentQr } from '@/lib/api/owner';

/** Pick a picture of the café's payment QR. Calls onChange with the saved address, or null when removed. */
export function PaymentQrField({ value, onChange, disabled }: { value: string | null | undefined; onChange: (url: string | null) => void | Promise<void>; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      await onChange(await uploadPaymentQr(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The QR did not upload. Try again.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-caption font-semibold text-text-primary">Payment QR (optional)</span>
      <p className="text-caption text-text-secondary">A screenshot of your UPI QR, so we can pay you either way. It is only seen by the KHEL-O team.</p>
      <div className="flex items-center gap-3">
        {value ? (
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element -- owner-uploaded image from our bucket */}
            <img src={value} alt="Your payment QR" className="h-24 w-24 rounded-xl border border-border bg-white object-contain" />
            <button type="button" aria-label="Remove the QR" disabled={busy || disabled} onClick={() => { setError(null); void onChange(null); }} className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-text-primary text-white">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ) : null}
        <button type="button" disabled={busy || disabled} onClick={() => input.current?.click()} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 font-bold text-text-primary disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ImagePlus className="h-4 w-4" aria-hidden />}
          {value ? 'Replace QR' : 'Upload QR'}
        </button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
      </div>
      {error && <p role="alert" className="text-caption text-error">{error}</p>}
    </div>
  );
}
