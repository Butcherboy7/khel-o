'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Zap } from 'lucide-react';
import { getOpenSlots, offerWhen } from '@/lib/api/gta6Offers';
import { trackAction } from '@/lib/api/analyticsEvents';
import { cn } from '@/lib/cn';

/**
 * "Free slots right now": slots a café has confirmed to KHEL-O and nobody has paid for yet.
 * The same slot the founder sends by WhatsApp (/s/<token>), open to everyone, first to pay gets it.
 * Renders nothing when there are none, so it never shows an empty promise.
 */
export function OpenSlotsStrip({ cafeId, where, className }: { cafeId?: string; where: 'home' | 'cafe' | 'lead'; className?: string }) {
  const { data } = useQuery({
    queryKey: ['open-slots', cafeId ?? 'all'],
    queryFn: () => getOpenSlots(cafeId),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
  const slots = data?.offers ?? [];
  useEffect(() => {
    if (slots.length) trackAction('open_slots_seen', { where, n: slots.length }, cafeId);
  }, [slots.length, where, cafeId]);
  if (!slots.length) return null;

  return (
    <section aria-labelledby={`open-slots-${where}`} className={cn('flex flex-col gap-2', className)}>
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-primary"><Zap className="h-3.5 w-3.5" aria-hidden /></span>
        <h2 id={`open-slots-${where}`} className="font-heading text-h3 font-bold text-text-primary">
          {where === 'cafe' ? 'Confirmed free slots here' : where === 'lead' ? 'Want to play soon? These are free now' : 'Free slots right now'}
        </h2>
      </div>
      <p className="text-caption text-text-secondary">{where === 'lead' ? 'Other cafés on KHEL-O confirmed these slots. First to pay gets it.' : 'The café confirmed these are free. First to pay gets it.'}</p>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
        {slots.map((o) => (
          <Link
            key={o.token}
            href={`/s/${o.token}`}
            onClick={() => trackAction('open_slot_tap', { where, token: o.token }, o.cafe?.id)}
            className="btn-depth-soft flex w-[240px] flex-none snap-start flex-col gap-1 rounded-2xl border border-border bg-card px-4 py-3"
          >
            <span className="text-[11px] font-bold uppercase tracking-wider text-primary">{o.game === 'gta6' ? 'GTA 6' : 'Gaming'} · {o.cafe?.name}</span>
            <span className="text-body font-bold leading-snug text-text-primary">{offerWhen(o)}</span>
            <span className="truncate text-caption text-text-secondary">
              {o.consoleLabel || o.tier?.name}{o.seats > 1 ? ` · ${o.seats} players` : ''}{o.cafe?.area ? ` · ${o.cafe.area}` : ''}
            </span>
            <span className="mt-1 flex items-center justify-between">
              {o.price != null ? <span className="font-data text-body font-bold text-text-primary"><span className="rupee-symbol">₹</span>{Math.round(o.price)}</span> : <span />}
              <span className="rounded-full bg-primary px-3 py-1 text-caption font-bold text-white">Book</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
