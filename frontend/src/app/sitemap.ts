import type { MetadataRoute } from 'next';
import { listCafes, cafePath } from '@/lib/api/cafes';
import { getSeoPages } from '@/lib/api/seo';
import { GTA6_CITY_SLUGS } from '@/constants/gta6';
import { GTA6_INFO_SLUGS } from '@/constants/gta6Info';
import { HYDERABAD_LOCALITIES } from '@/constants/hyderabadLocalities';
import { GTA6_INTENTS } from '@/constants/gta6Intents';
import { UPCOMING_GAMES } from '@/constants/upcomingGames';
import { GUIDES } from '@/constants/guides';
import { citySlugToName } from '@/constants/cities';

import { getPublicEnv } from '@/lib/runtimeEnv';

// Without this, Next statically prerenders this route once at `next build`
// time — inside an isolated builder container with no network path to the
// backend at all — freezing the sitemap at just the static routes below.
export const dynamic = 'force-dynamic';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');

const STATIC_ROUTES: MetadataRoute.Sitemap = [
  { url: `${SITE_URL}/`, changeFrequency: 'daily', priority: 1 },
  { url: `${SITE_URL}/browse`, changeFrequency: 'weekly', priority: 0.6 },
  { url: `${SITE_URL}/about`, changeFrequency: 'monthly', priority: 0.5 },
  { url: `${SITE_URL}/gaming-cafe-near-me`, changeFrequency: 'daily', priority: 0.9 },
  { url: `${SITE_URL}/guides/gaming-cafe-price-per-hour`, changeFrequency: 'daily', priority: 0.8 },
  { url: `${SITE_URL}/guides/indoor-games-in-hyderabad`, changeFrequency: 'weekly', priority: 0.8 },
  { url: `${SITE_URL}/guides/birthday-party-gaming-hyderabad`, changeFrequency: 'weekly', priority: 0.8 },
  { url: `${SITE_URL}/guides/new-year-in-hyderabad`, changeFrequency: 'daily', priority: 0.8 },
  { url: `${SITE_URL}/guides/christmas-in-hyderabad`, changeFrequency: 'daily', priority: 0.7 },
  { url: `${SITE_URL}/gta6`, changeFrequency: 'daily', priority: 0.9 },
  { url: `${SITE_URL}/gta6/near-me`, changeFrequency: 'daily', priority: 0.9 },
  { url: `${SITE_URL}/gta6/cities`, changeFrequency: 'weekly', priority: 0.8 },
  { url: `${SITE_URL}/gta6/india`, changeFrequency: 'daily', priority: 0.9 },
  { url: `${SITE_URL}/vote`, changeFrequency: 'daily', priority: 0.8 },
  { url: `${SITE_URL}/community`, changeFrequency: 'weekly', priority: 0.5 },
  { url: `${SITE_URL}/valorant`, changeFrequency: 'weekly', priority: 0.9 },
  { url: `${SITE_URL}/host-a-challenge`, changeFrequency: 'monthly', priority: 0.7 },
  { url: `${SITE_URL}/valorant/hyderabad`, changeFrequency: 'daily', priority: 0.8 },
  { url: `${SITE_URL}/challenge/valorant-5v5-xqz-2`, changeFrequency: 'daily', priority: 0.9 },
  { url: `${SITE_URL}/challenge/valorant-5v5-xqz-2/rules`, changeFrequency: 'weekly', priority: 0.5 },
  { url: `${SITE_URL}/challenge/valorant-5v5-xqz/rules`, changeFrequency: 'weekly', priority: 0.4 },
  { url: `${SITE_URL}/list-your-cafe`, changeFrequency: 'monthly', priority: 0.5 },
  { url: `${SITE_URL}/contact`, changeFrequency: 'yearly', priority: 0.3 },
  { url: `${SITE_URL}/careers`, changeFrequency: 'weekly', priority: 0.4 },
  { url: `${SITE_URL}/careers/gaming-cafe-outreach-intern`, changeFrequency: 'weekly', priority: 0.4 },
  { url: `${SITE_URL}/terms`, changeFrequency: 'yearly', priority: 0.2 },
  { url: `${SITE_URL}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
  { url: `${SITE_URL}/refund-policy`, changeFrequency: 'yearly', priority: 0.2 },
  { url: `${SITE_URL}/shipping-policy`, changeFrequency: 'yearly', priority: 0.2 },
];

// Every city GTA 6 page stays in the sitemap (decision 2026-11-28): they are the demand-capture pages for
// cities without a café yet. A city with no live café renders the honest "no café here yet" view.
const GTA6_CITY_URLS: MetadataRoute.Sitemap = GTA6_CITY_SLUGS.map((slug) => ({
  url: `${SITE_URL}/gta6/${slug}`,
  changeFrequency: 'daily' as const,
  priority: ['hyderabad', 'bengaluru', 'mumbai', 'delhi'].includes(slug) ? 0.9 : 0.7,
}));

// Guides: lastModified is the date the article's facts were last checked (constants/guides.ts).
const GUIDE_URLS: MetadataRoute.Sitemap = [
  { url: `${SITE_URL}/guides`, lastModified: new Date('2026-11-24'), changeFrequency: 'weekly', priority: 0.7 },
  ...GUIDES.map((g) => ({ url: `${SITE_URL}/guides/${g.slug}`, lastModified: new Date(g.updated), changeFrequency: 'monthly' as const, priority: 0.7 })),
];

// GTA 6 by what people search for ("free", "with friends", "at night"…).
const GTA6_INTENT_URLS: MetadataRoute.Sitemap = GTA6_INTENTS.map((i) => ({
  url: `${SITE_URL}/gta6/${i.slug}`,
  changeFrequency: 'daily' as const,
  priority: 0.8,
}));

// New GTA 6 information pages and the Hyderabad locality guides (2026-11-28).
const GTA6_INFO_URLS: MetadataRoute.Sitemap = GTA6_INFO_SLUGS.map((slug) => ({
  url: `${SITE_URL}/gta6/${slug}`,
  changeFrequency: 'weekly' as const,
  priority: slug === 'pc' ? 0.8 : 0.7,
}));
const LOCALITY_URLS: MetadataRoute.Sitemap = [
  { url: `${SITE_URL}/cafes/hyderabad/localities`, changeFrequency: 'weekly' as const, priority: 0.6 },
  ...HYDERABAD_LOCALITIES.map((l) => ({
    url: `${SITE_URL}/cafes/hyderabad/${l.slug}`,
    changeFrequency: 'weekly' as const,
    priority: l.priority ? 0.7 : 0.5,
  })),
];

// Games people are about to search for, live before release day (constants/upcomingGames.ts).
const PLAY_URLS: MetadataRoute.Sitemap = UPCOMING_GAMES.map((g) => ({ url: `${SITE_URL}/play/${g.slug}`, changeFrequency: 'daily' as const, priority: 0.8 }));

// Café pages come from the public list; every landing page (city, platform,
// game, GPU, price) comes from the SEO service, which only returns pages that
// pass its eligibility rules — thin and duplicate combinations never appear.
const MAX_PAGES = 20;

async function getCafeUrls(): Promise<MetadataRoute.Sitemap> {
  const urls: MetadataRoute.Sitemap = [];
  try {
    let page = 1;
    let totalPages = 1;
    do {
      const result = await listCafes({ page, limit: 50 });
      for (const cafe of result.items) {
        // lastModified is the café's own updated_at (menu, hours, prices, photos); omitted if the API gives none.
        const updated = cafe.updatedAt ? new Date(cafe.updatedAt) : undefined;
        urls.push({ url: `${SITE_URL}${cafePath(cafe)}`, ...(updated && !Number.isNaN(updated.getTime()) ? { lastModified: updated } : {}), changeFrequency: 'weekly', priority: 0.8 });
      }
      totalPages = result.totalPages;
      page += 1;
    } while (page <= totalPages && page <= MAX_PAGES);
  } catch {
    // Backend unreachable — ship the rest rather than failing the sitemap.
  }
  return urls;
}

async function getLandingUrls(): Promise<MetadataRoute.Sitemap> {
  try {
    // A café whose city isn't a supported city (a locality typed as the city)
    // gets a landing page the frontend can't open; never advertise one.
    return (await getSeoPages())
      .filter((p) => citySlugToName(p.path.split('/')[2] ?? '') != null)
      .map((p) => ({
      url: `${SITE_URL}${p.path}`,
      changeFrequency: 'weekly' as const,
      priority: p.type === 'city' ? 0.9 : 0.85,
    }));
  } catch {
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [landing, cafes] = await Promise.all([getLandingUrls(), getCafeUrls()]);
  const all = [...STATIC_ROUTES, ...PLAY_URLS, ...GTA6_CITY_URLS, ...GTA6_INTENT_URLS, ...GTA6_INFO_URLS, ...GUIDE_URLS, ...LOCALITY_URLS, ...landing, ...cafes];
  // An area with a café comes from both the area list and the SEO service: list each URL once.
  return Array.from(new Map(all.map((u) => [u.url, u])).values());
}
