'use client';

import { useEffect, useState } from 'react';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { HELP_WHATSAPP } from '@/components/support/WhatsAppHelp';
import { trackAction } from '@/lib/api/analyticsEvents';
import { cn } from '@/lib/cn';

export interface NudgeSlot {
  tier?: string | null; date?: string | null; time?: string | null; hours?: number | null; players?: number | null; total?: number | null;
}

const REASONS = [
  { id: 'price', label: 'Too expensive' },
  { id: 'time', label: 'My time isn’t free' },
  { id: 'pay_later', label: 'I’d rather pay at the café' },
  { id: 'unsure', label: 'Not sure about the café' },
  { id: 'looking', label: 'Just looking' },
] as const;
type Reason = (typeof REASONS)[number]['id'];

function niceDate(d?: string | null): string {
  if (!d) return '';
  const dt = new Date(`${d}T00:00:00`);
  return Number.isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** The WhatsApp message a gamer sends to hold a slot: everything we need to send them a pay link, already typed. */
export function holdMessage(cafeName: string, s: NudgeSlot, reason?: Reason): string {
  const parts = [
    s.tier, s.date ? `on ${niceDate(s.date)}` : null, s.time ? `at ${s.time.slice(0, 5)}` : null,
    s.hours ? `for ${s.hours} hr` : null, s.players ? `${s.players} player${s.players > 1 ? 's' : ''}` : null,
  ].filter(Boolean).join(', ');
  const ask = reason === 'price' ? 'Is there a better price or an offer?'
    : reason === 'time' ? 'That time doesn’t work for me. What else is free?'
    : reason === 'unsure' ? 'I have a question about the café first.'
    : 'Can you hold it for me? I’ll confirm here.';
  return `Hi KHEL-O, I want to play at ${cafeName}${parts ? `: ${parts}` : ''}. ${ask}`;
}

/**
 * For gamers who open the booking screen and stop (96% did, Dec 2026): a way to hold the slot on WhatsApp
 * without paying online, and, after a short wait, one tap to say what's stopping them. Each tap is logged
 * (wa_hold / bk_stuck) and a signed-in gamer's tap pings the founder, who then sends a slot link.
 */
export function BookingNudge({ cafeId, cafeName, slot, paying, onShowOffers }: {
  cafeId: string; cafeName: string; slot: NudgeSlot; paying: boolean; onShowOffers?: () => void;
}) {
  const [askOpen, setAskOpen] = useState(false);
  const [reason, setReason] = useState<Reason | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (paying || dismissed) return;
    const t = setTimeout(() => setAskOpen(true), 35_000);
    return () => clearTimeout(t);
  }, [paying, dismissed]);

  const waLink = (r?: Reason) => `https://wa.me/${HELP_WHATSAPP}?text=${encodeURIComponent(holdMessage(cafeName, slot, r))}`;
  const hold = (r?: Reason) => trackAction('wa_hold', { ...slot, reason: r ?? null }, cafeId);

  const pick = (r: Reason) => {
    setReason(r);
    trackAction('bk_stuck', { ...slot, reason: r }, cafeId);
  };

  const card = 'rounded-2xl border border-border bg-card px-4 py-3';
  const waBtn = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-body font-bold text-[#06301f]';

  if (paying) return null;

  return (
    <div className="flex flex-col gap-2">
      {askOpen && !dismissed && (
        <div className={cn(card, 'flex flex-col gap-2.5')} role="region" aria-label="What's stopping you?">
          {!reason ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <p className="text-body font-bold text-text-primary">What’s stopping you?</p>
                <button type="button" onClick={() => setDismissed(true)} className="min-h-[32px] px-1 text-caption text-text-secondary" aria-label="Close">Not now</button>
              </div>
              <div className="flex flex-wrap gap-2">
                {REASONS.map((r) => (
                  <button key={r.id} type="button" onClick={() => pick(r.id)}
                    className="min-h-[40px] rounded-full border border-border px-3.5 text-caption font-semibold text-text-primary hover:border-primary/50">
                    {r.label}
                  </button>
                ))}
              </div>
            </>
          ) : reason === 'looking' ? (
            <p className="text-caption text-text-secondary">No rush. Your pick stays here. When you’re ready, tap Pay or ask us on WhatsApp.</p>
          ) : (
            <>
              <p className="text-body font-semibold text-text-primary">
                {reason === 'price' && 'Message us. We often have a deal or a cheaper time for you.'}
                {reason === 'time' && 'Tell us the time you want. We’ll check with the café and send you a slot.'}
                {reason === 'pay_later' && 'Message us on WhatsApp. A real person helps you lock this slot and answers any doubt first.'}
                {reason === 'unsure' && 'Ask us anything about the café: setups, games, food, how to get there.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <a href={waLink(reason)} target="_blank" rel="noopener noreferrer" onClick={() => hold(reason)} className={waBtn}>
                  <WhatsAppIcon className="h-4 w-4" /> {reason === 'pay_later' ? 'Hold on WhatsApp' : 'Ask on WhatsApp'}
                </a>
                {reason === 'price' && onShowOffers && (
                  <button type="button" onClick={onShowOffers} className="min-h-[44px] rounded-xl border border-border px-4 text-body font-semibold text-text-primary">See offers</button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      <p className="text-center text-caption text-text-secondary">
        Not ready to pay online?{' '}
        <a href={waLink('pay_later')} target="_blank" rel="noopener noreferrer" onClick={() => hold('pay_later')}
          className="relative inline-flex min-h-[36px] items-center gap-1 font-semibold text-[#075E54] before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] underline-offset-2 hover:underline">
          <WhatsAppIcon className="h-3.5 w-3.5" /> Hold this slot on WhatsApp
        </a>
      </p>
    </div>
  );
}
