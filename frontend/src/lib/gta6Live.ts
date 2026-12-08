import { customerPrice } from '@/lib/format';
import { cache } from 'react';
import { listDrops, type DropListItem } from '@/lib/api/drops';
import { listGta6ApiCafes, type Gta6ApiCafe } from '@/lib/api/cafes';
import { PREORDERED_CAFE_IDS, GTA6_PINNED_ORDER, GTA6_CARD_PHOTOS } from '@/constants/gta6';
import { cleanName } from '@/lib/venueKind';

/** One café you can play GTA 6 at today, as the GTA 6 block on the home screen shows it. */
export interface Gta6Cafe {
  id: string;
  name: string;
  area: string | null;
  city: string;
  photo: string | null;
  /** Price per hour, from the café's live GTA 6 listing. */
  price: number;
  /** "HH:MM" or null when the café has not set its hours. */
  opens: string | null;
  closes: string | null;
  href: string;
  /** The café's own page (for structured data), whatever `href` books. */
  cafeHref: string;
  preordered: boolean;
}

/** "…, Bowenpally, Hyderabad" -> "Bowenpally". A long colony name keeps its first word. */
function areaFrom(address: string, city: string): string | null {
  const parts = address.split(',').map((p) => p.trim()).filter(Boolean);
  const last = parts[parts.length - 1];
  const idx = last && last.toLowerCase() === city.toLowerCase() ? parts.length - 2 : parts.length - 1;
  const raw = parts[idx];
  if (!raw || /\d/.test(raw)) return null;
  return raw.length > 22 ? raw.split(' ')[0] : raw;
}

const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

function toCafe(d: DropListItem): Gta6Cafe {
  return {
    id: d.cafe.id,
    name: cleanName(d.cafe.name),
    area: areaFrom(d.cafe.address, d.cafe.city),
    city: d.cafe.city,
    photo: GTA6_CARD_PHOTOS[d.cafe.id] ?? d.cafe.photo ?? d.coverImageUrl ?? null,
    // What the player pays per hour: the café's price with KHEL-O's ₹1 drop (same rule as checkout and the café page),
    // so ₹180 configured shows as ₹179 everywhere and never as 180 on one page and 179 on another.
    price: customerPrice(Math.round(d.pricePerHour)),
    opens: hhmm(d.cafe.openingTime),
    closes: hhmm(d.cafe.closingTime),
    // Game is out: a normal-hours time is the café's own booking page. Before that, the drop.
    href: d.casual ? `/cafe/${d.cafe.slug || d.cafe.id}` : `/drops/${d.slug}`,
    cafeHref: `/cafe/${d.cafe.slug || d.cafe.id}`,
    preordered: PREORDERED_CAFE_IDS.has(d.cafe.id),
  };
}

const pinRank = (id: string) => {
  const i = GTA6_PINNED_ORDER.indexOf(id);
  return i < 0 ? GTA6_PINNED_ORDER.length : i;
};

function fromCafe(c: Gta6ApiCafe): Gta6Cafe {
  return {
    id: c.id,
    name: cleanName(c.name),
    area: areaFrom(c.address ?? c.addressLine2 ?? '', c.city) ?? c.addressLine2 ?? null,
    city: c.city,
    photo: GTA6_CARD_PHOTOS[c.id] ?? c.photo ?? null,
    price: customerPrice(Math.round(c.price)),
    opens: hhmm(c.openingTime),
    closes: hhmm(c.closingTime),
    href: `/cafe/${c.slug || c.id}`,
    cafeHref: `/cafe/${c.slug || c.id}`,
    preordered: PREORDERED_CAFE_IDS.has(c.id),
  };
}

/**
 * Every bookable café with a setup that runs GTA 6 (PS5, PS5 Pro, Xbox Series), read from the live setups, never typed
 * in by hand. A café with a GTA 6 listing uses that listing's price and link; the rest use their cheapest GTA 6 setup.
 */
export const getGta6Cafes = cache(async (): Promise<Gta6Cafe[]> => {
  const [apiCafes, drops] = await Promise.all([
    listGta6ApiCafes().catch(() => [] as Gta6ApiCafe[]),
    listDrops().catch(() => [] as DropListItem[]),
  ]);
  const byId = new Map<string, Gta6Cafe>();
  for (const c of apiCafes) if (!c.isLeadListing) byId.set(c.id, fromCafe(c));
  for (const d of drops) {
    if (/gta\s*6/i.test(d.game) && (d.state === 'open' || d.state === 'early')) byId.set(d.cafe.id, toCafe(d));
  }
  return Array.from(byId.values()).sort((a, b) => pinRank(a.id) - pinRank(b.id) || Number(b.preordered) - Number(a.preordered) || a.price - b.price);
});

/** "10:00"-"23:00" -> "10 AM – 11 PM"; a café open round the clock says so. */
export function hoursLabel(opens: string | null, closes: string | null): string | null {
  if (!opens || !closes) return null;
  if (opens === closes || (opens === '00:00' && closes === '23:59')) return 'Open 24 hours';
  const fmt = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    const ap = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return m ? `${h12}:${String(m).padStart(2, '0')} ${ap}` : `${h12} ${ap}`;
  };
  return `${fmt(opens)} – ${fmt(closes)}`;
}

export function liveCities(cafes: Gta6Cafe[]): string[] {
  return Array.from(new Set(cafes.map((c) => c.city)));
}
