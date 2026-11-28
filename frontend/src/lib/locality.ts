import { cache } from 'react';
import { listCafes, cafePath } from '@/lib/api/cafes';
import { customerPrice } from '@/lib/format';
import { cleanName } from '@/lib/venueKind';
import { getGta6Cafes } from '@/lib/gta6Live';
import { PROVISIONAL_CAFE_PINS, type Locality, HYDERABAD_LOCALITIES } from '@/constants/hyderabadLocalities';
import type { CafeListItem } from '@/types';

/** A café reduced to what a locality page shows, with its straight-line distance from the locality centre. */
export interface NearCafe {
  id: string;
  name: string;
  /** The locality the café keeps in its address, when it has one. */
  area: string | null;
  /** Straight-line kilometres from the locality centre (not a travel time). */
  km: number;
  /** Per hour, the price the player pays; null when the café has no price yet. */
  price: number | null;
  platforms: string[];
  hasGta6: boolean;
  /** What GTA 6 costs per hour here (differs from `price`, the café's general starting price); null when not bookable for GTA 6. */
  gta6Price: number | null;
  href: string;
  /** False when this café's coordinates are an estimate from its locality centre (all of them for now). */
  exactPin: boolean;
}

export function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLon = rad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Every café on the public list (it pages at 50). Cached per request. */
const allCafes = cache(async (): Promise<CafeListItem[]> => {
  try {
    const pages = await Promise.all([1, 2, 3].map((page) => listCafes({ limit: 50, page }).then((r) => r.items).catch(() => [] as CafeListItem[])));
    return pages.flat();
  } catch {
    return [];
  }
});

const sameArea = (a: string | null | undefined, name: string) => !!a && a.trim().toLowerCase() === name.toLowerCase();

/** Cafés that bookable-online, sorted by distance from the locality centre. Lead listings are not bookable and are left out. */
export async function nearbyBookable(loc: Locality): Promise<NearCafe[]> {
  const cafes = await allCafes();
  const gta = new Map((await getGta6Cafes()).map((g) => [g.id, g.price]));
  const out: NearCafe[] = [];
  for (const c of cafes) {
    if (c.isLeadListing || !c.isActive) continue;
    const exact = c.latitude != null && c.longitude != null;
    const pin: [number, number] | undefined = exact ? [c.latitude as number, c.longitude as number] : PROVISIONAL_CAFE_PINS[c.id];
    if (!pin) continue;
    out.push({
      id: c.id,
      name: cleanName(c.name),
      area: c.addressLine2?.trim() || null,
      km: haversineKm(loc.lat, loc.lon, pin[0], pin[1]),
      price: c.startingPrice != null ? customerPrice(c.startingPrice) : null,
      platforms: c.platforms ?? [],
      hasGta6: !!c.hasGta6 || gta.has(c.id),
      gta6Price: gta.get(c.id) ?? null,
      href: cafePath(c),
      exactPin: exact,
    });
  }
  return out.sort((a, b) => a.km - b.km);
}

/** Names of venues that say they are in this locality, bookable or not ("Booking Soon" listings included). */
export async function listedIn(loc: Locality): Promise<{ name: string; bookable: boolean }[]> {
  const cafes = await allCafes();
  return cafes
    .filter((c) => sameArea(c.addressLine2, loc.name) || sameArea(c.addressLine2, loc.name.replace(/ Colony$/i, '')))
    .map((c) => ({ name: cleanName(c.name), bookable: !c.isLeadListing && c.isActive }));
}

/** The three nearest other localities by centre distance. */
export function closestLocalities(loc: Locality, n = 3): { loc: Locality; km: number }[] {
  return HYDERABAD_LOCALITIES.filter((l) => l.slug !== loc.slug)
    .map((l) => ({ loc: l, km: haversineKm(loc.lat, loc.lon, l.lat, l.lon) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n);
}
