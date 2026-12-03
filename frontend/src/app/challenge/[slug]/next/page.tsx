import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { teamChallengeConfig } from '@/challenges';
import { TeamNext } from '@/components/challenge/team/TeamNext';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const cfg = teamChallengeConfig((await params).slug);
  return { title: cfg ? `The next challenge · ${cfg.title}` : 'The next challenge', robots: { index: false, follow: false } };
}

/** After sign-ups close: leave your details to hear about the next Valorant challenge. */
export default async function NextPage({ params }: PageProps) {
  const cfg = teamChallengeConfig((await params).slug);
  if (!cfg) notFound();
  return (
    <Suspense>
      <TeamNext cfg={cfg} />
    </Suspense>
  );
}
