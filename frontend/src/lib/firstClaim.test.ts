import { describe, expect, it } from 'vitest';
import { BRAND_DESCRIPTION, BRAND_TITLE, FIRST_CLAIM, FIRST_CLAIM_NOTE } from './firstClaim';

describe('the "first" claim', () => {
  it('never says India\'s first without Hyderabad-based right after it, and fits a search result', () => {
    for (const s of [FIRST_CLAIM, BRAND_TITLE, BRAND_DESCRIPTION]) {
      expect(s).toMatch(/India's first Hyderabad-based/i);
    }
    expect(BRAND_DESCRIPTION).toContain(FIRST_CLAIM_NOTE);
    expect(BRAND_TITLE.length).toBeLessThanOrEqual(60);
    expect(BRAND_DESCRIPTION.length).toBeLessThanOrEqual(160);
  });
});
