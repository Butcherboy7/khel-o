import type { CafeListItem } from '@/types/cafe';

/** Below this a count reads as a weakness, so the page asks for votes instead (the café card uses the same rule). */
export const SHOW_VOTES_FROM = 5;

type Votable = Pick<CafeListItem, 'isLeadListing' | 'bookingOpensSoon' | 'waitlistCount' | 'city'>;

/** Cafés that can still be voted for, most votes first. Bookable and approved cafés have nothing left to vote for. */
export function topVoted<T extends Votable>(cafes: T[], limit: number): T[] {
  return cafes
    .filter((c) => c.isLeadListing && !c.bookingOpensSoon && (c.waitlistCount ?? 0) > 0)
    .sort((a, b) => (b.waitlistCount ?? 0) - (a.waitlistCount ?? 0))
    .slice(0, limit);
}
