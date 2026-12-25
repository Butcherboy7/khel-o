import { Suspense } from 'react';
import type { Metadata } from 'next';
import { listCafes, listActivities, cafePath } from '@/lib/api/cafes';
import { ExploreClient } from '@/components/customer/ExploreClient';
import { CampaignWelcome } from '@/components/customer/CampaignWelcome';
import { MyChallengeCard } from '@/components/customer/MyChallengeCard';
import { HomeChallengeBanner } from '@/components/customer/HomeChallengeBanner';
import { HomeSections } from '@/components/customer/HomeSections';
import { PopularPages } from '@/components/customer/PopularPages';
import { getSeoPages } from '@/lib/api/seo';
import { getChallenge } from '@/lib/api/challenges';
import { FEATURED_CHALLENGE_SLUG } from '@/lib/challenge';
import HomeLoading from './loading';

import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');

// Rendered per request. Prerendered at build time, the page had no café data
// (the builder can't reach the backend) and ExploreClient's useSearchParams
// bailed out to client rendering, so crawlers got a skeleton with no heading.
export const dynamic = 'force-dynamic';

// Brand first. The same words are the Open Graph and Twitter title and the site-wide default in
// app/layout.tsx, so the title, the share card and the structured-data names all agree.
const HOME_TITLE = 'KHEL-O: Book Gaming Cafés in Hyderabad, PS5 & PC';
const HOME_DESCRIPTION =
  'Book a gaming café in Hyderabad. See PS5 and PC prices, pick a free slot, pay online. Café not listed for booking? Vote it in: India\'s first player vote for gaming cafés.';

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    siteName: 'KHEL-O',
    url: SITE_URL,
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    images: [{ url: '/og/khelo-share.png', width: 1200, height: 630, alt: 'KHEL-O: book gaming cafés, snooker and bowling in Hyderabad' }],
  },
  twitter: { card: 'summary_large_image', title: HOME_TITLE, description: HOME_DESCRIPTION, images: ['/og/khelo-share.png'] },
};

// Public route (see (customer)/layout.tsx isPublicPath) — fetched server-side
// so the raw HTML a search/AI crawler receives already contains real café
// names, cities and prices instead of an empty shell that only fills in
// after client-side JavaScript runs. Failure here (backend unreachable) must
// not take the whole homepage down — ExploreClient re-fetches client-side
// regardless and shows its own loading/error states.
async function getInitialCafes() {
  try {
    return await listCafes({ limit: 30, waiting: false });
  } catch {
    return undefined;
  }
}

// The activity chips row ("All · PC Gaming · PlayStation…") sits above the
// café grid. Fetched only in the browser, it popped in after load and pushed
// every card down (most of the homepage's layout shift).
async function getInitialActivities() {
  try {
    return await listActivities();
  } catch {
    return undefined;
  }
}

export default async function ExplorePage() {
  const [initialCafes, initialActivities, landingPages, challenge] = await Promise.all([
    getInitialCafes(),
    getInitialActivities(),
    getSeoPages().catch(() => []),
    getChallenge(FEATURED_CHALLENGE_SLUG).catch(() => null),
  ]);

  const itemListJsonLd = initialCafes && initialCafes.items.length > 0
    ? {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        itemListElement: initialCafes.items.map((cafe, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          url: `${SITE_URL}${cafePath(cafe)}`,
          name: cafe.name,
        })),
      }
    : null;

  return (
    <>
      {itemListJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListJsonLd) }}
        />
      )}
      {/* The fallback mirrors the explore layout (header, chips, café grid),
          so on a slow load the café area is what appears first. The
          secondary sections are passed in as children and render below the
          grid inside ExploreClient, so they can never jump ahead of it. */}
      <Suspense fallback={null}>
        <CampaignWelcome />
      </Suspense>
      {/* Signed-in players in an upcoming challenge: their day, place and QR. */}
      <MyChallengeCard />
      {/* Everyone else: the upcoming tournament, with Team and Solo one tap away. */}
      <HomeChallengeBanner first={challenge} />
      <Suspense fallback={<HomeLoading />}>
        <ExploreClient initialCafes={initialCafes} initialActivities={initialActivities}>
          <HomeSections />
          <PopularPages pages={landingPages} />
        </ExploreClient>
      </Suspense>
    </>
  );
}
