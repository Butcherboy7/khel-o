import type { Metadata } from 'next';
import { CommunityPage } from './CommunityPage';
import { getThisWeek } from '@/lib/api/community';
import { getChallenge } from '@/lib/api/challenges';
import { listDrops } from '@/lib/api/drops';
import { COMMUNITY_MEMBERS_FLOOR, FEATURED_CHALLENGE_SLUG } from '@/lib/challenge';
import { MISSION } from '@/lib/mission';
import { CustomerShell } from '@/components/layout/CustomerShell';

export const metadata: Metadata = {
  title: `Hyderabad Gaming Community: ${COMMUNITY_MEMBERS_FLOOR}+ Gamers on WhatsApp`,
  description: `${MISSION} ${COMMUNITY_MEMBERS_FLOOR}+ Hyderabad gamers are in: find teammates, play café challenges, hear about drops first. Free to join.`,
  alternates: { canonical: '/community' },
  openGraph: {
    title: MISSION,
    description: `${COMMUNITY_MEMBERS_FLOOR}+ Hyderabad gamers are already in. Teammates, café challenges and drops. Free to join.`,
    url: '/community',
    images: [{ url: '/community/og.jpg', width: 1200, height: 630, alt: 'The full house at KHELO Tekken Challenge #01' }],
  },
};

// The next challenge and this week's post come with the page (refreshed every minute), so nothing drops in from above.
export const revalidate = 60;

export default async function Page() {
  const [week, challenge, drops] = await Promise.all([
    getThisWeek().catch(() => null),
    getChallenge(FEATURED_CHALLENGE_SLUG).catch(() => null),
    listDrops().catch(() => null),
  ]);
  return (
    <CustomerShell>
      <CommunityPage first={{ week, challenge, drops }} />
    </CustomerShell>
  );
}
