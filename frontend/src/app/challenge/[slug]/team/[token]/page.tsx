import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { teamChallengeConfig } from '@/challenges';
import { TeamMates } from '@/components/challenge/team/TeamMates';

interface PageProps {
  params: Promise<{ slug: string; token: string }>;
}

export const metadata: Metadata = { title: 'Your team', robots: { index: false, follow: false } };

/** A player's own team link: opens without a login and shows their teammates' WhatsApp numbers. */
export default async function TeamLinkPage({ params }: PageProps) {
  const { slug, token } = await params;
  const cfg = teamChallengeConfig(slug);
  if (!cfg) notFound();
  return <TeamMates cfg={cfg} token={token} />;
}
