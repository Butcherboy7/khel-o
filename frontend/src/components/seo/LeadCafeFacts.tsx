import Link from 'next/link';
import { hoursText, titleCaseCity } from '@/lib/format';
import { cleanName, kindNoun, venueArea, venueKind } from '@/lib/venueKind';
import { LEAD_REPORTED, reportedKey, type ReportedSetups } from '@/constants/leadReported';
import type { CafeDetail } from '@/types';

type Nearby = { id: string; name: string; path: string; km: number; minPrice: number | null };

const list = (items: string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** What public listings say a Booking soon café has. Never prices, never counts; never called confirmed. */
export function reportedSetups(cafe: Pick<CafeDetail, 'name' | 'city'>): string[] {
  const r: ReportedSetups | undefined = LEAD_REPORTED[reportedKey(cafe.name, cafe.city)];
  if (!r) return [];
  return [
    r.gpus.length > 0 ? `gaming PCs (${list(r.gpus)})` : r.pc ? 'gaming PCs' : '',
    r.ps5 ? 'PS5' : '',
    r.ps4 ? 'PS4' : '',
    r.xbox ? 'Xbox' : '',
    r.vr ? 'VR' : '',
    r.sim ? 'a racing simulator' : '',
  ].filter(Boolean);
}

/** Plain facts about one Booking soon café, for people and for search engines. Every line is something we know. */
export function leadFaq(cafe: CafeDetail, nearby: Nearby[]): { question: string; answer: string }[] {
  const name = cleanName(cafe.name);
  const city = titleCaseCity(cafe.city);
  const area = venueArea(cafe.addressLine2);
  const where = area ? `${area}, ${city}` : city;
  const kind = venueKind({ name, tiers: cafe.tiers });
  const hasHours = !!(cafe.openingTime && cafe.closingTime);
  const reported = (cafe.tiers?.length ?? 0) === 0 ? reportedSetups(cafe) : [];
  const street = cafe.addressLine1 && cafe.addressLine1 !== area ? cafe.addressLine1 : null;
  const items: { question: string; answer: string }[] = [];

  items.push({
    question: `Where is ${name}?`,
    answer: `${name} is a ${kindNoun(kind.key, kind.label)} in ${where}${street ? `, at ${street}` : ''}. Open its page to get directions in Google Maps.`,
  });
  if (hasHours) {
    items.push({
      question: `What are the timings of ${name}?`,
      answer: `${name} is listed as open ${hoursText(cafe.openingTime as string, cafe.closingTime as string, ' to ')}. Hours can change on holidays, so check before you go.`,
    });
  }
  items.push({
    question: `What can you play at ${name}?`,
    answer:
      reported.length > 0
        ? `Public listings mention ${list(reported)}. KHEL-O has not confirmed this with ${name} yet. Ask for a slot check on its page and we phone the café to confirm before you go.`
        : `KHEL-O has not confirmed ${name}'s setups yet. Ask for a slot check on its page and we phone the café to confirm what is free before you go.`,
  });
  items.push({
    question: `Can I book ${name} on KHEL-O?`,
    answer: `Not online yet. ${name} is a Booking soon listing. You can ask KHEL-O to check a slot: we call the café and tell you if it is free. Nothing is paid to KHEL-O for that; you pay the café directly.`,
  });
  if (nearby.length > 0) {
    items.push({
      question: `Which other places to play are near ${name}?`,
      answer: `${list(nearby.slice(0, 3).map((n) => `${n.name} (${n.km} km)`))}. Distances are in a straight line.`,
    });
  }
  return items;
}

/** The visible block under a café: the same questions the structured data carries. */
export function LeadCafeFacts({ cafe, faq }: { cafe: CafeDetail; faq: { question: string; answer: string }[] }) {
  const name = cleanName(cafe.name);
  const city = titleCaseCity(cafe.city);
  const area = venueArea(cafe.addressLine2);
  const reported = cafe.isLeadListing && (cafe.tiers?.length ?? 0) === 0 ? reportedSetups(cafe) : [];
  return (
    <section aria-labelledby="lead-facts" className="flex flex-col gap-3">
      <h2 id="lead-facts" className="font-heading text-h2 text-text-primary">
        {name}{area ? `, ${area}` : ''}: {cafe.isLeadListing ? 'what we know' : 'prices, timings and how to book'}
      </h2>
      {reported.length > 0 && (
        <p className="rounded-xl bg-surface px-3 py-2 text-caption text-text-secondary">
          <b className="text-text-primary">Listed setups:</b> {list(reported)}. From public listings, not yet confirmed by the café.
        </p>
      )}
      <div className="flex flex-col gap-2">
        {faq.map((item) => (
          <details key={item.question} className="group rounded-2xl border border-border/80 bg-card p-4 open:shadow-card">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-heading text-body-emphasis text-text-primary">
              <span>{item.question}</span>
              <span className="flex-shrink-0 text-text-secondary transition-transform group-open:rotate-45">+</span>
            </summary>
            <p className="mt-2 text-body text-text-secondary">{item.answer}</p>
          </details>
        ))}
      </div>
      <Link href={`/cafes/${city.toLowerCase().replace(/\s+/g, '-')}`} className="text-body font-semibold text-primary-dark hover:underline">
        All gaming cafés in {city} →
      </Link>
    </section>
  );
}
