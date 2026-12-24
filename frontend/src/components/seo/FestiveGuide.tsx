import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { teamChallengeConfig } from '@/challenges';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { FaqSection, faqJsonLd, jsonLdHtml, type Faq } from '@/components/seo/FaqSection';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { FEATURED_CHALLENGE_SLUG } from '@/lib/challenge';
import { hyderabadPrices, isOpenAt, lowestPcOrPs5 } from '@/lib/cityFacts';
import { newYearNumber } from '@/lib/festive';
import { bookableCafes } from '@/lib/locality';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');

export type FestiveKind = 'new-year' | 'christmas';
const PATHS: Record<FestiveKind, string> = { 'new-year': '/guides/new-year-in-hyderabad', christmas: '/guides/christmas-in-hyderabad' };
const OG: Record<FestiveKind, string> = { 'new-year': '/og/new-year-v1.jpg', christmas: '/og/christmas-v1.jpg' };

const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);

async function load() {
  const [{ low }, cafes] = await Promise.all([hyderabadPrices(), bookableCafes().catch(() => [])]);
  // Five past midnight, India time: whose usual hours cover the countdown?
  const midnight = new Date('2027-01-01T00:05:00+05:30');
  const late = cafes.filter((c) => isOpenAt(c.openingTime, c.closingTime, midnight) === true);
  return { low, late, from: lowestPcOrPs5(low), year: newYearNumber() };
}

function words(kind: FestiveKind, year: number, from: number | null) {
  const price = from != null ? ` from ₹${from}/hr` : '';
  return kind === 'new-year'
    ? {
        title: `New Year ${year} in Hyderabad With Friends: Play${price}`,
        description: `No party ticket, no dress code. Spend 31st night at a gaming café with friends, old or new: GTA 6, Valorant 5v5, racing and pool${price}. See who is usually open past midnight.`,
        h1: `Happy New Year ${year}: a gaming night with friends in Hyderabad`,
        lead: 'No party ticket. No dress code. Bring your friends, or come and find new ones.',
      }
    : {
        title: `Christmas in Hyderabad With Friends: Gaming${price}`,
        description: `Spend a warm Christmas with us. Things to do in Hyderabad with friends over the holidays: GTA 6, Valorant, racing rigs, VR and pool at a gaming café${price}.`,
        h1: 'Spend a warm Christmas with friends at a gaming café in Hyderabad',
        lead: 'Seen the lights and the cake is gone? Come in, sit down, and settle who is really the best player.',
      };
}

export async function festiveMetadata(kind: FestiveKind): Promise<Metadata> {
  const { from, year } = await load();
  const { title, description } = words(kind, year, from);
  const url = `${SITE_URL}${PATHS[kind]}`;
  return {
    title: { absolute: `${title} | KHEL-O` },
    description,
    alternates: { canonical: PATHS[kind], languages: { 'en-IN': url } },
    openGraph: { title, description, url, type: 'article', locale: 'en_IN', images: [{ url: OG[kind], width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description, images: [OG[kind]] },
  };
}

export async function FestiveGuide({ kind }: { kind: FestiveKind }) {
  const { low, late, from, year } = await load();
  const copy = words(kind, year, from);
  const ny = kind === 'new-year';
  const event = teamChallengeConfig(FEATURED_CHALLENGE_SLUG);
  const eventOpen = event && Date.now() < Date.parse(event.dates.registrationCloses) ? event : null;
  const hr = (r?: { price: number }) => (r ? `from ₹${r.price}/hr` : null);

  // Only things a café has right now.
  const games = [
    low.PS5 && { name: 'GTA 6 and two-player games on a PS5', h: 'Pass the controller', p: 'One PS5, one rule: lose and you hand it over. GTA 6 works well for this.', href: '/gta6/hyderabad', cta: 'GTA 6 cafés', price: hr(low.PS5) },
    low.PC && { name: 'Valorant 5v5 on café PCs', h: 'Friends against friends, 5v5', p: 'Valorant on café PCs, all in one room. Losing team buys the biryani.', href: '/cafes/hyderabad/valorant', cta: 'Valorant cafés', price: hr(low.PC) },
    low['Racing simulator'] && { name: 'racing simulators', h: 'One lap each', p: 'Same car, same track. Write the times down. Slowest driver pays for chai.', href: '/cafes/hyderabad/racing-simulator', cta: 'Racing rigs', price: hr(low['Racing simulator']) },
    low['Snooker & pool'] && { name: 'snooker and 8 ball pool', h: 'Pool while you talk', p: 'For the group that wants to catch up as much as play.', href: '/cafes/hyderabad/snooker', cta: 'Pool tables', price: hr(low['Snooker & pool']) },
    low.VR && { name: 'VR games', h: 'VR dare', p: 'One plays, everyone else watches and laughs. Keep your phones ready.', href: '/cafes/hyderabad/vr', cta: 'VR cafés', price: hr(low.VR) },
  ].filter((x): x is NonNullable<typeof x> & object => Boolean(x));

  const gameList = list(games.map((g) => `${g.name}${g.price ? ` (${g.price})` : ''}`));
  const lateNames = late.map((c) => `${c.name}${c.area ? ` (${c.area})` : ''}`);
  const check = 'Holiday hours can change, so book your slot before you travel.';
  const faq: Faq[] = ny
    ? [
        ...(lateNames.length ? [{ question: `Which gaming cafés are open on 31st night in Hyderabad?`, answer: `${list(lateNames)} ${lateNames.length === 1 ? 'is' : 'are'} usually open past midnight. ${check}` }] : []),
        ...(from != null ? [{ question: 'What is a cheap New Year plan in Hyderabad?', answer: `A gaming café. On KHEL-O a PC or PS5 starts at ₹${from} an hour, before a small platform fee. You pay by the hour, not for a party ticket.` }] : []),
        { question: 'What games can we play with friends on New Year’s Eve?', answer: `${gameList}.` },
        { question: 'Is this a New Year party?', answer: 'No. KHEL-O does not run a party. You book a PC, console or table at a café by the hour and make your own night of it.' },
      ]
    : [
        { question: 'What are fun Christmas things to do in Hyderabad with friends?', answer: `Indoors, by the hour: ${gameList}.` },
        { question: 'Are gaming cafés open on Christmas Day?', answer: `We have not confirmed Christmas Day hours with every café. If a slot shows on the café’s page, book it before you travel.` },
        ...(from != null ? [{ question: 'How much does it cost?', answer: `A PC or PS5 starts at ₹${from} an hour, before a small platform fee. You see the total before you pay.` }] : []),
      ];

  return (
    <CustomerShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLdHtml([
          { '@context': 'https://schema.org', '@type': 'Article', headline: copy.h1, description: copy.description, image: `${SITE_URL}${OG[kind]}`, inLanguage: 'en-IN', author: { '@type': 'Organization', name: 'KHEL-O', url: SITE_URL }, publisher: { '@type': 'Organization', name: 'KHEL-O', url: SITE_URL }, mainEntityOfPage: `${SITE_URL}${PATHS[kind]}` },
          faqJsonLd(faq),
        ])}
      />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 py-6">
        <header className="flex flex-col gap-4 md:flex-row md:items-center md:gap-8">
          <Image src="/brand/khelo-xmas-512.png" alt="KHEL-O joystick in a Santa hat, in the snow" width={176} height={176} className="h-28 w-28 rounded-2xl shadow-card md:h-44 md:w-44" priority />
          <div className="flex max-w-[60ch] flex-col gap-3">
            <h1 className="font-heading text-[1.9rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.6rem]">{copy.h1}</h1>
            <p className="text-body-emphasis text-text-primary">{copy.lead}</p>
            <Link href="/gaming-cafe-near-me" className="btn-depth inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-primary px-5 text-body font-bold text-white sm:w-fit">
              Find a café near me{from != null ? ` · from ₹${from}/hr` : ''}
            </Link>
          </div>
        </header>

        {late.length > 0 && (
          <section aria-labelledby="late-h" className="flex flex-col gap-3">
            <h2 id="late-h" className="font-heading text-h2 text-text-primary">{ny ? 'Play through midnight' : 'Usually open past midnight'}</h2>
            <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card">
              {late.map((c) => (
                <li key={c.id}>
                  <Link href={c.href} className="flex min-h-[56px] items-center justify-between gap-3 px-4 py-3 hover:bg-primary/5">
                    <span className="min-w-0">
                      <span className="block font-heading text-body-emphasis font-bold text-text-primary">{c.name}</span>
                      {c.area && <span className="block text-caption text-text-secondary">{c.area}</span>}
                    </span>
                    <span className="inline-flex shrink-0 items-center text-body font-bold text-primary">See slots<ChevronRight className="h-4 w-4" aria-hidden /></span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="text-caption text-text-secondary">These are their usual hours. {check}</p>
          </section>
        )}

        <section aria-labelledby="games-h" className="flex flex-col gap-3">
          <h2 id="games-h" className="font-heading text-h2 text-text-primary">{ny ? 'New Year games to play with friends' : 'Christmas games to play with friends'}</h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {games.map((g) => (
              <li key={g.href} className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card p-4 shadow-card">
                <h3 className="font-heading text-body-emphasis font-bold text-text-primary">{g.h}</h3>
                {g.price && <span className="font-data text-caption font-bold text-primary">{g.price}</span>}
                <p className="text-body text-text-secondary">{g.p}</p>
                <Link href={g.href} className="mt-auto inline-flex min-h-[44px] w-fit items-center gap-1 text-body font-bold text-primary hover:underline">{g.cta}<ChevronRight className="h-4 w-4" aria-hidden /></Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="new-h" className="flex max-w-[68ch] flex-col gap-2">
          <h2 id="new-h" className="font-heading text-h2 text-text-primary">On your own? Find new friends</h2>
          <p className="text-body text-text-secondary">
            Say hi in the <Link href="/community" className="font-semibold text-primary hover:underline">KHEL-O community</Link> and ask who is playing.
            {eventOpen && (
              <>
                {' '}Or start {ny ? 'the year' : 'January'} with a team: join the{' '}
                <Link href={`/challenge/${eventOpen.slug}`} className="font-semibold text-primary hover:underline">Valorant 5v5 on {eventOpen.edition.whenValue}</Link>{' '}
                solo and we put you in one.
              </>
            )}
          </p>
        </section>

        <p className="text-body text-text-secondary">
          {ny
            ? <>Still in the Christmas mood? See <Link href={PATHS.christmas} className="font-semibold text-primary hover:underline">Christmas in Hyderabad with friends</Link>.</>
            : <>Planning ahead? See <Link href={PATHS['new-year']} className="font-semibold text-primary hover:underline">New Year {year} in Hyderabad with friends</Link>.</>}
        </p>
        <PlatformLine />
        <FaqSection faq={faq} />
      </div>
    </CustomerShell>
  );
}
