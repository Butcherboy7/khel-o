import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { QUICK_QUESTIONS, QUIET_AFTER_ANSWER, nextQuick } from './quickAsk';

describe('nextQuick', () => {
  it('starts with the first question and never repeats one', () => {
    expect(nextQuick(null, 0)?.key).toBe('game');
    expect(nextQuick({ done: ['game'], at: 0 }, 1)?.key).toBe('squad');
    expect(nextQuick({ done: QUICK_QUESTIONS.map((q) => q.key), at: 0 }, 1)).toBeNull();
  });
  it('stays quiet until the wait is over', () => {
    const s = { done: ['game'], at: QUIET_AFTER_ANSWER };
    expect(nextQuick(s, QUIET_AFTER_ANSWER - 1)).toBeNull();
    expect(nextQuick(s, QUIET_AFTER_ANSWER)?.key).toBe('squad');
  });
  it('uses only answers the admin report can count', () => {
    const py = readFileSync('../backend/app/services/behaviour_report.py', 'utf8');
    for (const q of QUICK_QUESTIONS) for (const o of q.options) expect(py).toContain(`"${o.key}": "${o.label}"`);
  });
});
