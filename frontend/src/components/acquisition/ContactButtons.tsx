'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Phone } from 'lucide-react';
import { messageOwner } from '@/lib/api/acquisition';
import { cn } from '@/lib/cn';
import { waNumber } from '@/lib/acquisition/phone';
import { btnPrimary, btnSoft } from './bits';

export const btnWhatsApp = cn(btnPrimary, 'border-transparent bg-[#1f7d47] [--edge:#14522f] hover:bg-[#1a6b3c]');
/** WhatsApp only works on mobiles; many cafés list a landline. */
export const isMobile = (p?: string | null) => !!p && /^[6-9]\d{9}$/.test(p.replace(/\D/g, '').slice(-10));

/** Opens WhatsApp with this café's message already typed (form link, or what is still missing) and notes that it was sent. */
export function useOwnerWhatsApp(cafeId: string, number?: string | null, onSent?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const w = window.open('', '_blank');        // open on the tap itself, or the phone blocks it
      try {
        const r = await messageOwner(cafeId);
        const to = r.phone ?? number;
        const url = `https://wa.me/${to ? waNumber(to) : ''}?text=${encodeURIComponent(r.message)}`;
        if (w) w.location.href = url; else window.location.href = url;
      } catch (e) { w?.close(); throw e; }
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['acq'] }); onSent?.(); },
  });
}

/**
 * The same two buttons on every intern screen: red Call on the left, green WhatsApp on the right.
 * They never swap sides and never do something different, so the thumb learns them once.
 */
export function ContactButtons({ cafeId, name, phone, whatsapp, openCafe = false, onSent, className }: {
  cafeId: string; name: string; phone?: string | null; whatsapp?: string | null; openCafe?: boolean; onSent?: () => void; className?: string;
}) {
  const router = useRouter();
  const number = whatsapp || phone;
  const wa = useOwnerWhatsApp(cafeId, number, onSent);
  return (
    <div className={className}>
      <div className="flex gap-2">
        {phone
          ? <a href={`tel:${phone}`} onClick={openCafe ? () => router.push(`/intern/cafes/${cafeId}#sec-call`) : undefined} aria-label={`Call ${name}`} className={cn(btnPrimary, 'flex-1 whitespace-nowrap sm:w-32 sm:flex-none')}><Phone className="h-4 w-4 flex-none" aria-hidden /> Call</a>
          : openCafe && <Link href={`/intern/cafes/${cafeId}#sec-call`} className={cn(btnSoft, 'flex-1 whitespace-nowrap px-2 sm:w-32 sm:flex-none')}>Find a number</Link>}
        {isMobile(number) && <button type="button" disabled={wa.isPending} onClick={() => wa.mutate()} aria-label={`WhatsApp ${name}`} className={cn(btnWhatsApp, 'flex-1 whitespace-nowrap sm:w-32 sm:flex-none')}><MessageCircle className="h-4 w-4 flex-none" aria-hidden /> WhatsApp</button>}
        {/* No WhatsApp (a landline): keep its space on a computer so Call never moves. */}
        {!isMobile(number) && <span className="hidden w-32 sm:block" aria-hidden />}
      </div>
      {wa.error && <p className="mt-1 text-caption text-error" role="alert">{(wa.error as Error).message || 'That didn’t work. Try again.'}</p>}
    </div>
  );
}
