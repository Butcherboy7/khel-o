import { describe, expect, it } from 'vitest';
import { bookableCafeTitle, cityTitle, emptyAreaTitle, landingCopy, leadCafeTitle } from './seoTitles';

const page = (facet: any, minPrice: number | null, fromPrices = {}) => ({
  facet, fromPrices,
  city: { slug: 'hyderabad', name: 'Hyderabad', path: '/cafes/hyderabad', cafeCount: 90 },
  stats: { cafeCount: 3, minPrice, maxPrice: null, games: [], gpus: [], openLate: 0 },
});

describe('search titles', () => {
  it('puts each price next to the device it buys', () => {
    const wild = [{ platform: 'pc', pricePerHour: 150 }, { platform: 'playstation', runsGta6: true, pricePerHour: 200 }];
    expect(bookableCafeTitle('Wild Gaming Cafe, Kompally', wild, 149, 'gaming')).toBe('Wild Gaming Cafe, Kompally: PC ₹149, PS5 ₹199/hr');
    // KP's ₹80 is a PS4 Pro, which cannot run GTA 6.
    const kp = [{ platform: 'playstation', runsGta6: false, pricePerHour: 80 }, { platform: 'playstation', runsGta6: true, pricePerHour: 90 }];
    expect(bookableCafeTitle('KP Gaming Hub, Afzal Nagar', kp, 79, 'gaming')).toBe('KP Gaming Hub, Afzal Nagar: Play GTA 6 from ₹89/hr');
    expect(bookableCafeTitle('Snooker Syndicate, Alwal', [{ platform: null, pricePerHour: 160 }], 159, 'cue')).toBe('Snooker Syndicate, Alwal: Book a Table from ₹159/hr');
  });
  it('never promises a price when nothing can be booked', () => {
    const f = { type: 'activity', slug: 'pc-gaming', label: 'PC gaming', heading: 'PC Gaming Cafés' };
    expect(landingCopy(page(f, 140), 0).title).toBe('PC Gaming Cafés in Hyderabad: Timings & Photos');
    expect(landingCopy(page(f, 140), 3).title).toBe('PC Gaming Café in Hyderabad: Gaming PCs from ₹139/hr');
  });
  it('names areas and empty areas honestly', () => {
    const f = { type: 'area', slug: 'gachibowli', label: 'Gachibowli', heading: 'Gaming Cafés in Gachibowli' };
    expect(landingCopy(page(f, 200, { pc: 200, ps5: 200 }), 1).title).toBe('Gaming Café in Gachibowli, Hyderabad: PC ₹199, PS5 ₹199/hr');
    expect(emptyAreaTitle('Uppal', { price: 89, km: 5.6 })).toBe('Gaming Café Near Uppal: Play from ₹89/hr, 6 km Away');
    expect(emptyAreaTitle('Uppal', undefined)).toBe('Gaming Café in Uppal? Help Us Bring One');
    expect(cityTitle('Hyderabad', 'Gaming Cafés', { pc: 140, ps5: 90, playstation: 80 }, 90)).toBe('Gaming Cafés in Hyderabad: PC ₹139, PS5 ₹89/hr');
  });
  it('leads with the name and city people type for a Booking Soon café', () => {
    const has = { photos: true, timings: true, price: null };
    expect(leadCafeTitle('Zega Gaming', 'Koramangala', 'Bengaluru', has, 'Gaming Café')).toBe('Zega Gaming, Bengaluru: Photos, Timings & Location');
    expect(leadCafeTitle('G5 Arena', 'Gachibowli', 'Hyderabad', { ...has, timings: false }, 'Gaming Café')).toBe('G5 Arena, Gachibowli, Hyderabad: Photos & Location');
    expect(leadCafeTitle('Hyderabad Snooker Academy', 'Abids', 'Hyderabad', { photos: false, timings: false, price: null }, 'Snooker & Pool')).toBe('Hyderabad Snooker Academy, Abids: Snooker & Pool, Location');
  });
  it('does not use "game zone", which means mall arcades', () => {
    for (const slug of ['playstation', 'pc-gaming', 'snooker', 'bowling', 'vr', 'racing-simulator']) {
      expect(landingCopy(page({ type: 'activity', slug, label: slug, heading: slug }, 100), 2).title).not.toMatch(/game zone/i);
    }
  });
});
