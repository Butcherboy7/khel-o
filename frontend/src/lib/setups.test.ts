import { beforeEach, expect, it, vi } from 'vitest';

const { getCafe } = vi.hoisted(() => ({ getCafe: vi.fn() }));
vi.mock('@/lib/api/cafes', () => ({ getCafe: async (id: string) => getCafe(id) }));
import { loadSetups } from './setups';

const setups = [{ cafeId: 'c1', cafeName: 'Café One', cafeSlug: 'cafe-one', tierId: 't1', name: 'RTX PC', platform: 'pc', price: 139, seats: 5, refreshHz: 240 }];
beforeEach(() => { getCafe.mockReset(); });

it('keeps a café in the price list when its record cannot be read', async () => {
  getCafe.mockImplementation(() => { throw new Error('network'); });
  const rows = await loadSetups({ setups });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ cafeName: 'Café One', cafeHref: '/cafe/cafe-one', deal: null });
  expect(getCafe).toHaveBeenCalledTimes(2); // tried twice
});

it('uses the full record when the second try works', async () => {
  getCafe.mockImplementationOnce(() => { throw new Error('blip'); }).mockResolvedValue({ cafe: { id: 'c1', slug: 'cafe-one', name: 'Café One', addressLine2: 'Kompally', tiers: [], activePromotions: [], openingTime: '10:00:00', closingTime: '22:00:00' } });
  expect((await loadSetups({ setups }))[0].hours).toBeTruthy();
});
