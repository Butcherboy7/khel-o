'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { sendNewForm } from '@/lib/api/acquisition';
import type { ApiError } from '@/lib/api/errors';
import { waNumber } from '@/components/acquisition/CallPanel';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { btnPrimary, btnSoft } from '@/components/acquisition/bits';
import { cn } from '@/lib/cn';

/** For an owner from the old sign-up page: one tap moves them to the new form and opens WhatsApp with their link. */
export function SendNewForm({ cafeId, name, main = true, className, onDone, toast }: { cafeId: string; name: string; main?: boolean; className?: string; onDone: (cafeId: string) => void; toast?: (t: string, tone?: 'ok' | 'bad') => void }) {
  const [ask, setAsk] = useState(false);
  const go = useMutation({
    mutationFn: async () => {
      const w = window.open('', '_blank');           // on the tap itself, or the phone blocks it
      try {
        const r = await sendNewForm(cafeId);
        const url = `https://wa.me/${r.phone ? waNumber(r.phone) : ''}?text=${encodeURIComponent(r.message)}`;
        if (w) w.location.href = url; else window.location.href = url;
        return r;
      } catch (e) { w?.close(); throw e; }
    },
    onSuccess: (r) => { setAsk(false); toast?.(r.twin ? `Tap send in WhatsApp. There is also a Booking soon page called ${r.twin}: remove it once this one is up.` : 'WhatsApp opened with their form link. Tap send there.'); onDone(cafeId); },
  });
  return (
    <>
      <button type="button" onClick={() => setAsk(true)} className={cn(main ? btnPrimary : btnSoft, 'whitespace-nowrap', className)} data-testid="send-new-form"><MessageCircle className="h-4 w-4" aria-hidden /> Send the new form</button>
      <BottomSheet isOpen={ask} onClose={() => setAsk(false)} title={`Send ${name} the new form?`}>
        <ul className="list-disc space-y-1 pl-5 text-body text-text-primary">
          <li>What they told us before is already filled in. They check it and add what is missing.</li>
          <li>They get a KHEL-O message now, and WhatsApp opens with their link for you to send.</li>
          <li>The old application closes. You approve them from Cafés joining like everyone else.</li>
        </ul>
        {go.error && <p className="mt-3 text-body text-error" role="alert">{(go.error as unknown as ApiError).message || 'That didn’t work. Try again.'}</p>}
        <button type="button" disabled={go.isPending} onClick={() => go.mutate()} className={cn(btnPrimary, 'mt-4 min-h-12 w-full')} data-testid="send-new-form-yes">{go.isPending ? 'Getting it ready…' : 'Yes, send it'}</button>
      </BottomSheet>
    </>
  );
}
