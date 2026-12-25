import type { Metadata } from 'next';
import { CommunityPage } from './CommunityPage';
import { getThisWeek } from '@/lib/api/community';
import { getChallenge } from '@/lib/api/challenges';
import { listDrops } from '@/lib/api/drops';
import { FEATURED_CHALLENGE_SLUG } from '@/lib/challenge';
import { CustomerShell } from '@/components/layout/CustomerShell';

export const metadata: Metadata = {
  title: 'KHEL-O Community on WhatsApp',
  description:
    'Hyderabad gamers on one WhatsApp Community: challenge news, café updates and people to play with. Free to join, leave any time.',
  alternates: { canonical: '/community' },
  openGraph: {
    title: 'You had to be there. Don’t miss #02.',
    description: 'A full house at Tekken #01. The next one drops in the KHEL-O WhatsApp group first. Free to join.',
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
