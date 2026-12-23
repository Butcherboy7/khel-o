import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { FaqSection, faqJsonLd, jsonLdHtml, type Faq } from '@/components/seo/FaqSection';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { getSeoPages } from '@/lib/api/seo';
import { hyderabadPrices, type DeviceKind } from '@/lib/cityFacts';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');
const PATH = '/guides/indoor-games-in-hyderabad';
const URL_ = `${SITE_URL}${PATH}`;

export const dynamic = 'force-dynamic';

interface Idea {
  h: string;
  p: string;
  href: string;
  cta: string;
  price: string | null;
}

/** Only things a café really has right now: an idea disappears when nobody offers it any more. */
async function load() {
  const [{ rows, low }, pages] = await Promise.all([hyderabadPrices(), getSeoPages().catch(() => [])]);
  const from = (k: DeviceKind) => {
    const r = low[k];
    return r ? `from ₹${r.price}/hr` : null;
  };
  const ideas = [
    low.PC && { h: 'Play Valorant 5v5 on gaming PCs', p: 'Five friends, five PCs, one team. You do not need a gaming laptop: the café has the PC, headset and mouse.', href: '/cafes/hyderabad/valorant', cta: 'See the PCs', price: from('PC') },
    low.PS5 && { h: 'Play GTA 6 on a PS5', p: 'It is not out on PC, so a café is the easy way in without buying a console. Take turns, or switch to a two-player game.', href: '/gta6/hyderabad', cta: 'See GTA 6 cafés', price: from('PS5') },
    low['Snooker & pool'] && { h: 'Play snooker or 8 ball pool', p: 'Good for two to four people who want to talk while they play.', href: '/cafes/hyderabad/snooker', cta: 'See tables', price: from('Snooker & pool') },
    low['Racing simulator'] && { h: 'Race on a simulator', p: 'A steering wheel and pedals instead of a controller. Do a few laps each and keep score.', href: '/cafes/hyderabad/racing-simulator', cta: 'See racing rigs', price: from('Racing simulator') },
    low.VR && { h: 'Try VR', p: 'Put on a headset and move around inside the game. Your friends will enjoy watching too.', href: '/cafes/hyderabad/vr', cta: 'See VR', price: from('VR') },
    pages.some((p) => p.path === '/cafes/hyderabad/bowling') && { h: 'Go bowling', p: 'An easy choice for a big or mixed group. You cannot book a lane on KHEL-O yet, but you can see where the alleys are.', href: '/cafes/hyderabad/bowling', cta: 'See bowling alleys', price: null },
  ].filter((x): x is Idea => Boolean(x));
  const late = Array.from(new Set(rows.filter((r) => r.hours === 'Open 24 hours').map((r) => `${r.cafeName}${r.area ? ` (${r.area})` : ''}`)));
  return { ideas, late, cheapest: rows.length ? Math.min(...rows.map((r) => r.price)) : null };
}

export async function generateMetadata(): Promise<Metadata> {
  const { ideas, cheapest } = await load();
  const title = `${ideas.length} Indoor Games in Hyderabad With Friends${cheapest != null ? `, from ₹${cheapest}/hr` : ''}`;
  const description = 'Bored of malls and movies? Things to do in Hyderabad with friends, day or late night: Valorant 5v5, GTA 6, pool, racing simulators and VR, with real prices.';
  return {
    title: { absolute: `${title} | KHEL-O` },
    description,
    alternates: { canonical: PATH, languages: { 'en-IN': URL_ } },
    openGraph: { title, description, url: URL_, type: 'article', locale: 'en_IN', images: [{ url: '/og/khelo-share.png', width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description, images: ['/og/khelo-share.png'] },
  };
}

export default async function IndoorGamesPage() {
  const { ideas, late, cheapest } = await load();
  const faq: Faq[] = [
    { question: 'What indoor games can adults play in Hyderabad?', answer: `${ideas.map((i) => `${i.h}${i.price ? ` (${i.price})` : ''}`).join('; ')}.` },
    ...(late.length ? [{ question: 'What can we do in Hyderabad late at night with friends?', answer: `Gaming. ${late.join(', ')} ${late.length === 1 ? 'is' : 'are'} listed as open 24 hours. Book the slot first so you do not travel for nothing.` }] : []),
    ...(cheapest != null ? [{ question: 'What is a cheap thing to do with friends in Hyderabad?', answer: `An hour at a gaming café. The cheapest one you can book on KHEL-O right now is ₹${cheapest}, before the platform fee.` }] : []),
    { question: 'Is a gaming café a good date idea?', answer: 'If you both like games, yes. A two-player PS5 game or a pool table gives you something to do besides sit and talk.' },
  ];
  return (
    <CustomerShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLdHtml([
          { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Indoor games in Hyderabad', itemListElement: ideas.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.h, url: `${SITE_URL}${x.href}` })) },
          faqJsonLd(faq),
        ])}
      />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 py-6">
        <header className="flex max-w-[68ch] flex-col gap-3">
          <nav aria-label="Breadcrumb" className="text-caption text-text-secondary"><Link href="/guides" className="hover:text-primary">Guides</Link> / Things to do</nav>
          <h1 className="font-heading text-[1.9rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.6rem]">{ideas.length} indoor games to play in Hyderabad with friends</h1>
          <p className="text-body-emphasis text-text-primary">Too hot, raining, or done with malls? These are indoors, you pay by the hour, and most can be booked online today.</p>
        </header>
        <ol className="flex flex-col gap-3">
          {ideas.map((x, i) => (
            <li key={x.href} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 shadow-card md:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-heading text-h2 text-text-primary">{i + 1}. {x.h}</h2>
                {x.price && <span className="font-data text-body-emphasis font-bold text-primary">{x.price}</span>}
              </div>
              <p className="max-w-[62ch] text-body text-text-secondary">{x.p}</p>
              <Link href={x.href} className="inline-flex min-h-[44px] w-fit items-center gap-1 text-body font-bold text-primary hover:underline">{x.cta}<ChevronRight className="h-4 w-4" aria-hidden /></Link>
            </li>
          ))}
        </ol>
        {late.length > 0 && (
          <section aria-labelledby="late-h" className="flex max-w-[68ch] flex-col gap-2">
            <h2 id="late-h" className="font-heading text-h2 text-text-primary">Late night plan?</h2>
            <p className="text-body text-text-secondary">
              {late.join(', ')} {late.length === 1 ? 'is' : 'are'} listed as open 24 hours.{' '}
              <Link href="/cafes/hyderabad/open-late" className="font-semibold text-primary hover:underline">See every café open after midnight</Link>.
            </p>
          </section>
        )}
        <Link href="/gaming-cafe-near-me" className="btn-depth inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-primary px-5 text-body font-bold text-white sm:w-fit">Find the nearest café</Link>
        <PlatformLine />
        <FaqSection faq={faq} />
      </div>
    </CustomerShell>
  );
}
