import { cache } from 'react';
import { getSeoPage, type SeoPage } from '@/lib/api/seo';
import { loadSetups, type SetupRow } from '@/lib/setups';

/** What a device is, in the words people search with. One place, so the price table and the guides agree. */
export type DeviceKind = 'PC' | 'PS5' | 'PS4' | 'Xbox' | 'Snooker & pool' | 'Racing simulator' | 'VR' | 'Other';

export function deviceKind(name: string, platform: string | null): DeviceKind {
  const n = name.toLowerCase();
  if (/\bvr\b|virtual/.test(n)) return 'VR';
  if (/simulator|\bsim\b|racing|steering|\bf1\b/.test(n)) return 'Racing simulator';
  if (/snooker|pool|billiard/.test(n)) return 'Snooker & pool';
  if (platform === 'pc') return 'PC';
  if (platform === 'xbox') return 'Xbox';
  if (platform === 'playstation') return /ps\s*4|playstation\s*4/.test(n) ? 'PS4' : 'PS5';
  return 'Other';
}

export interface PriceRow extends SetupRow {
  kind: DeviceKind;
}

export type LowPrices = Partial<Record<DeviceKind, PriceRow>>;

/** Every device anyone can book in Hyderabad right now, cheapest first, plus the lowest-priced one of each kind. */
export const hyderabadPrices = cache(async (): Promise<{ rows: PriceRow[]; low: LowPrices; page: SeoPage | null }> => {
  const page = await getSeoPage('hyderabad').catch(() => null);
  const setups = page ? await loadSetups(page) : [];
  const platform = new Map((page?.setups ?? []).map((s) => [s.tierId, s.platform]));
  const rows = setups.map((r) => ({ ...r, kind: deviceKind(r.setup, platform.get(r.key) ?? null) }));
  const low: LowPrices = {};
  for (const r of rows) {
    const cur = low[r.kind];
    if (!cur || r.price < cur.price) low[r.kind] = r;
  }
  return { rows, low, page };
});

/** The cheapest PC or PS5 hour: what "gaming café" means to someone searching, not a PS4 or a pool table. */
export function lowestPcOrPs5(low: LowPrices): number | null {
  const p = [low.PC?.price, low.PS5?.price].filter((x): x is number => x != null);
  return p.length ? Math.min(...p) : null;
}

/** Listed as open round the clock: midnight to midnight (or 23:59). */
export function isOpen24(opening: string | null | undefined, closing: string | null | undefined): boolean {
  if (!opening || !closing) return false;
  return opening.slice(0, 5) === '00:00' && ['00:00', '23:59'].includes(closing.slice(0, 5));
}

/** Is the café open right now in India, from its listed hours? Null when hours are missing. Past-midnight closing works. */
export function isOpenAt(opening: string | null | undefined, closing: string | null | undefined, now = new Date()): boolean | null {
  if (!opening || !closing) return null;
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':').map(Number);
  const [o, c, t] = [mins(opening), mins(closing), h * 60 + m];
  if (o === c || (o === 0 && c >= 1439)) return true;
  return c > o ? t >= o && t < c : t >= o || t < c;
}
