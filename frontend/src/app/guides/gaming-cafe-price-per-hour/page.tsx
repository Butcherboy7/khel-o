import type { Metadata } from 'next';
import Link from 'next/link';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { FaqSection, faqJsonLd, jsonLdHtml, type Faq } from '@/components/seo/FaqSection';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { hyderabadPrices, type DeviceKind } from '@/lib/cityFacts';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');
const PATH = '/guides/gaming-cafe-price-per-hour';
const URL_ = `${SITE_URL}${PATH}`;

// Today's prices, read on every request.
export const dynamic = 'force-dynamic';

const KINDS: DeviceKind[] = ['PC', 'PS5', 'PS4', 'Xbox', 'Racing simulator', 'VR', 'Snooker & pool'];
const ist = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...o }).format(new Date());

export async function generateMetadata(): Promise<Metadata> {
  const { low } = await hyderabadPrices();
  // Lowest price first: it is the number people compare.
  const bits = [['PC', low.PC?.price], ['PS5', low.PS5?.price]].filter((b): b is [string, number] => typeof b[1] === 'number').sort((a, b) => a[1] - b[1]);
  const title = bits.length === 2 ? `Gaming Cafe Price Per Hour: ${bits.map(([k, p]) => `${k} ₹${p}`).join(', ')}` : 'Gaming Cafe Price Per Hour in Hyderabad';
  const description = `What an hour costs at Hyderabad gaming cafés in ${ist({ month: 'long', year: 'numeric' })}: PC, PS5, racing simulator, VR and snooker, café by café, with the cheapest hours.`;
  return {
    title: { absolute: `${title} | KHEL-O` },
    description,
    alternates: { canonical: PATH, languages: { 'en-IN': URL_ } },
    openGraph: { title, description, url: URL_, type: 'article', locale: 'en_IN', images: [{ url: '/og/khelo-share.png', width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description, images: ['/og/khelo-share.png'] },
  };
}

export default async function PriceGuidePage() {
  const { rows } = await hyderabadPrices();
  const today = ist({ day: 'numeric', month: 'long', year: 'numeric' });
  const kinds = KINDS.map((k) => ({ kind: k, rows: rows.filter((r) => r.kind === k) })).filter((k) => k.rows.length > 0);
  const range = (k: DeviceKind) => {
    const p = rows.filter((r) => r.kind === k).map((r) => r.price);
    if (!p.length) return null;
    const [a, b] = [Math.min(...p), Math.max(...p)];
    return a === b ? `₹${a}` : `₹${a} to ₹${b}`;
  };
  const [pc, ps5, sim, cue] = [range('PC'), range('PS5'), range('Racing simulator'), range('Snooker & pool')];
  const deals = rows.flatMap((r) => (r.deal?.when ? [`${r.cafeName}: ₹${r.deal.price} an hour on the ${r.setup}, ${r.deal.when}`] : []));
  const summary = [pc && `gaming PC ${pc}`, ps5 && `PS5 ${ps5}`, cue && `snooker or pool table ${cue}`].filter(Boolean).join(', ');

  const faq: Faq[] = [
    ...(pc && ps5 ? [{ question: 'How much does a gaming café cost per hour in India?', answer: `We only quote prices we can check. At the Hyderabad cafés you can book on KHEL-O, a gaming PC is ${pc} an hour and a PS5 is ${ps5} an hour (${today}).` }] : []),
    ...(ps5 ? [{ question: 'What is the PS5 price per hour at a café?', answer: `${ps5} an hour in Hyderabad, depending on the café and on whether it is a PS5 or a PS5 Pro.` }] : []),
    ...(sim ? [{ question: 'How much is an F1 or racing simulator in Hyderabad?', answer: `${sim} an hour, depending on the rig.` }] : []),
    ...(cue ? [{ question: 'How much does snooker or pool cost per hour?', answer: `${cue} an hour for a table you can book on KHEL-O.` }] : []),
    { question: 'When is it cheapest to go?', answer: deals.length ? `${deals.slice(0, 3).join('. ')}.` : 'Some cafés drop their price at set hours. When one does, the lower price and its hours show in the tables above.' },
    { question: 'Is there anything extra to pay?', answer: 'A small platform fee may be added when you book. You see the total before you pay.' },
  ];

  return (
    <CustomerShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLdHtml([
          {
            '@context': 'https://schema.org',
            '@type': 'Dataset',
            name: 'Gaming café prices per hour in Hyderabad',
            description: 'Price per hour of each PC, console, simulator and table that can be booked on KHEL-O in Hyderabad, read live from the cafés’ own listings.',
            url: URL_,
            dateModified: new Date().toISOString().slice(0, 10),
            spatialCoverage: 'Hyderabad, Telangana, India',
            isAccessibleForFree: true,
            creator: { '@type': 'Organization', name: 'KHEL-O', url: SITE_URL },
            variableMeasured: 'Price per hour in INR',
          },
          faqJsonLd(faq),
        ])}
      />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 py-6">
        <header className="flex max-w-[68ch] flex-col gap-3">
          <nav aria-label="Breadcrumb" className="text-caption text-text-secondary"><Link href="/guides" className="hover:text-primary">Guides</Link> / Prices</nav>
          <h1 className="font-heading text-[1.9rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.6rem]">Gaming cafe price per hour in Hyderabad</h1>
          {summary && <p className="text-body-emphasis text-text-primary">Per hour on {today}: {summary}.</p>}
          <p className="text-body text-text-secondary">These are the cafés’ own prices, read from their live listings. Writing about gaming in Hyderabad? You can use these numbers: just link to this page.</p>
        </header>

        {kinds.map(({ kind, rows: rs }) => (
          <section key={kind} aria-label={`${kind} price per hour`} className="flex flex-col gap-2">
            <h2 className="font-heading text-h2 text-text-primary">{kind} price per hour</h2>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-body">
                <thead className="bg-surface text-caption text-text-secondary">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Café</th>
                    <th className="px-3 py-2 text-left font-semibold">Setup</th>
                    <th className="px-3 py-2 text-right font-semibold">Per hour</th>
                  </tr>
                </thead>
                <tbody>
                  {rs.map((r) => (
                    <tr key={r.key} className="border-t border-border align-top">
                      <td className="px-3 py-3">
                        <Link href={r.cafeHref} className="font-semibold text-primary hover:underline">{r.cafeName}</Link>
                        {r.area && <span className="block text-caption text-text-secondary">{r.area}</span>}
                      </td>
                      <td className="px-3 py-3 text-text-primary">{r.setup}</td>
                      <td className="px-3 py-3 text-right font-data">
                        ₹{r.price}
                        {r.deal && <span className="block text-caption text-primary">₹{r.deal.price} {r.deal.when ?? 'off-peak'}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}

        <Link href="/gaming-cafe-near-me" className="btn-depth inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-primary px-5 text-body font-bold text-white sm:w-fit">Find a gaming café near me</Link>
        <PlatformLine />
        <FaqSection faq={faq} />
      </div>
    </CustomerShell>
  );
}
