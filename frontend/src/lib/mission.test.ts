import { describe, expect, it } from 'vitest';
import { MISSION, milestone } from './mission';

describe('mission', () => {
  it('is a goal, never a claim to already be the biggest', () => {
    expect(MISSION).toMatch(/build/i);
  });
  it('always has a next number to reach', () => {
    expect(milestone(200)).toEqual({ next: 500, percent: 40 });
    expect(milestone(500).next).toBe(1000);
    expect(milestone(100000).next).toBe(200000);
  });
});
