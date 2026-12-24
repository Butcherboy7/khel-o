import { describe, expect, it } from 'vitest';
import type { JoinCard } from '@/lib/api/acquisition';
import { around, inOrder } from './joinOrder';

const card = (id: string, group: string) => ({ id, group }) as unknown as JoinCard;
const cards = [card('w', 'waiting'), card('a', 'check'), card('b', 'check'), card('g', 'go_live')];
const route = ['a', 'b', 'g', 'w'];

describe('moving through cafés joining', () => {
  it('follows the groups on screen', () => expect(inOrder(cards).map((c) => c.id)).toEqual(route));
  it('knows the neighbours and the place', () => expect(around(cards, route, 'b')).toMatchObject({ prev: { id: 'a' }, next: { id: 'g' }, place: '2 of 2', title: 'Check these' }));
  it('stops at the ends', () => {
    expect(around(cards, route, 'a').prev).toBeNull();
    expect(around(cards, route, 'w').next).toBeNull();
  });
  it('approving a café keeps your place: next is still the next one to check', () => {
    const after = [card('w', 'waiting'), card('a', 'go_live'), card('b', 'check'), card('g', 'go_live')];
    expect(around(after, route, 'a').next?.id).toBe('b');
  });
  it('a café that left the list still leads to the next one', () => expect(around(cards.slice(2), route, 'a').next?.id).toBe('b'));
});
