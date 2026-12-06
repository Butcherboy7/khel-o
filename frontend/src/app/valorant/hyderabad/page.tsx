import type { Metadata } from 'next';
import { ChampionsPage } from '@/components/valorant/ChampionsPage';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');
const TITLE = 'Valorant 5v5 in Hyderabad: Team NHK are champions at XQZ, Gachibowli';
const DESCRIPTION = 'The Valorant 5v5 at XQZ Gaming Cafe, Gachibowli, Hyderabad is over. Team NHK won, Code Esports were second. See the standings and photos, and join the next tournament.';

// This URL already ranks for Valorant 5v5 Hyderabad, so it stays its own canonical and now shows the result.
// Standings come from the live API, so the page is built per request, not frozen at build time.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { absolute: `${TITLE} | KHEL-O` },
  description: DESCRIPTION,
  keywords: ['Valorant 5v5 Hyderabad', 'Valorant event Hyderabad', 'Valorant Gachibowli', 'XQZ Gaming Cafe', 'Valorant champions Hyderabad', 'gaming cafe Hyderabad'],
  alternates: { canonical: '/valorant/hyderabad', languages: { 'en-IN': `${SITE_URL}/valorant/hyderabad` } },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/valorant/hyderabad`, type: 'website', locale: 'en_IN' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

export default function ValorantHyderabadPage() {
  return <ChampionsPage canonicalPath="/valorant/hyderabad" />;
}
