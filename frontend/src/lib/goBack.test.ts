import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('back arrow', () => {
  beforeEach(() => { vi.resetModules(); });
  it('goes Home when someone lands straight on the page', async () => {
    const { cameFromHere, countPage } = await import('./goBack');
    window.history.pushState({}, '', '/a');
    countPage('/a');
    expect(cameFromHere()).toBe(false);
  });
  it('goes back once they have moved inside KHEL-O', async () => {
    const { cameFromHere, countPage } = await import('./goBack');
    window.history.pushState({}, '', '/b');
    countPage('/a'); countPage('/b');
    expect(cameFromHere()).toBe(true);
  });
});
