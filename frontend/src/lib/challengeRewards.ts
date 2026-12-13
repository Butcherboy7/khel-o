import { teamChallengeConfig } from '@/challenges';

/** "₹8,000 in rewards" for a team challenge, from its edition config (so an old edition's amount never leaks). */
export function rewardsLine(c: { slug: string } | null | undefined, word: 'in rewards' | 'rewards' = 'in rewards'): string {
  const total = c ? teamChallengeConfig(c.slug)?.prizeTotal : undefined;
  return total ? `₹${total.toLocaleString('en-IN')} ${word}` : 'Rewards for the top teams';
}
