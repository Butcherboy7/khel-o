import { cache } from 'react';
import { getCafe } from '@/lib/api/cafes';
import { customerPrice, hoursText } from '@/lib/format';
import { lowestOfferPrice, type TimedPrice } from '@/lib/offers';
import { cleanName, venueArea } from '@/lib/venueKind';
import type { SeoPage } from '@/lib/api/seo';

/** One device a landing page tells people to book, with the price checkout charges and when it is cheapest. */
export interface SetupRow {
  key: string;
  cafeId: string;
  cafeName: string;
  area: string | null;
  setup: string;
  seats: number;
  refreshHz: number | null;
  /** Per hour, what the player pays before the platform fee. */
  price: number;
  /** A cheaper price at set times ("Weekdays 11 AM–4 PM"), from the café's live offers; null when there is none. */
  deal: TimedPrice | null;
  hours: string | null;
  cafeHref: string;
  bookHref: string;
}

/**
 * The page's devices joined with each café's live offers and hours. Offers come from the café record checkout
 * uses, so an offer that ended yesterday is gone from here today. If a café's record cannot be read, its devices
 * stay, at the price the page already has: dropping them would quote the wrong "from" price for the whole city.
 */
export const loadSetups = cache(async (page: Pick<SeoPage, 'setups'>): Promise<SetupRow[]> => {
  const setups = page.setups ?? [];
  const ids = Array.from(new Set(setups.map((s) => s.cafeId))).slice(0, 40);
  const cafes = new Map(
    (await Promise.all(ids.map((id) => getCafe(id).catch(() => getCafe(id)).then((r) => r.cafe).catch(() => null))))
      .filter((c): c is NonNullable<typeof c> => !!c)
      .map((c) => [c.id, c]),
  );
  return setups.flatMap((s) => {
    const cafe = cafes.get(s.cafeId);
    if (!cafe) {
      return [{
        key: s.tierId, cafeId: s.cafeId, cafeName: cleanName(s.cafeName), area: null, setup: s.name, seats: s.seats, refreshHz: s.refreshHz,
        price: customerPrice(s.price), deal: null, hours: null, cafeHref: `/cafe/${s.cafeSlug || s.cafeId}`, bookHref: `/bookings/new?cafeId=${s.cafeId}&tierId=${s.tierId}`,
      }];
    }
    const tier = cafe.tiers.find((t) => t.id === s.tierId);
    const slug = cafe.slug || cafe.id;
    return [{
      key: s.tierId,
      cafeId: s.cafeId,
      cafeName: cleanName(cafe.name),
      area: venueArea(cafe.addressLine2),
      setup: s.name,
      seats: s.seats,
      refreshHz: s.refreshHz,
      price: customerPrice(s.price),
      deal: tier ? lowestOfferPrice([tier], cafe.activePromotions) : null,
      hours: cafe.openingTime && cafe.closingTime ? isAllDay(cafe.openingTime, cafe.closingTime) ? 'Open 24 hours' : hoursText(cafe.openingTime, cafe.closingTime) : null,
      cafeHref: `/cafe/${slug}`,
      bookHref: `/bookings/new?cafeId=${cafe.id}&tierId=${s.tierId}`,
    }];
  });
});

/** Owners type a 24-hour day as 12:00 AM to 11:59 PM. */
const isAllDay = (open: string, close: string) => open.startsWith('00:00') && close.startsWith('23:59');

/** The lowest price anyone can get, and when: the number a headline is allowed to use. */
export function cheapest(rows: SetupRow[]): { row: SetupRow; price: number; when: string | null } | null {
  let best: { row: SetupRow; price: number; when: string | null } | null = null;
  for (const row of rows) {
    const options = [{ price: row.price, when: null as string | null }, ...(row.deal ? [row.deal] : [])];
    for (const o of options) if (!best || o.price < best.price) best = { row, price: o.price, when: o.when };
  }
  return best;
}
