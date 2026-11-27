'use client';

import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { HELP_WHATSAPP } from '@/components/support/WhatsAppHelp';
import { trackAction } from '@/lib/api/analyticsEvents';

export interface DemandContext {
  /** Where the person is: a locality ("Madhapur") or a city ("Pune"). */
  place: string;
  /** "Hyderabad" when the place is a locality, so the message names the city too. */
  city?: string;
  state?: string;
  platform?: string;
  game?: string;
  radiusKm?: number;
  /** No café there, a locality with few options, or a PC update request. */
  kind: 'no-cafe' | 'locality' | 'pc-updates';
  /** The page it was tapped on, for the numbers. */
  source: string;
}

const refCode = () => Math.random().toString(36).slice(2, 8).toUpperCase();

/** The text the person sends. Built only from what the page knows; no name or phone is ever put in it. */
export function demandMessage(c: DemandContext, ref: string): string {
  const tail = ref ? ` Ref ${ref}` : '';
  if (c.kind === 'pc-updates') return `Hi KHEL-O! Please tell me if GTA 6 officially comes to PC.${tail}`;
  const where = [c.place, c.city && c.city !== c.place ? c.city : null, c.state].filter(Boolean).join(', ');
  const what = `${c.platform ?? 'PS5'} gaming cafés${c.game ? ` where I can play ${c.game}` : ''}${c.radiusKm ? ` within ${c.radiusKm} km` : ''}`;
  const gap = c.kind === 'no-cafe' ? "You don't currently have a café near me. " : '';
  return `Hi KHEL-O! I'm from ${where}. I'm looking for ${what}. ${gap}Please let me know when KHEL-O becomes available here.${tail}`;
}

const waUrl = (text: string) => `https://wa.me/${HELP_WHATSAPP}?text=${encodeURIComponent(text)}`;

/**
 * "Can't find a gaming café near you? Talk to KHEL-O on WhatsApp." The tap opens WhatsApp with the message
 * typed for them. A tap is logged as "WhatsApp opened", never as an enquiry: an enquiry counts only when a
 * message carrying this Ref actually arrives and the team marks it received.
 */
export function WhatsAppDemand({ ctx, title, body }: { ctx: DemandContext; title?: string; body?: string }) {
  const head = title ?? "Can't find a gaming café near you? Talk to KHEL-O on WhatsApp.";
  const onTap = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const ref = refCode();
    e.currentTarget.href = waUrl(demandMessage(ctx, ref));
    trackAction('whatsapp_opened', {
      ref,
      kind: ctx.kind,
      place: ctx.place,
      city: ctx.city ?? null,
      platform: ctx.platform ?? null,
      game: ctx.game ?? null,
      radius_km: ctx.radiusKm ?? null,
      source: ctx.source,
    });
  };
  return (
    <section aria-label="Talk to KHEL-O on WhatsApp" className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-4 md:p-6">
      <h2 className="font-heading text-h2 text-text-primary text-balance">{head}</h2>
      {body && <p className="max-w-[60ch] text-body text-text-secondary">{body}</p>}
      <a
        href={waUrl(demandMessage(ctx, ''))}
        onClick={onTap}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-depth inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#1C9E50] px-5 text-body font-bold text-white sm:w-fit"
      >
        <WhatsAppIcon className="h-5 w-5" />
        Talk to KHEL-O on WhatsApp
      </a>
      <p className="text-caption text-text-secondary">The message is typed for you. You only press send. We reply ourselves.</p>
    </section>
  );
}
