import { describe, expect, it } from 'vitest';
import { bookableFaq } from './cafeFaq';

const cafe = (over = {}): any => ({
  name: 'SAGE MODE the gaming arena ', city: 'Hyderabad', addressLine1: 'Sri Rama complex', addressLine2: 'Chikadpally metro pillar num b 1126',
  openingTime: '09:00:00', closingTime: '23:00:00', googleMapsUrl: 'https://maps.app.goo.gl/x',
  tiers: [
    { name: 'PlayStation 4 Pro', platform: 'playstation', pricePerHour: 190, isActive: true, runsGta6: false },
    { name: 'PlayStation 5 Slim', platform: 'playstation', pricePerHour: 120, isActive: true, runsGta6: true },
  ],
  ...over,
});
const text = (c: any) => bookableFaq(c, []).map((q) => `${q.question} ${q.answer}`).join('\n');

describe('bookableFaq', () => {
  it('answers price, GTA 6, timings and place from the live listing', () => {
    const t = text(cafe());
    expect(t).toContain('PlayStation 5 Slim ₹119 and PlayStation 4 Pro ₹189');
    expect(t).toContain('Yes, on the PlayStation 5 Slim.');
    expect(t).toContain('open 9:00 AM to 11:00 PM');
    expect(t).toContain('in Chikkadpally, Hyderabad');
    expect(t).not.toMatch(/arena\s{2}/);
  });
  it('does not say the area twice', () => {
    expect(text(cafe({ addressLine1: 'Third Floor, Lumbini Avenue, Gachibowli, 500032', addressLine2: 'Gachibowli' }))).toContain('500032. Tap');
  });
  it('leaves out what the café has not told us, and never promises GTA 6 without a console that runs it', () => {
    const t = text(cafe({ openingTime: null, closingTime: null, tiers: [{ name: 'RTX 4060', platform: 'pc', pricePerHour: 150, isActive: true, runsGta6: false }] }));
    expect(t).not.toContain('GTA 6');
    expect(t).not.toContain('timings');
    expect(text(cafe({ tiers: [] }))).not.toContain('cost per hour');
    expect(text(cafe({ openingTime: '00:00:00', closingTime: '23:59:00' }))).toContain('open 24 hours, every day');
  });
});
