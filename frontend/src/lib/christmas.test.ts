import { expect, it } from 'vitest';
import { isChristmas } from './christmas';

it('runs 24 Dec to 3 Jan in India time', () => {
  expect(isChristmas(new Date('2026-12-23T18:00:00Z'))).toBe(false); // 23:30 IST
  expect(isChristmas(new Date('2026-12-23T18:31:00Z'))).toBe(true); // 24 Dec 00:01 IST
  expect(isChristmas(new Date('2027-01-03T18:00:00Z'))).toBe(true);
  expect(isChristmas(new Date('2027-01-03T18:31:00Z'))).toBe(false);
});
