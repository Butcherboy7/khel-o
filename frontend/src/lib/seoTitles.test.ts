import { describe, expect, it } from 'vitest';
import { bookableCafeTitle, cityTitle, countPlus, emptyAreaTitle, landingCopy, leadCafeTitle } from './seoTitles';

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
    expect(landingCopy(page(f, 200, { pc: 200, ps5: 200 }), 1).title).toBe('Gaming Café in Gachibowli, Hyderabad: PS5 ₹199, PC ₹199/hr');
    expect(emptyAreaTitle('Uppal', { price: 89, km: 5.6 })).toBe('Gaming Café Near Uppal: Play from ₹89/hr, 6 km Away');
    expect(emptyAreaTitle('Uppal', undefined)).toBe('Gaming Café in Uppal? Help Us Bring One');
    expect(cityTitle('Hyderabad', 'Gaming Cafés', { pc: 140, ps5: 90, playstation: 80 }, 90)).toBe('Gaming Cafés in Hyderabad: PS5 ₹89, PC ₹139/hr');
    expect(cityTitle('Hyderabad', 'Gaming Cafés', { pc: 140, ps5: 90 }, 99, 80)).toBe('75+ Gaming Cafés in Hyderabad: PS5 ₹89, PC ₹139/hr');
    expect(countPlus(8)).toBeNull();
    const h = { type: 'hours', slug: 'open-late', label: 'Open after midnight', heading: 'x' };
    expect(landingCopy(page(h, 100), 3, 2).title).toBe('Gaming Cafés Open 24 Hours & Late Night in Hyderabad');
    expect(landingCopy(page(h, 100), 3).title).toBe('Late Night Gaming Cafés in Hyderabad: 3 Places Open After 12');
  });
  it('leads with the name and city people type for a Booking Soon café', () => {
    const has = { photos: true, timings: true, price: null };
    expect(leadCafeTitle('Zega Gaming', 'Koramangala', 'Bengaluru', has, 'Gaming Café')).toBe('Zega Gaming, Bengaluru: Photos, Timings & Location');
    expect(leadCafeTitle('G5 Arena', 'Gachibowli', 'Hyderabad', { ...has, timings: false }, 'Gaming Café')).toBe('G5 Arena, Gachibowli, Hyderabad: Photos & Location');
    expect(leadCafeTitle('Hyderabad Snooker Academy', 'Abids', 'Hyderabad', { photos: false, timings: false, price: null }, 'Snooker & Pool')).toBe('Hyderabad Snooker Academy, Abids: Snooker & Pool, Location');
  });
  it('trims long listing names without losing the name or the city', () => {
    const none = { photos: false, timings: false, price: null };
    const t = (n: string, area: string | null, city: string, has = none) => leadCafeTitle(n, area, city, has, 'Gaming Café');
    expect(t('Gameazon House Of Gamers (PlayStation and Gaming)', null, 'Hyderabad')).toBe('Gameazon House Of Gamers (PlayStation and Gaming), Hyderabad');
    expect(t('VoidZone - Premium Esports Gaming Lounge', null, 'Mumbai')).toBe('VoidZone - Premium Esports Gaming Lounge, Mumbai: Location');
    expect(t('Console - Playstation and PC Gaming Dombivli', null, 'Thane')).toBe('Console - Playstation and PC Gaming Dombivli, Thane');
    expect(t('Krypton E-Sports Gaming Lounge and Cafe', null, 'Hyderabad')).toBe('Krypton E-Sports Gaming Lounge and Cafe, Hyderabad: Location');
    const sage = [{ platform: 'playstation', runsGta6: true, pricePerHour: 120 }];
    expect(bookableCafeTitle('SAGE MODE the gaming arena, Chikkadpally', sage, 119, 'gaming')).toBe('SAGE MODE the gaming arena, Chikkadpally: GTA 6 ₹119/hr');
    const sr = { type: 'area', slug: 'x', label: 'Sanjeeva Reddy Nagar', heading: 'x' };
    expect(landingCopy(page(sr, null), 0).title).toBe('Gaming Cafés in Sanjeeva Reddy Nagar, Hyderabad');
    expect(emptyAreaTitle('Financial District', { price: 199, km: 5 })).toBe('Gaming Café Near Financial District: From ₹199/hr, 5 km');
  });
  it('does not use "game zone", which means mall arcades', () => {
    for (const slug of ['playstation', 'pc-gaming', 'snooker', 'bowling', 'vr', 'racing-simulator']) {
      expect(landingCopy(page({ type: 'activity', slug, label: slug, heading: slug }, 100), 2).title).not.toMatch(/game zone/i);
    }
  });
});
