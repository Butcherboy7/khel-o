import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { SetupList } from '@/components/seo/SetupList';
import { WhatsAppDemand } from '@/components/demand/WhatsAppDemand';
import { gameArtFor } from '@/lib/gameArt';
import { UPCOMING_BY_SLUG, UPCOMING_GAMES, type UpcomingGame } from '@/constants/upcomingGames';
import { getSeoPage } from '@/lib/api/seo';
import { cheapest, loadSetups } from '@/lib/setups';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ slug: string }>;
}

async function load(g: UpcomingGame) {
  // Cafés that list the game themselves. None yet means the page says so; it never assumes a PS5 café has it.
  const own = await getSeoPage('hyderabad', g.slug).then(loadSetups).catch(() => []);
  const device = own.length ? [] : await getSeoPage('hyderabad', g.device).then(loadSetups).catch(() => []);
  const out = Date.now() >= Date.parse(`${g.date}T00:00:00+05:30`);
  return { own, device: device.filter((r) => /5|series/i.test(r.setup) || g.device === 'pc-gaming').slice(0, 6), out };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const g = UPCOMING_BY_SLUG[slug];
  if (!g) return { title: 'Not found', robots: { index: false } };
  const { own, out } = await load(g);
  const best = cheapest(own);
  const title = best
    ? `Play ${g.short} in Hyderabad from ₹${best.price}/hr`
    : out
      ? `Play ${g.short} at a ${g.deviceName} Café in Hyderabad`
      : `${g.short} on ${g.deviceName}: Play It at a Café, ${g.dateLabel.replace(/ \d{4}$/, '')}`;
  const description = best
    ? `${g.name} is at ${Array.from(new Set(own.map((r) => r.cafeName))).join(', ')}. Pick a time, pay online, walk in and play.`
    : `${g.line} No ${g.deviceName}? Tell us you want to play it at a café in Hyderabad and we'll message you when one has it.`;
  const url = `${SITE_URL}/play/${g.slug}`;
  return {
    title: { absolute: `${title} | KHEL-O` },
    description,
    alternates: { canonical: `/play/${g.slug}` },
    openGraph: { title, description, url, type: 'website', locale: 'en_IN', images: [{ url: '/og/khelo-share.png', width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description, images: ['/og/khelo-share.png'] },
  };
}

export default async function PlayGamePage({ params }: PageProps) {
  const { slug } = await params;
  const g = UPCOMING_BY_SLUG[slug];
  if (!g) notFound();
  const { own, device, out } = await load(g);
  const best = cheapest(own);
  const faq = [
    { question: `When does ${g.name} come out on ${g.deviceName}?`, answer: g.line },
    {
      question: `Where can I play ${g.name} in Hyderabad?`,
      answer: own.length
        ? `${Array.from(new Set(own.map((r) => r.cafeName))).join(', ')}. Book a slot on KHEL-O and pay online.`
        : `No café on KHEL-O has confirmed ${g.name} yet. Tell us on WhatsApp that you want it: we ask the ${g.deviceName} cafés and message you when one has it.`,
    },
    ...(best ? [{ question: 'How much does it cost?', answer: `From ₹${best.price} an hour${best.when ? ` ${best.when}` : ''} at ${best.row.cafeName}, before the platform fee.` }] : []),
  ];
  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'WebPage', url: `${SITE_URL}/play/${g.slug}`, name: `Play ${g.name} at a gaming café`, inLanguage: 'en-IN', about: { '@type': 'VideoGame', name: g.name, datePublished: g.date } },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })) },
  ];
  return (
    <CustomerShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 py-6">
        <header className="flex items-start gap-4 md:gap-8">
          <div className="flex min-w-0 max-w-[68ch] flex-1 flex-col gap-3">
          <h1 className="font-heading text-[1.9rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.6rem]">
            {best ? `Play ${g.name} in Hyderabad from ₹${best.price}/hr` : `No ${g.deviceName}? Play ${g.name} at a gaming café`}
          </h1>
          <p className="text-body-emphasis text-text-primary">{g.line}</p>
          <p className="text-body text-text-secondary">{g.facts.join(' ')}</p>
          </div>
          {gameArtFor(g.name) && (
            // eslint-disable-next-line @next/next/no-img-element -- small static poster from /public
            <img src={gameArtFor(g.name)!} alt={`${g.name} poster`} width={300} height={400} className="aspect-[3/4] w-[104px] flex-none rounded-2xl border border-black/10 object-cover shadow-card sm:w-[150px] md:w-[200px]" />
          )}
        </header>

        {own.length > 0 ? (
          <SetupList rows={own} title={`Cafés with ${g.name}`} device={g.deviceName} />
        ) : (
          <>
            <WhatsAppDemand
              ctx={{ place: 'Hyderabad', state: 'Telangana', platform: g.deviceName, game: g.name, kind: 'locality', source: `play-${g.slug}` }}
              title={`Want ${g.short} at a café near you? Tell us first.`}
              body={`No café has confirmed it ${out ? 'yet' : `for ${g.dateLabel}`}. The more people ask, the faster we can get a ${g.deviceName} café to add it. We message you when it is there.`}
            />
            <SetupList
              rows={device}
              title={`${g.deviceName} cafés you can book today`}
              note={`These have a ${g.deviceName}. None has confirmed ${g.name} yet, so book them for the games they list.`}
              device={g.deviceName}
            />
          </>
        )}

        <PlatformLine />
        <section aria-labelledby="faq-h" className="flex flex-col gap-3">
          <h2 id="faq-h" className="font-heading text-h2 text-text-primary">Questions</h2>
          {faq.map((q) => (
            <div key={q.question} className="rounded-2xl border border-border/80 bg-card p-4">
              <h3 className="font-heading text-body-emphasis text-text-primary">{q.question}</h3>
              <p className="mt-1 text-body text-text-secondary">{q.answer}</p>
            </div>
          ))}
        </section>
        <nav aria-label="More to play" className="flex flex-wrap gap-2">
          {[...UPCOMING_GAMES.filter((x) => x.slug !== g.slug).map((x) => [`/play/${x.slug}`, x.short]), ['/gta6/hyderabad', 'GTA 6'], ['/cafes/hyderabad/valorant', 'Valorant'], ['/cafes/hyderabad/playstation', 'All PS5 cafés']].map(([href, label]) => (
            <Link key={href} href={href} className="inline-flex min-h-[44px] items-center rounded-full border border-border bg-card px-4 text-caption font-semibold text-text-primary hover:border-primary hover:text-primary">{label}</Link>
          ))}
        </nav>
      </div>
    </CustomerShell>
  );
}
