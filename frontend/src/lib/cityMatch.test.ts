import { describe, expect, it } from 'vitest';
import { canonicalCity, canonicalCitySlug, matchCity } from './cityMatch';

describe('matchCity', () => {
  it.each([
    ['Bangalore', 'Bengaluru'], ['bombay', 'Mumbai'], ['Gurgaon', 'Gurugram'], ['Madras', 'Chennai'], ['Calcutta', 'Kolkata'], ['Poona', 'Pune'],
    ['Mysore', 'Mysuru'], ['Mangalore', 'Mangaluru'], ['Vizag', 'Visakhapatnam'], ['Secunderabad', 'Hyderabad'], ['Hubli', 'Hubballi'],
    ['Belgaum', 'Belagavi'], ['Trivandrum', 'Thiruvananthapuram'], ['Cochin', 'Kochi'], ['hyderabad', 'Hyderabad'], ['  HYDERABAD  ', 'Hyderabad'],
    ['Hyderabad India', 'Hyderabad'], ['bangalore gaming cafes', 'Bengaluru'], ['new delhi', 'Delhi'],
  ])('%s -> %s', (input, want) => {
    expect(canonicalCity(input)).toBe(want);
  });

  it.each([['Hydrabad', 'Hyderabad'], ['Hyderbad', 'Hyderabad'], ['Banglore', 'Bengaluru'], ['Chenai', 'Chennai'], ['Mumbay', 'Mumbai'], ['Kolkatta', 'Kolkata']])('suggests for the typo %s', (input, want) => {
    expect(matchCity(input)).toEqual({ kind: 'suggest', city: want });
  });

  it('does not match nonsense or very short text', () => {
    expect(matchCity('xyz')).toEqual({ kind: 'none' });
    expect(matchCity('')).toEqual({ kind: 'none' });
    expect(matchCity('asdfgh')).toEqual({ kind: 'none' });
    expect(matchCity('Atlantis')).toEqual({ kind: 'none' });
  });

  it('turns an old-name URL into the canonical slug, and leaves canonical ones alone', () => {
    expect(canonicalCitySlug('bangalore')).toBe('bengaluru');
    expect(canonicalCitySlug('navi-mumbai')).toBeNull();
    expect(canonicalCitySlug('hyderabad')).toBeNull();
    expect(canonicalCitySlug('nowhere')).toBeNull();
  });
});
