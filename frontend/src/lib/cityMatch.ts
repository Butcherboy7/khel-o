/**
 * One place that understands how people actually type a city: old names (Bangalore, Bombay, Madras),
 * spelling slips (Hydrabad, Bengaluru -> Bangaluru) and extra words ("hyderabad india").
 * Search, Explore, Profile, the /cafes and /gta6 city URLs and "suggest a café" all use this, so they agree.
 */
import { SUPPORTED_CITIES, citySlug } from '@/constants/cities';

/** Other names people use -> the name KHEL-O stores. Keys are lower case, letters and single spaces only. */
export const CITY_ALIASES: Record<string, string> = {
  bangalore: 'Bengaluru', bengalooru: 'Bengaluru', bangaluru: 'Bengaluru', blr: 'Bengaluru',
  bombay: 'Mumbai', bom: 'Mumbai',
  gurgaon: 'Gurugram', gurugram: 'Gurugram',
  madras: 'Chennai',
  calcutta: 'Kolkata',
  poona: 'Pune',
  mysore: 'Mysuru',
  mangalore: 'Mangaluru',
  vizag: 'Visakhapatnam', vishakhapatnam: 'Visakhapatnam', visakhapatnam: 'Visakhapatnam', vishakapatnam: 'Visakhapatnam',
  secunderabad: 'Hyderabad', hitech: 'Hyderabad', 'hitech city': 'Hyderabad', 'hi tech city': 'Hyderabad', hyd: 'Hyderabad', cyberabad: 'Hyderabad',
  hubli: 'Hubballi', 'hubli dharwad': 'Hubballi',
  belgaum: 'Belagavi',
  gulbarga: 'Kalaburagi',
  trivandrum: 'Thiruvananthapuram', tvm: 'Thiruvananthapuram',
  cochin: 'Kochi', ernakulam: 'Kochi',
  calicut: 'Kozhikode',
  trichy: 'Tiruchirappalli', trichinopoly: 'Tiruchirappalli',
  baroda: 'Vadodara',
  banaras: 'Varanasi', benares: 'Varanasi', kashi: 'Varanasi',
  allahabad: 'Prayagraj',
  pondicherry: 'Puducherry', pondy: 'Puducherry',
  'new delhi': 'Delhi', ncr: 'Delhi', 'delhi ncr': 'Delhi', dilli: 'Delhi',
  bhubaneshwar: 'Bhubaneswar',
  ahmadabad: 'Ahmedabad',
  cawnpore: 'Kanpur',
  panjim: 'Panaji',
  thiruvananthapuram: 'Thiruvananthapuram',
  shimoga: 'Shivamogga',
  tumkur: 'Tumakuru',
  jullundur: 'Jalandhar',
  'navi mumbai': 'Navi Mumbai',
};

export type CityMatch =
  | { kind: 'match'; city: string; via: 'exact' | 'alias' }
  | { kind: 'suggest'; city: string }
  | { kind: 'none' };

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();

const BY_NORM = new Map(SUPPORTED_CITIES.map((c) => [norm(c), c]));
const NAMES = Array.from(BY_NORM.keys());
const ALIAS_KEYS = Object.keys(CITY_ALIASES);

/** Edit distance, stopping early once it is past `limit`. */
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > limit) return limit + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Words that people add around a city name. */
const NOISE = /\b(india|city|cafes?|cafe|gaming|games?|near|me|in|at|zone|lounge)\b/g;

/**
 * What city does this text mean? Exact and old names are a match; a close spelling is only a suggestion
 * (the caller shows "Did you mean Hyderabad?"), so a typo never silently picks the wrong place.
 */
export function matchCity(input: string | null | undefined): CityMatch {
  const raw = norm(input ?? '');
  if (raw.length < 2) return { kind: 'none' };
  const cleaned = raw.replace(NOISE, ' ').replace(/\s+/g, ' ').trim() || raw;
  for (const t of Array.from(new Set([raw, cleaned]))) {
    const exact = BY_NORM.get(t);
    if (exact) return { kind: 'match', city: exact, via: 'exact' };
    const alias = CITY_ALIASES[t];
    if (alias) return { kind: 'match', city: alias, via: 'alias' };
  }
  const q = cleaned;
  if (q.length < 4) return { kind: 'none' };
  const limit = q.length <= 5 ? 1 : 2;
  let best: { city: string; d: number } | null = null;
  for (const n of NAMES) {
    const d = distance(q, n, limit);
    if (d <= limit && (!best || d < best.d)) best = { city: BY_NORM.get(n)!, d };
  }
  for (const k of ALIAS_KEYS) {
    const d = distance(q, k, limit);
    if (d <= limit && (!best || d < best.d)) best = { city: CITY_ALIASES[k], d };
  }
  return best ? { kind: 'suggest', city: best.city } : { kind: 'none' };
}

/** The stored city for a typed name when we are sure (exact or old name), else null. */
export function canonicalCity(input: string | null | undefined): string | null {
  const m = matchCity(input);
  return m.kind === 'match' ? m.city : null;
}

/** For a /cafes/<slug> or /gta6/<slug> URL: the canonical slug if this one is an old name (so the page can redirect), else null. */
export function canonicalCitySlug(slug: string): string | null {
  const m = matchCity(slug.replace(/-/g, ' '));
  if (m.kind !== 'match') return null;
  const canonical = citySlug(m.city);
  return canonical === slug.toLowerCase() ? null : canonical;
}
