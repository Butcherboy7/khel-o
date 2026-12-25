import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CODE, eggQuiet, findSecret, foundSecrets, nextInCode, scrollDistance, SECRET_EVENT, type Push } from './secrets';

const run = (pushes: Push[]) => pushes.reduce(nextInCode, 0);

describe('secrets', () => {
  beforeEach(() => localStorage.clear());

  it('counts each secret once and says so once', () => {
    const heard = vi.fn();
    window.addEventListener(SECRET_EVENT, heard);
    expect(findSecret('logo')).toBe(true);
    expect(findSecret('logo')).toBe(false);
    expect(foundSecrets()).toEqual(['logo']);
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(SECRET_EVENT, heard);
  });

  it('survives junk in storage', () => {
    localStorage.setItem('khelo.secrets', '{oops');
    expect(foundSecrets()).toEqual([]);
    localStorage.setItem('khelo.secrets', '["nope","bottom"]');
    expect(foundSecrets()).toEqual(['bottom']);
  });

  it('accepts the code, forgives an extra up, and restarts on a wrong push', () => {
    expect(run(CODE)).toBe(CODE.length);
    expect(run(['up', ...CODE])).toBe(CODE.length);
    expect(run(['left', 'up', 'up', 'down', 'up'])).toBe(1);
    expect(run(['up', 'up', 'down', 'left'])).toBe(0);
  });

  it('turns pixels into a distance', () => {
    expect(scrollDistance(1600, true)).toBe('25 cm');
    expect(scrollDistance(12_600, true)).toBe('2.0 metres');
    expect(scrollDistance(0, true)).toBe('1 cm');
  });

  it('stays out of the way of paying and working', () => {
    ['/bookings/new', '/login', '/owner/counter', '/admin', '/intern', '/drops/gta6-xqz'].forEach((p) => expect(eggQuiet(p)).toBe(true));
    ['/', '/browse', '/bookings', '/drops', '/internships', '/cafe/xqz'].forEach((p) => expect(eggQuiet(p)).toBe(false));
  });
});
