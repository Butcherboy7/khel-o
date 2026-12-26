import { describe, expect, it } from 'vitest';
import { BRAND_DESCRIPTION, BRAND_TITLE, FIRST_CLAIM } from './firstClaim';

describe('the "first" claim', () => {
  it('is about Hyderabad, never India, and fits a search result', () => {
    for (const s of [FIRST_CLAIM, BRAND_TITLE, BRAND_DESCRIPTION]) {
      expect(s).toContain('Hyderabad');
      expect(s).not.toMatch(/India's first/i);
    }
    expect(BRAND_TITLE.length).toBeLessThanOrEqual(60);
    expect(BRAND_DESCRIPTION.length).toBeLessThanOrEqual(160);
  });
});
