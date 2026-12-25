import type { Metadata } from 'next';
import Link from 'next/link';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { HostChallengeCard } from '@/components/challenge/HostChallengeCard';
import { PastChallenges } from '@/components/challenge/PastChallenges';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');

const TITLE = 'Host a gaming challenge in Hyderabad | KHEL-O Challenges';
const DESC =
  'Run a Valorant, Tekken or console challenge with KHEL-O: brackets, team sign-ups, live scores and a ready crowd at a partner gaming café in Hyderabad. Message the founder on WhatsApp.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESC,
  alternates: { canonical: '/host-a-challenge' },
  openGraph: { title: TITLE, description: DESC, url: `${SITE_URL}/host-a-challenge`, type: 'website' },
};

const STEPS = [
  ['Tell us the game and the crowd', 'Valorant, Tekken, FC, GTA, snooker: pick the game and roughly how many players you expect.'],
  ['We set it up', 'A partner café, the bracket, team sign-ups, payments and check-in on the day.'],
  ['You run the day with live scores', 'Players follow the bracket on their phones. Winners get a shareable result page.'],
];

export default function HostAChallengePage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: 'Gaming challenge hosting by KHEL-O',
    serviceType: 'Esports challenge organisation',
    areaServed: { '@type': 'City', name: 'Hyderabad' },
    provider: { '@type': 'Organization', name: 'KHEL-O', url: SITE_URL },
    description: DESC,
  };
  return (
    <CustomerShell>
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <header className="flex flex-col gap-2">
        <p className="text-caption font-extrabold uppercase tracking-wider text-primary">KHEL-O Challenges</p>
        <h1 className="font-heading text-h1 font-bold text-text-primary">Host your own gaming challenge in Hyderabad</h1>
        <p className="text-body text-text-secondary">
          We have run two challenges so far. A college, a club, a café or a brand can run the next one with us.
        </p>
      </header>
      <HostChallengeCard showMore={false} />
      <PastChallenges />
      <section aria-label="How it works" className="flex flex-col gap-3">
        <h2 className="font-heading text-h3 font-bold text-text-primary">How it works</h2>
        <ol className="flex flex-col gap-2">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="flex gap-3 rounded-2xl border border-border bg-card p-3">
              <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-primary font-bold text-white">{i + 1}</span>
              <span>
                <span className="block font-heading text-body-emphasis font-bold text-text-primary">{t}</span>
                <span className="block text-body text-text-secondary">{d}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>
      <p className="text-body text-text-secondary">
        Just want to play? <Link href="/community" className="font-bold text-primary">Join the community</Link> and hear about the next one first.
      </p>
    </div>
    </CustomerShell>
  );
}
