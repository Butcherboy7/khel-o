import type { Metadata } from 'next';
import { ChampionsPage } from '@/components/valorant/ChampionsPage';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');
const TITLE = 'Valorant 5v5 Champions: Team NHK win at XQZ, Hyderabad';
const DESCRIPTION = 'Team NHK won the Valorant 5v5 at XQZ Gaming Cafe, Gachibowli on 5 Dec 2026. Code Esports finished second. Final standings, photos and how to join the next tournament.';

// Standings come from the live API, so the page is built per request, not frozen at build time.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { absolute: `${TITLE} | KHEL-O` },
  description: DESCRIPTION,
  alternates: { canonical: '/valorant' },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/valorant`, type: 'website', locale: 'en_IN' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

export default function ValorantChampionsRoute() {
  return <ChampionsPage canonicalPath="/valorant" />;
}
