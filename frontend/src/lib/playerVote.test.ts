import { describe, expect, it } from 'vitest';
import { topVoted } from './playerVote';

const c = (id: string, waitlistCount: number, extra = {}) => ({ id, city: 'Hyderabad', isLeadListing: true, waitlistCount, ...extra });

describe('topVoted', () => {
  it('ranks by votes and leaves out cafés with nothing to vote for', () => {
    const list = [c('few', 2), c('none', 0), c('top', 7), c('live', 9, { isLeadListing: false }), c('approved', 8, { bookingOpensSoon: true })];
    expect(topVoted(list, 5).map((x) => x.id)).toEqual(['top', 'few']);
    expect(topVoted(list, 1).map((x) => x.id)).toEqual(['top']);
  });
});
