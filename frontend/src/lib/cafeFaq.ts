import { customerPrice, hoursText, titleCaseCity } from '@/lib/format';
import { hourlyOffer } from '@/lib/offers';
import { cleanName, kindNoun, venueArea, venueKind } from '@/lib/venueKind';
import type { CafeDetail } from '@/types';

type Nearby = { name: string; km: number };
type Tier = NonNullable<CafeDetail['tiers']>[number];

const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** What the player pays per hour right now: the same number the café page shows. */
const hourly = (t: Tier) => customerPrice(hourlyOffer(t.pricePerHour, t.activePromotion)?.price ?? t.pricePerHour);

/**
 * The questions people ask about one bookable café, answered from its live listing, for people, Google and AI
 * search. Every answer is a field the café filled in: when a field is empty, the question is left out.
 */
export function bookableFaq(cafe: CafeDetail, nearby: Nearby[]): { question: string; answer: string }[] {
  const name = cleanName(cafe.name);
  const city = titleCaseCity(cafe.city);
  const area = venueArea(cafe.addressLine2);
  const kind = venueKind({ name, tiers: cafe.tiers });
  const tiers = (cafe.tiers ?? []).filter((t) => t.isActive !== false && t.pricePerHour > 0);
  const items: { question: string; answer: string }[] = [];

  if (tiers.length > 0) {
    const prices = [...tiers].sort((a, b) => hourly(a) - hourly(b)).map((t) => `${cleanName(t.name)} ₹${hourly(t)}`);
    items.push({
      question: `How much does ${name} cost per hour?`,
      answer: `Per hour for one player: ${list(prices)}. A small platform fee may be added; you see the total before you pay.`,
    });
  }

  const gta6 = tiers.filter((t) => t.runsGta6);
  if (gta6.length > 0) {
    items.push({
      question: `Can I play GTA 6 at ${name}?`,
      answer: `Yes, on the ${list(Array.from(new Set(gta6.map((t) => cleanName(t.name)))))}. Pick your time on this page and book it before you travel.`,
    });
  }

  if (cafe.openingTime && cafe.closingTime) {
    const hours = hoursText(cafe.openingTime, cafe.closingTime, ' to ');
    items.push({
      question: `What are the timings of ${name}?`,
      answer: `${hours === 'Open 24 hours' ? 'It is listed as open 24 hours, every day' : `It is listed as open ${hours}, every day`}. Hours can change on holidays.`,
    });
  }

  const street = [cafe.addressLine1, cafe.addressLine2].map((x) => x?.replace(/\s+/g, ' ').trim()).filter((x): x is string => !!x);
  if (street.length === 2 && street[0].toLowerCase().includes(street[1].toLowerCase())) street.pop(); // the area is often in the first line already
  items.push({
    question: `Where is ${name}?`,
    answer: `${name} is a ${kindNoun(kind.key, kind.label)} in ${area ? `${area}, ` : ''}${city}${street.length ? `. Address: ${street.join(', ')}` : ''}.${cafe.googleMapsUrl ? ' Tap Directions on this page to open it in Google Maps.' : ''}`,
  });

  items.push({
    question: `How do I book ${name}?`,
    answer: 'Pick a setup and a time on this page, then pay online. You get a QR pass to show at the café. Cancel 2 or more hours before and you get a full refund.',
  });

  if (nearby.length > 0) {
    items.push({
      question: `Which other places to play are near ${name}?`,
      answer: `${list(nearby.slice(0, 3).map((n) => `${cleanName(n.name)} (${n.km} km)`))}. Distances are in a straight line.`,
    });
  }
  return items;
}
