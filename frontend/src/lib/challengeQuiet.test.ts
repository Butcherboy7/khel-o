import { describe, expect, it } from 'vitest';
import { challengeQuiet } from './challengeQuiet';

describe('challengeQuiet', () => {
  it('stays off pages where people pick or book a café', () => {
    for (const p of ['/cafe/xqz', '/cafes/hyderabad', '/gta6', '/gta6/hyderabad', '/drops/a', '/guides', '/browse', '/vote', '/bookings/new', '/gaming-cafe-near-me', '/login']) expect(challengeQuiet(p)).toBe(true);
  });
  it('still opens on Home, Community and the Valorant pages', () => {
    for (const p of ['/', '/community', '/valorant', '/profile']) expect(challengeQuiet(p)).toBe(false);
  });
});
