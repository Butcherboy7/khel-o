import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { FaqSection, faqJsonLd, jsonLdHtml, type Faq } from '@/components/seo/FaqSection';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { hyderabadPrices, type DeviceKind } from '@/lib/cityFacts';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');
const PATH = '/guides/birthday-party-gaming-hyderabad';
const URL_ = `${SITE_URL}${PATH}`;
const TITLE = 'Gaming Birthday Party in Hyderabad: Places & Prices';
const DESCRIPTION = 'Plan a birthday at a gaming café in Hyderabad: what PS5, PC, pool and racing cost per hour, how much to book for your group, and what to ask the café first.';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { absolute: `${TITLE} | KHEL-O` },
  description: DESCRIPTION,
  alternates: { canonical: PATH, languages: { 'en-IN': URL_ } },
  openGraph: { title: TITLE, description: DESCRIPTION, url: URL_, type: 'article', locale: 'en_IN', images: [{ url: '/og/khelo-share.png', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/og/khelo-share.png'] },
};

const IDEAS: { kind: DeviceKind; h: string; p: string; href: string }[] = [
  { kind: 'PS5', h: 'PS5 with friends', p: 'Pass the controller or play two-player games. Easy for people who do not play much.', href: '/cafes/hyderabad/playstation' },
  { kind: 'PC', h: 'Valorant 5v5 on PCs', p: 'Everyone plays at the same time, one PC each. Best for a group that already plays.', href: '/cafes/hyderabad/pc-gaming' },
  { kind: 'Snooker & pool', h: 'Pool or snooker', p: 'Good for a small group that wants to talk and play.', href: '/cafes/hyderabad/snooker' },
  { kind: 'Racing simulator', h: 'Racing simulator', p: 'Set one track, take turns, fastest lap wins.', href: '/cafes/hyderabad/racing-simulator' },
];

export default async function BirthdayGuidePage() {
  const { low } = await hyderabadPrices();
  const ideas = IDEAS.flatMap((i) => (low[i.kind] ? [{ ...i, price: low[i.kind]!.price }] : []));
  const pc = low.PC?.price;
  const faq: Faq[] = [
    { question: 'Can I have a birthday party at a gaming café in Hyderabad?', answer: 'Yes. Book a few hours of PS5, PC or pool as the main plan. Cake, decoration and outside food are up to each café, so call and ask before you pay.' },
    ...(ideas.length ? [{ question: 'How much does a gaming birthday cost?', answer: `You pay per hour for each setup. On KHEL-O today: ${ideas.map((i) => `${i.h} from ₹${i.price}/hr`).join(', ')}. The platform fee, if any, is shown before you pay.` }] : []),
    { question: 'Does KHEL-O sell birthday packages?', answer: 'No. You book setups by the hour. Anything extra is agreed directly with the café.' },
    { question: 'How early should I book?', answer: 'Book as soon as you know your group size, mainly for weekend evenings. A café has a limited number of consoles and PCs.' },
  ];
  return (
    <CustomerShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml([faqJsonLd(faq)])} />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 py-6">
        <header className="flex max-w-[68ch] flex-col gap-3">
          <nav aria-label="Breadcrumb" className="text-caption text-text-secondary"><Link href="/guides" className="hover:text-primary">Guides</Link> / Birthday</nav>
          <h1 className="font-heading text-[1.9rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.6rem]">Gaming birthday party in Hyderabad</h1>
          <p className="text-body-emphasis text-text-primary">Skip the banquet hall. Book a few setups for a few hours, bring your friends and play.</p>
        </header>
        <ul className="flex flex-col gap-3">
          {ideas.map((i) => (
            <li key={i.kind} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 shadow-card md:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-heading text-h2 text-text-primary">{i.h}</h2>
                <span className="font-data text-body-emphasis font-bold text-primary">from ₹{i.price}/hr</span>
              </div>
              <p className="max-w-[62ch] text-body text-text-secondary">{i.p}</p>
              <Link href={i.href} className="inline-flex min-h-[44px] w-fit items-center gap-1 text-body font-bold text-primary hover:underline">See cafés<ChevronRight className="h-4 w-4" aria-hidden /></Link>
            </li>
          ))}
        </ul>
        {pc != null && (
          <section aria-labelledby="cost-h" className="flex max-w-[68ch] flex-col gap-2">
            <h2 id="cost-h" className="font-heading text-h2 text-text-primary">What it adds up to</h2>
            <p className="text-body text-text-secondary">Ten friends on ten PCs for two hours is 20 PC hours. At the lowest price today, ₹{pc}/hr, that is ₹{(pc * 20).toLocaleString('en-IN')} before the platform fee. Check that the café has ten PCs free first.</p>
          </section>
        )}
        <section aria-labelledby="ask-h" className="flex max-w-[68ch] flex-col gap-2">
          <h2 id="ask-h" className="font-heading text-h2 text-text-primary">Ask the café before you pay</h2>
          <ul className="list-disc pl-5 text-body text-text-secondary">
            <li>Can we bring a cake and outside food?</li>
            <li>How many people can come in and watch?</li>
            <li>Can we sit together?</li>
            <li>Is there an age limit?</li>
          </ul>
        </section>
        <Link href="/gaming-cafe-near-me" className="btn-depth inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-primary px-5 text-body font-bold text-white sm:w-fit">Find the nearest café</Link>
        <PlatformLine />
        <FaqSection faq={faq} />
      </div>
    </CustomerShell>
  );
}
