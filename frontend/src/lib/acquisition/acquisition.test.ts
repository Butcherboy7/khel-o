import { describe, expect, it } from 'vitest';
import { mergeListing } from './draftStore';
import { buildPreviewCafe } from './preview';
import { fmtWhen, ago, newKey } from './words';
import type { Listing, Workspace } from '@/lib/api/acquisition';

const live = { profile: { name: 'ABC', city: 'Hyderabad', area: 'Kompally' }, setups: [], activities: [], photos: [] };
const ws = { cafe: { id: 'c1', slug: 'abc', name: 'ABC', city: 'Hyderabad', area: 'Kompally' }, demand: { votes: 7 } } as unknown as Workspace;

describe('mergeListing', () => {
  it('merges the profile key by key and replaces other sections', () => {
    const m = mergeListing(live, { profile: { phone: '98' }, setups: [{ key: 'a', kind: 'pc', name: 'PCs', quantity: 2, specs: {}, games: [], price: { amount: 80, unit: 'per_setup_hour', confirmed: true }, packages: [], fieldStatus: {} }] });
    expect(m.profile).toMatchObject({ name: 'ABC', phone: '98' });
    expect(m.setups).toHaveLength(1);
    expect(m.photos).toEqual([]);
  });
});

describe('buildPreviewCafe', () => {
  const eff: Listing = {
    ...mergeListing(live, {
      setups: [
        { key: 'a', kind: 'pc', name: 'PCs', quantity: 10, specs: {}, games: [], price: { amount: 80, unit: 'per_setup_hour', confirmed: true }, packages: [], fieldStatus: {} },
        { key: 'b', kind: 'ps5', name: 'PS5', quantity: 4, specs: {}, games: ['GTA 6'], price: { amount: 100, unit: 'per_person_hour', confirmed: true }, packages: [], fieldStatus: {} },
      ],
      photos: [
        { url: 'p1', category: 'pc', source: 'owner_provided', order: 1 },
        { url: 'p2', category: 'exterior', source: 'owner_provided', order: 2, cover: true },
        { url: 'p3', category: 'other', source: 'permission_pending', order: 0 },
      ],
    }),
  };
  it('shows the cheapest price, platforms, GTA 6 and the cover photo first, never pending photos', () => {
    const c = buildPreviewCafe(ws, eff) as unknown as { startingPrice: number; platforms: string[]; hasGta6: boolean; photos: { url: string }[]; totalSeats: number; waitlistCount: number };
    expect(c.startingPrice).toBe(80);
    expect(c.platforms).toEqual(['pc', 'playstation']);
    expect(c.hasGta6).toBe(true);
    expect(c.photos.map((p) => p.url)).toEqual(['p2', 'p1']);
    expect(c.totalSeats).toBe(14);
    expect(c.waitlistCount).toBe(7);
  });
});

describe('words', () => {
  it('formats times in plain words', () => {
    expect(fmtWhen(new Date().toISOString())).toMatch(/^Today/);
    expect(fmtWhen(null)).toBe('');
    expect(ago(null)).toBe('never');
    expect(ago(new Date(Date.now() - 5 * 3_600_000).toISOString())).toBe('5 hr ago');
    expect(newKey()).not.toBe(newKey());
  });
});
