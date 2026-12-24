import { describe, expect, it } from 'vitest';
import { festiveGreetings, festiveHello, holidayDaysAhead, festivePhase, festiveSearch, festiveSendOffs, newYearNumber } from './festive';

const at = (utc: string) => new Date(utc); // India is 5:30 ahead

describe('festive dates, India time', () => {
  it('starts on 24 Dec and is gone on 4 Jan', () => {
    expect(festivePhase(at('2026-12-23T18:00:00Z'))).toBeNull();
    expect(festivePhase(at('2026-12-23T18:31:00Z'))).toBe('christmas');
    expect(festivePhase(at('2026-12-27T18:31:00Z'))).toBe('newyear');
    expect(festivePhase(at('2027-01-03T18:00:00Z'))).toBe('newyear');
    expect(festivePhase(at('2027-01-03T18:31:00Z'))).toBeNull();
  });
  it('names the right New Year, before, during and long after', () => {
    expect(newYearNumber(at('2026-12-31T12:00:00Z'))).toBe(2027);
    expect(newYearNumber(at('2027-01-01T12:00:00Z'))).toBe(2027);
    expect(newYearNumber(at('2027-01-05T12:00:00Z'))).toBe(2028);
  });
  it('says Happy New Year only once it is', () => {
    expect(festiveGreetings(at('2026-12-31T18:00:00Z')).join()).not.toContain('Happy New Year');
    expect(festiveGreetings(at('2026-12-31T18:31:00Z'))[0]).toBe('Happy New Year! 2027 loaded. Press start.');
  });
  it('says the right hello, and asks cafés only about holidays still to come', () => {
    expect(festiveHello(at('2026-12-24T06:00:00Z'))?.title).toBe('Merry Christmas!');
    expect(festiveHello(at('2026-12-30T06:00:00Z'))?.title).toBe('Happy holidays!');
    expect(festiveHello(at('2027-01-01T06:00:00Z'))?.title).toBe('Happy New Year 2027!');
    expect(festiveHello(at('2027-01-05T06:00:00Z'))).toBeNull();
    expect(holidayDaysAhead(at('2026-12-24T06:00:00Z'))).toEqual(['25 December', '31 December', '1 January']);
    expect(holidayDaysAhead(at('2026-12-27T06:00:00Z'))).toEqual(['31 December', '1 January']);
    expect(holidayDaysAhead(at('2027-01-02T06:00:00Z'))).toEqual([]);
  });
  it('leaves nothing behind afterwards', () => {
    const after = at('2027-01-10T12:00:00Z');
    expect([festiveGreetings(after), festiveSearch(after), festiveSendOffs(after)]).toEqual([[], [], null]);
  });
});
