import { describe, expect, it } from 'vitest';
import type { OwnerJob } from '@/lib/api/acquisition';
import { askLabel, popupQueue, seenKey, shortLine, whereTheyAre } from './ownerGaps';

const job = (o: Partial<OwnerJob>): OwnerJob => ({ id: 'a', cafeId: 'a', group: 'check', name: 'X', area: null, city: null, since: null, state: 'sent_gaps', need: ['Opening hours', 'Photos', 'Area'],
  done: [], extra: [], rows: [], due: true, priority: null, callNow: false, saidYes: false, sentAt: null, ownerName: null, phone: null, alertsOn: false, messagedAt: null, messagedBy: null, ...o });

describe('owner gaps', () => {
  it('names the missing things in a list line', () => {
    expect(shortLine(job({}))).toBe('Missing: Opening hours, Photos and 1 more');
    expect(shortLine(job({ state: 'press_send', need: [] }))).toMatch(/didn’t press Send/);
    expect(whereTheyAre(job({ need: ['Photos'] }))).toBe('They sent the form, but 1 thing is missing.');
  });
  it('says ask the first time and remind after', () => {
    expect(askLabel(job({}))).toBe('Ask on WhatsApp');
    expect(askLabel(job({ state: 'fix', messagedAt: '2026-12-24T10:00:00Z' }))).toBe('Remind on WhatsApp');
    expect(askLabel(job({ state: 'send_form' }))).toBe('Send the form');
  });
  it('pops up for something new, not for what she already saw today', () => {
    const a = job({}), b = job({ id: 'b', due: false });
    expect(popupQueue([a, b], []).map((j) => j.id)).toEqual(['a']);
    expect(popupQueue([a, b], [seenKey(a)])).toEqual([]);
    expect(popupQueue([job({ need: ['Photos'] })], [seenKey(a)])).toHaveLength(1);
    expect(popupQueue([b], [])).toEqual([]);
  });
});
