import type { CafeListItem } from '@/types/cafe';

/**
 * The one "India's first" KHEL-O says. It is narrow on purpose: other Indian sites already call themselves the first or
 * only gaming café booking platform, but none we found lets players vote for which café comes online next.
 * Always show it with the date it was checked. If a rival turns out to have done it before October 2026, change it here.
 */
export const FIRST_CLAIM = "India's first player vote for gaming cafés";
export const FIRST_CLAIM_CHECKED = '26 December 2026';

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
