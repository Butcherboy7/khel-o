import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { NextEditionBanner } from '@/components/challenge/NextEditionBanner';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { SetupList } from '@/components/seo/SetupList';
import { getSeoPage } from '@/lib/api/seo';
import { cheapest, loadSetups, type SetupRow } from '@/lib/setups';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');
const URL_ = `${SITE_URL}/cafes/hyderabad/valorant`;

// "Where can I play Valorant?" The event and its results keep their own page, /valorant/hyderabad.
// Prices, offers and cafés are read on every request.
export const dynamic = 'force-dynamic';

async function load() {
  const page = await getSeoPage('hyderabad', 'valorant').catch(() => null);
  const rows = page ? await loadSetups(page) : [];
  const best = cheapest(rows);
  // A squad needs five PCs in one place: only a café that has them is offered for 5v5.
  const squads = rows.filter((r) => r.seats >= 5).sort((a, b) => a.price - b.price);
  const cs2 = !!page?.stats.games.includes('Counter-Strike 2');
  return { rows, best, squads, cs2 };
}

const offerText = (r: SetupRow) => (r.deal ? ` (₹${r.deal.price}${r.deal.when ? `, ${r.deal.when}` : ' off-peak'})` : '');

export async function generateMetadata(): Promise<Metadata> {
  const { rows, best } = await load();
  const cafes = Array.from(new Set(rows.map((r) => r.cafeName)));
  const title = best ? `Play Valorant in Hyderabad: Gaming PCs from ₹${best.price}/hr` : 'Play Valorant in Hyderabad at a Gaming Café';
  const description = best
    ? `No gaming PC? Play Valorant at ${cafes.join(', ')}.${best.when ? ` Cheapest ${best.when}.` : ''} Solo or 5v5: compare PCs and prices, pick a time, pay online.`
    : 'No gaming PC? Find a gaming café in Hyderabad to play Valorant, solo or 5v5, and book a PC on KHEL-O.';
  return {
    title: { absolute: `${title} | KHEL-O` },
    description,
    alternates: { canonical: '/cafes/hyderabad/valorant', languages: { 'en-IN': URL_ } },
    openGraph: { title, description, url: URL_, type: 'website', locale: 'en_IN' },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function ValorantHyderabadPage() {
  const { rows, best, squads, cs2 } = await load();

  const deals = rows.filter((r) => r.deal?.when && r.key !== best?.row.key).slice(0, 2);

  const faq = [
    rows.length > 0 && {
      question: 'Where can I play Valorant in Hyderabad?',
      answer: `${rows.map((r) => `${r.cafeName}${r.area ? ` in ${r.area}` : ''}: ${r.setup}, ₹${r.price} an hour${offerText(r)}`).join('. ')}. You can book each one on KHEL-O.`,
    },
    best && {
      question: 'What is the cheapest way to play Valorant at a café here?',
      answer: `${best.row.cafeName}, ₹${best.price} an hour${best.when ? ` ${best.when}` : ''}, on the ${best.row.setup}. Prices are before the platform fee, which you see before you pay.`,
    },
    squads.length > 0 && {
      question: 'Can five of us play together?',
      answer: `Yes. ${squads.map((r) => `${r.cafeName} has ${r.seats} PCs of one kind at ₹${r.price} each an hour`).join('; ')}. For two or more PCs we check with the café first, then you pay.`,
    },
    {
      question: 'What do I need to bring?',
      answer: 'Your Riot ID and password, and your phone if your account asks for a login code. The café has the PC, monitor, mouse, keyboard and headset.',
    },
    cs2 && {
      question: 'Can I play CS2 (CSGO) on the same PCs?',
      answer: 'The cafés on this page list Counter-Strike 2 on the same gaming PCs, at the same price. You sign in with your own Steam account.',
    },
  ].filter((x): x is { question: string; answer: string } => Boolean(x));

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': URL_,
      url: URL_,
      name: 'Play Valorant in Hyderabad',
      inLanguage: 'en-IN',
      about: { '@type': 'VideoGame', name: 'Valorant', gamePlatform: 'PC' },
      isPartOf: { '@type': 'WebSite', name: 'KHEL-O', url: SITE_URL },
    },
    rows.length > 0 && {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'Gaming cafés to play Valorant in Hyderabad',
      itemListElement: rows.map((r, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE_URL}${r.cafeHref}`, name: `${r.cafeName}: ${r.setup}` })),
    },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })) },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'KHEL-O', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'Hyderabad', item: `${SITE_URL}/cafes/hyderabad` },
        { '@type': 'ListItem', position: 3, name: 'Valorant', item: URL_ },
      ],
    },
  ].filter(Boolean);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 py-6">
        <header className="flex max-w-[68ch] flex-col gap-3">
          <nav aria-label="Breadcrumb" className="text-caption text-text-secondary">
            <Link href="/cafes/hyderabad" className="hover:text-primary">Hyderabad</Link> / Valorant
          </nav>
          <h1 className="font-heading text-[1.9rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.6rem]">
            No gaming PC? Play Valorant in Hyderabad{best ? ` from ₹${best.price}/hr` : ''}
          </h1>
          <p className="text-body-emphasis text-text-primary">
            {best
              ? `Cheapest: ${best.row.cafeName}${best.row.area ? `, ${best.row.area}` : ''}, ${best.when ? best.when : 'any time it is open'}. Pick a PC, pay online, walk in and play.`
              : 'We are adding cafés with Valorant PCs. Check back soon.'}
          </p>
          {deals.length > 0 && (
            <p className="text-body text-text-secondary">
              {deals.map((r) => `In ${r.area ?? 'Hyderabad'}, go ${r.deal?.when}: ${r.cafeName} drops from ₹${r.price} to ₹${r.deal?.price}/hr.`).join(' ')}
            </p>
          )}
          {rows.length > 0 && (
            <div className="flex flex-wrap gap-3">
              <a href="#setups-h" className="btn-depth inline-flex min-h-[48px] items-center rounded-xl bg-primary px-5 text-body font-bold text-white">Book a Valorant PC</a>
              {squads.length > 0 && (
                <a href="#squad" className="inline-flex min-h-[48px] items-center rounded-xl border border-border bg-card px-5 text-body font-bold text-text-primary hover:border-primary">Playing as 5?</a>
              )}
            </div>
          )}
        </header>

        <NextEditionBanner source="cafes_valorant" />

        <SetupList rows={rows} title="Pick your PC" device="PC" note="Every café here lists Valorant on these PCs." />

        {squads.length > 0 && (
          <section id="squad" aria-labelledby="squad-h" className="flex scroll-mt-24 flex-col gap-3">
            <h2 id="squad-h" className="font-heading text-h2 text-text-primary">Playing 5v5? Pick the café nearest your squad</h2>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-body">
                <thead className="bg-surface text-caption text-text-secondary">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Area</th>
                    <th className="px-3 py-2 text-left font-semibold">Café</th>
                    <th className="px-3 py-2 text-right font-semibold">PCs</th>
                    <th className="px-3 py-2 text-right font-semibold">Each, per hour</th>
                  </tr>
                </thead>
                <tbody>
                  {squads.map((r) => (
                    <tr key={r.key} className="border-t border-border">
                      <td className="px-3 py-3">{r.area ?? 'Hyderabad'}</td>
                      <td className="px-3 py-3"><Link href={r.bookHref} className="font-semibold text-primary hover:underline">{r.cafeName}</Link></td>
                      <td className="px-3 py-3 text-right font-data">{r.seats}</td>
                      <td className="px-3 py-3 text-right font-data">
                        ₹{r.price}{r.deal && <span className="block text-caption text-primary">₹{r.deal.price} {r.deal.when ?? 'off-peak'}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="max-w-[66ch] text-body text-text-secondary">
              For two or more PCs we check with the café first, then you pay. A full 5v5 with both teams in the room needs 10 PCs.
              Coming from Kondapur, Madhapur or HITEC City? Gachibowli is the closest area with bookable PCs.
            </p>
          </section>
        )}

        <Link href="/valorant" className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-card hover:border-primary">
          <span>
            <span className="block font-heading text-body-emphasis font-bold text-text-primary">Real 5v5s happen here</span>
            <span className="text-body text-text-secondary">Team NHK won our first one at XQZ, Gachibowli on 5 December 2026. See the results and photos.</span>
          </span>
          <ArrowRight className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        </Link>

        <PlatformLine />

        <section aria-labelledby="faq-h" className="flex max-w-[68ch] flex-col gap-3">
          <h2 id="faq-h" className="font-heading text-h2 text-text-primary">Questions</h2>
          {faq.map((q) => (
            <details key={q.question} className="group rounded-2xl border border-border/80 bg-card p-4 open:shadow-card">
              <summary className="flex min-h-[28px] cursor-pointer list-none items-center justify-between gap-3 font-heading text-body-emphasis text-text-primary">
                <span>{q.question}</span>
                <span className="flex-shrink-0 text-text-secondary transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2 text-body text-text-secondary">{q.answer}</p>
            </details>
          ))}
        </section>

        <nav aria-label="More places to play" className="flex flex-wrap gap-2">
          {[['/cafes/hyderabad/pc-gaming', 'PC gaming cafés'], ['/cafes/hyderabad/gachibowli', 'Gachibowli'], ['/cafes/hyderabad/kphb-colony', 'KPHB'], ['/cafes/hyderabad/kompally', 'Kompally'], ['/gta6/hyderabad', 'GTA 6 in Hyderabad']].map(([href, label]) => (
            <Link key={href} href={href} className="inline-flex min-h-[44px] items-center rounded-full border border-border bg-card px-4 text-caption font-semibold text-text-primary hover:border-primary hover:text-primary">{label}</Link>
          ))}
        </nav>
      </div>
    </>
  );
}
