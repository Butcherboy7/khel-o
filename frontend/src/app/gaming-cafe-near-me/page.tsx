import type { Metadata } from 'next';
import Link from 'next/link';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { FaqSection, faqJsonLd, jsonLdHtml, type Faq } from '@/components/seo/FaqSection';
import { NearMeList, type NearMeCafe } from '@/components/seo/NearMeList';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { HYDERABAD_LOCALITIES } from '@/constants/hyderabadLocalities';
import { getSeoPages } from '@/lib/api/seo';
import { hyderabadPrices, isOpenAt, lowestPcOrPs5, type DeviceKind } from '@/lib/cityFacts';
import { bookableCafes } from '@/lib/locality';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');
const URL_ = `${SITE_URL}/gaming-cafe-near-me`;

// "Open now", prices and cafés are read on every request.
export const dynamic = 'force-dynamic';

const SHOWN: DeviceKind[] = ['PC', 'PS5', 'PS4', 'Xbox', 'Racing simulator', 'VR', 'Snooker & pool'];
const names = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);
const pill = 'inline-flex min-h-[44px] items-center rounded-full border border-border bg-card px-4 text-caption font-semibold text-text-primary transition-colors hover:border-primary hover:text-primary';

const PLAY: [string, string][] = [
  ['/gta6/near-me', 'GTA 6 near me'],
  ['/cafes/hyderabad/valorant', 'Valorant'],
  ['/cafes/hyderabad/playstation', 'PS5 gaming cafés'],
  ['/cafes/hyderabad/pc-gaming', 'PC gaming cafés'],
  ['/cafes/hyderabad/racing-simulator', 'Racing with a steering wheel'],
  ['/cafes/hyderabad/vr', 'VR'],
  ['/cafes/hyderabad/snooker', 'Snooker and 8 ball pool'],
  ['/cafes/hyderabad/open-late', 'Open after midnight'],
  ['/guides/gaming-cafe-price-per-hour', 'All prices per hour'],
];

async function load() {
  const [{ rows, low }, pinned] = await Promise.all([hyderabadPrices(), bookableCafes()]);
  const cafes: NearMeCafe[] = pinned.map((c) => {
    const own = rows.filter((r) => r.cafeId === c.id);
    const chips = SHOWN.flatMap((k) => {
      const p = own.filter((r) => r.kind === k).map((r) => r.price);
      return p.length ? [`${k} ₹${Math.min(...p)}/hr`] : [];
    });
    return { id: c.id, name: c.name, area: c.area, lat: c.lat, lon: c.lon, open: isOpenAt(c.openingTime, c.closingTime), hours: own[0]?.hours ?? null, chips, href: c.href };
  });
  cafes.sort((a, b) => Number(b.open) - Number(a.open));
  return { cafes, rows, low, from: lowestPcOrPs5(low) };
}

export async function generateMetadata(): Promise<Metadata> {
  const { cafes, from } = await load();
  const title = from != null ? `Gaming Cafe Near Me, Open Now: Play from ₹${from}/hr` : 'Gaming Cafe Near Me: PC & PS5 Cafés to Book';
  const description = `See which gaming cafés are open now, how far they are and what an hour costs. ${cafes.length} to book in Hyderabad, with PC, PS5, GTA 6, Valorant and racing rigs. Book in a minute, pay online.`;
  return {
    title: { absolute: `${title} | KHEL-O` },
    description,
    alternates: { canonical: '/gaming-cafe-near-me', languages: { 'en-IN': URL_ } },
    openGraph: { title, description, url: URL_, type: 'website', locale: 'en_IN', images: [{ url: '/og/khelo-share.png', width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description, images: ['/og/khelo-share.png'] },
  };
}

export default async function GamingCafeNearMePage() {
  const [{ cafes, rows, low, from }, landing] = await Promise.all([load(), getSeoPages().catch(() => [])]);
  const cities = landing.filter((p) => p.type === 'city' && p.city !== 'Hyderabad').sort((a, b) => b.cafeCount - a.cafeCount).slice(0, 14);
  const cafesWith = (f: (r: (typeof rows)[number]) => boolean) => Array.from(new Set(rows.filter(f).map((r) => r.cafeName)));
  const allDay = cafesWith((r) => r.hours === 'Open 24 hours');
  const wheel = cafesWith((r) => r.kind === 'Racing simulator');
  const pcs = cafesWith((r) => r.kind === 'PC');

  const faq: Faq[] = [
    {
      question: 'Which gaming café is nearest to me?',
      answer: 'Tap "Show the nearest to me" and the cafés sort by distance from where you are. Or pick your area: each area page shows the closest cafés and how far they are.',
    },
    ...(low.PC && low.PS5
      ? [{ question: 'How much does a gaming café cost per hour?', answer: `On KHEL-O in Hyderabad, a gaming PC starts at ₹${low.PC.price} an hour (${low.PC.cafeName}) and a PS5 at ₹${low.PS5.price} an hour (${low.PS5.cafeName}). You see the full price, with the platform fee, before you pay.` }]
      : []),
    ...(allDay.length ? [{ question: 'Which gaming cafés are open 24 hours?', answer: `${names(allDay)} ${allDay.length === 1 ? 'is' : 'are'} listed as open 24 hours. The booking page shows if a slot is free at your time.` }] : []),
    ...(pcs.length ? [{ question: 'Where can I play on a gaming PC near me?', answer: `${names(pcs)} ${pcs.length === 1 ? 'has' : 'have'} gaming PCs you can book. The PC page shows each graphics card, price and when it is cheapest.` }] : []),
    ...(wheel.length ? [{ question: 'Is there a gaming café with a steering wheel?', answer: `Yes. ${names(wheel)} ${wheel.length === 1 ? 'has' : 'have'} a racing simulator you can book.` }] : []),
    { question: 'Do I need to book?', answer: 'You can walk in, but a café may be full in the evening and on weekends. Booking on KHEL-O keeps your PC or console for the time you picked.' },
  ];

  return (
    <CustomerShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLdHtml([
          { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Gaming cafés you can book', itemListElement: cafes.map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE_URL}${c.href}`, name: c.name })) },
          faqJsonLd(faq),
        ])}
      />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 py-6">
        <header className="flex max-w-[68ch] flex-col gap-3">
          <h1 className="font-heading text-[1.9rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.6rem]">
            Gaming cafe near me{from != null ? `: play from ₹${from}/hr` : ''}
          </h1>
          <p className="text-body-emphasis text-text-primary">See who is open now, what they have and what an hour costs. Pick one, pay online, walk in and play.</p>
        </header>

        <NearMeList cafes={cafes} />

        <section aria-labelledby="play-h" className="flex flex-col gap-3">
          <h2 id="play-h" className="font-heading text-h2 text-text-primary">What do you want to play?</h2>
          <div className="flex flex-wrap gap-2">
            {PLAY.map(([href, label]) => <Link key={href} href={href} className={pill}>{label}</Link>)}
          </div>
        </section>

        <section aria-labelledby="areas-h" className="flex flex-col gap-3">
          <h2 id="areas-h" className="font-heading text-h2 text-text-primary">Gaming cafés by Hyderabad area</h2>
          <div className="flex flex-wrap gap-2">
            {HYDERABAD_LOCALITIES.map((l) => <Link key={l.slug} href={`/cafes/hyderabad/${l.slug}`} className={pill}>{l.name}</Link>)}
          </div>
        </section>

        {cities.length > 0 && (
          <section aria-labelledby="cities-h" className="flex flex-col gap-3">
            <h2 id="cities-h" className="font-heading text-h2 text-text-primary">Not in Hyderabad?</h2>
            <p className="text-body text-text-secondary">See the cafés we know in your city. Online booking there is coming soon.</p>
            <div className="flex flex-wrap gap-2">
              {cities.map((p) => <Link key={p.path} href={p.path} className={pill}>Gaming cafés in {p.city}</Link>)}
            </div>
          </section>
        )}

        <PlatformLine />
        <FaqSection faq={faq} />
      </div>
    </CustomerShell>
  );
}
