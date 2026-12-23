import { describe, expect, it } from 'vitest';
import { deviceKind, isOpenAt } from './cityFacts';

describe('deviceKind', () => {
  it('reads what the machine is, not just its platform', () => {
    expect(deviceKind('PlayStation 5 Pro', 'playstation')).toBe('PS5');
    expect(deviceKind('PS4 PRO', 'playstation')).toBe('PS4');
    expect(deviceKind('RTX 5060 Ti PC', 'pc')).toBe('PC');
    expect(deviceKind('F1 Sim Racing', 'pc')).toBe('Racing simulator');
    expect(deviceKind('VR Simulator', null)).toBe('VR');
    expect(deviceKind('French Snooker Table', null)).toBe('Snooker & pool');
  });
});

describe('isOpenAt', () => {
  const at = (utc: string) => new Date(`2026-12-24T${utc}:00Z`); // IST is +5:30
  it('handles normal, past-midnight and 24-hour cafés', () => {
    expect(isOpenAt('10:00:00', '22:00:00', at('06:00'))).toBe(true); // 11:30 IST
    expect(isOpenAt('10:00:00', '22:00:00', at('17:00'))).toBe(false); // 22:30 IST
    expect(isOpenAt('10:00:00', '03:00:00', at('20:00'))).toBe(true); // 01:30 IST
    expect(isOpenAt('00:00:00', '23:59:00', at('20:00'))).toBe(true);
    expect(isOpenAt(null, '22:00:00')).toBeNull();
  });
});
