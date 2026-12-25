import { describe, expect, it } from 'vitest';
import { fillSpan } from './fillGrid';

describe('fillSpan', () => {
  it('always fills whole rows of six', () => {
    for (let n = 1; n <= 20; n++) {
      let row = 0;
      for (let i = 0; i < n; i++) {
        row += Number(fillSpan(i, n).match(/(\d)$/)![1]);
        expect(row, `n=${n} i=${i}`).toBeLessThanOrEqual(6);
        if (row === 6) row = 0;
      }
      expect(row, `n=${n}`).toBe(0);
    }
  });
});
