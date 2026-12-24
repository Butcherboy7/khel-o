import { describe, expect, it } from 'vitest';
import { openedText } from './LinkOpened';

const base = { sentAt: null, firstAt: null, lastAt: null, count: 0, askedAt: null, askSeenAt: null, askKnown: false };
const now = new Date().toISOString();

describe('openedText', () => {
  it('says nothing when nothing was sent', () => expect(openedText(base)).toBeNull());
  it('sent, not opened', () => expect(openedText({ ...base, sentAt: now })).toMatchObject({ seen: false }));
  it('counts visits', () => expect(openedText({ ...base, sentAt: now, lastAt: now, count: 3 })?.text).toContain('3 times'));
  it('an earlier visit does not count as seeing a new request', () => expect(openedText({ ...base, lastAt: now, count: 2, askedAt: now, askKnown: true })).toMatchObject({ seen: false }));
  it('stays quiet about a request from before we kept count', () => expect(openedText({ ...base, lastAt: now, askedAt: now })).toBeNull());
});
