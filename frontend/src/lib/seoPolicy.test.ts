import { describe, expect, it } from 'vitest';
import { withFirstBookingFee } from '@/lib/pricing';
import { isGta6CityIndexable } from '@/constants/gta6';

describe('first-booking fee copy', () => {
  const text = 'Offers apply at checkout.{firstBookingFee}';
  it('is said while the offer runs', () => {
    expect(withFirstBookingFee(text, Date.parse('2026-11-28T10:00:00+05:30'))).toBe(
      'Offers apply at checkout. Your first KHEL-O booking has no booking fee.',
    );
  });
  it('disappears after 30 Nov 2026, 11:59 pm IST', () => {
    expect(withFirstBookingFee(text, Date.parse('2026-12-01T00:00:00+05:30'))).toBe('Offers apply at checkout.');
  });
});

describe('GTA 6 city indexing policy', () => {
  it('keeps every city page indexable (no noindex without approval)', () => {
    expect(isGta6CityIndexable('hyderabad', 3)).toBe(true);
    expect(isGta6CityIndexable('jaipur', 0)).toBe(true);
    expect(isGta6CityIndexable('mumbai', 0)).toBe(true);
  });
});
