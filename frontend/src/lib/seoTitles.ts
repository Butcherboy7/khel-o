/**
 * Search titles for landing and café pages. One place, plain functions, tested, because the title is what
 * decides the click: each one leads with what the person typed, then the one number that makes them tap.
 *
 * Words come from what people in Hyderabad type (Google autocomplete, Search Console and Trends, 24 Dec 2026):
 * "gaming cafe near me", "ps5 gaming cafe hyderabad", "gaming cafe kukatpally", "gaming cafe near me price".
 * "Game zone" is left out on purpose: those searches mean mall arcades and kids' play areas.
 *
 * Every price passed in must be the price of the device the page is about, never the café's cheapest thing.
 */
import { customerPrice } from '@/lib/format';
import type { SeoPage } from '@/lib/api/seo';

/** Longest title we write ourselves; the layout adds " | KHEL-O". Past about 60 characters Google cuts the end off. */
const MAX_TITLE = 60;

export type FromPrices = Partial<Record<string, number>>;

export const rupees = (stored: number) => `₹${customerPrice(stored)}`;
const places = (n: number) => `${n} ${n === 1 ? 'Place' : 'Places'}`;

/** "PS5 ₹89, PC ₹139/hr": the two devices people search for, lowest price first because that is what gets the tap. */
export function priceBits(from: FromPrices): string | null {
  const bits: { label: string; price: number }[] = [];
  if (from.ps5 != null) bits.push({ label: 'PS5', price: from.ps5 });
  else if (from.playstation != null) bits.push({ label: 'PlayStation', price: from.playstation });
  if (from.pc != null) bits.push({ label: 'PC', price: from.pc });
  if (!bits.length && from.xbox != null) bits.push({ label: 'Xbox', price: from.xbox });
  bits.sort((x, y) => x.price - y.price);
  return bits.length ? `${bits.map((x) => `${x.label} ${rupees(x.price)}`).join(', ')}/hr` : null;
}

/** "75+": rounded down to a five, so the claim stays true when one listing closes and the title does not change daily. */
export function countPlus(n: number): string | null {
  const floor = Math.floor((n - 1) / 5) * 5;
  return floor >= 10 ? `${floor}+` : null;
}

export interface LandingCopy {
  title: string;
  h1: string;
}

export function landingCopy(page: Pick<SeoPage, 'facet' | 'city' | 'stats'> & { fromPrices?: FromPrices }, liveCount: number, open24 = 0): LandingCopy {
  const { facet, city, stats } = page;
  const c = city.name;
  const from = page.fromPrices ?? {};
  const min = liveCount > 0 && stats.minPrice != null ? rupees(stats.minPrice) : null;
  if (!facet) return { title: `Gaming Cafés in ${c}`, h1: `Gaming cafés in ${c}` };

  if (facet.type === 'area') {
    const bits = priceBits(from);
    const long = bits ? `Gaming Café in ${facet.label}, ${c}: ${bits}` : `Gaming Cafés in ${facet.label}, ${c}: Timings & Photos`;
    return {
      title: long.length <= MAX_TITLE ? long : bits ? `Gaming Café in ${facet.label}: ${bits}` : `Gaming Cafés in ${facet.label}, ${c}`,
      h1: `Gaming cafés in ${facet.label}, ${c}`,
    };
  }
  if (facet.type === 'hours') {
    if (open24 > 0) return { title: `Gaming Cafés Open 24 Hours & Late Night in ${c}`, h1: `Gaming cafés open 24 hours and late night in ${c}` };
    return { title: `Late Night Gaming Cafés in ${c}: ${places(stats.cafeCount)} Open After 12`, h1: `Gaming cafés open after midnight in ${c}` };
  }
  if (facet.type === 'price') {
    return { title: `Gaming Cafés in ${c} ${facet.label}: ${places(stats.cafeCount)}`, h1: `Gaming cafés in ${c} ${facet.label.toLowerCase()}` };
  }
  if (facet.type === 'game') {
    return { title: min ? `Play ${facet.label} in ${c} from ${min}/hr` : `Play ${facet.label} at a Café in ${c}`, h1: `Play ${facet.label} at a gaming café in ${c}` };
  }
  if (facet.type === 'gpu') {
    return { title: min ? `Play on an ${facet.label} PC in ${c} from ${min}/hr` : `${facet.label} Gaming PCs in ${c}`, h1: `Gaming cafés with ${facet.label} PCs in ${c}` };
  }
  switch (facet.slug) {
    case 'playstation':
      return {
        title: from.ps5 != null ? `PS5 Gaming Café in ${c}: GTA 6 from ${rupees(from.ps5)}/hr` : `PS5 Gaming Cafés in ${c}: Timings & Photos`,
        h1: `PS5 gaming cafés in ${c}`,
      };
    case 'pc-gaming':
      return { title: min ? `PC Gaming Café in ${c}: Gaming PCs from ${min}/hr` : `PC Gaming Cafés in ${c}: Timings & Photos`, h1: `PC gaming cafés in ${c}` };
    case 'snooker':
      return { title: min ? `Snooker & Pool in ${c}: Price from ${min}/hr` : `Snooker & Pool Near You in ${c}: Timings & Photos`, h1: `Snooker and pool clubs in ${c}` };
    case 'bowling':
      return { title: min ? `Bowling in ${c}: Book a Lane from ${min}/hr` : `Bowling Alleys in ${c}: Where to Go & Timings`, h1: `Bowling alleys in ${c}` };
    case 'racing-simulator':
      return { title: min ? `Racing Simulator in ${c}: Price from ${min}/hr` : `Racing Simulators in ${c}: Where to Drive`, h1: `Racing simulators in ${c}` };
    case 'vr':
      return { title: min ? `VR Gaming in ${c}: Price from ${min}/hr` : `VR Gaming in ${c}: Where to Play`, h1: `VR gaming in ${c}` };
    default:
      return { title: min ? `${facet.heading} in ${c} from ${min}/hr` : `${facet.heading} in ${c}: Timings & Photos`, h1: `${facet.heading} in ${c}` };
  }
}

/** The city page: "75+ Gaming Cafés in Hyderabad: PS5 ₹89, PC ₹139/hr". `gaming` counts gaming cafés only, not bowling. */
export function cityTitle(city: string, headline: string, from: FromPrices | undefined, count: number, gaming = 0): string {
  const bits = priceBits(from ?? {});
  const n = countPlus(gaming);
  return bits ? `${n ? `${n} ` : ''}Gaming Cafés in ${city}: ${bits}` : `${headline} in ${city}: ${places(count)}, Timings & Photos`;
}

interface CafeTierLike {
  platform?: string | null;
  runsGta6?: boolean | null;
  pricePerHour: number;
}

/**
 * A bookable café's title. The price always sits next to the device it buys: "PC ₹149, PS5 ₹199/hr".
 * It used to say "Book GTA 6 from ₹149" for a café whose ₹149 is a PC, which cannot run GTA 6.
 */
export function bookableCafeTitle(place: string, tiers: CafeTierLike[], fallbackMin: number | null, kindKey: string): string {
  const low = (f: (t: CafeTierLike) => boolean) => {
    const p = tiers.filter((t) => f(t) && t.pricePerHour > 0).map((t) => t.pricePerHour);
    return p.length ? Math.min(...p) : undefined;
  };
  const pc = low((t) => t.platform === 'pc');
  const gta6 = low((t) => !!t.runsGta6);
  const ps5 = low((t) => t.platform === 'playstation' && !!t.runsGta6);
  if (gta6 != null && pc == null) {
    const long = `${place}: Play GTA 6 from ${rupees(gta6)}/hr`;
    return long.length <= MAX_TITLE ? long : `${place}: GTA 6 ${rupees(gta6)}/hr`;
  }
  const bits = priceBits({ pc, ps5, playstation: low((t) => t.platform === 'playstation'), xbox: low((t) => t.platform === 'xbox') });
  if (bits) return `${place}: ${bits}`;
  const what = kindKey === 'cue' ? 'Book a Table' : kindKey === 'bowling' ? 'Book a Lane' : 'Book';
  return `${place}: ${what}${fallbackMin != null ? ` from ₹${fallbackMin}/hr` : ' Online'}`;
}

/** Listing names copied from maps carry extra words after a dash or in brackets. Drop those, never the name itself. */
function shortName(name: string): string {
  const s = name.replace(/\s*\([^)]*\)/g, '').split(/\s*[-–—|]\s+|\s+[-–—|]\s*/)[0].trim();
  // "Console - PlayStation and PC Gaming Thane" must not become just "Console".
  return s.split(/\s+/).length >= 2 ? s : name;
}

/**
 * A Booking Soon café. Found by its own name ("zega gaming cafe bangalore"), so name and city come first, then only
 * what the page really has: someone checking a café wants its photos, timings and how to get there.
 * Too long? The least useful part goes first: the area, then the extras, then the extra words in the name.
 */
export function leadCafeTitle(name: string, area: string | null, city: string, has: { photos: boolean; timings: boolean; price: number | null }, kindLabel: string): string {
  const extras = [has.price != null ? `₹${has.price}/hr` : null, has.photos ? 'Photos' : null, has.timings ? 'Timings' : null, 'Location'].filter((x): x is string => !!x);
  const tail = extras.length > 1 ? `${extras.slice(0, -1).join(', ')} & ${extras[extras.length - 1]}` : `${kindLabel}, Location`;
  const place = (n: string, withArea: boolean) => {
    const inName = n.toLowerCase().includes(city.toLowerCase());
    return [n, withArea || inName ? area : null, inName ? null : city].filter(Boolean).join(', ');
  };
  const tidy = shortName(name);
  const tries = [
    `${place(name, true)}: ${tail}`,
    `${place(name, false)}: ${tail}`,
    `${place(name, false)}: ${extras[0]}`,
    place(name, false),
    `${place(tidy, true)}: ${extras[0]}`,
    `${place(tidy, false)}: ${extras[0]}`,
    place(tidy, false),
  ];
  return tries.find((t) => t.length <= MAX_TITLE) ?? tries[tries.length - 1];
}

/** An area with no café to book yet: say how close the nearest one is and what it costs. */
export function emptyAreaTitle(area: string, nearest: { price: number | null; km: number } | undefined): string {
  if (!nearest) return `Gaming Café in ${area}? Help Us Bring One`;
  const km = nearest.km < 1 ? 'Under 1' : String(Math.round(nearest.km));
  const long = `Gaming Café Near ${area}: ${nearest.price != null ? `Play from ₹${nearest.price}/hr, ` : ''}${km} km Away`;
  return long.length <= MAX_TITLE || nearest.price == null ? long : `Gaming Café Near ${area}: From ₹${nearest.price}/hr, ${km} km`;
}
