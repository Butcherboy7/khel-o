import { describe, expect, it } from 'vitest';
import { parsePaste, sameAs } from './smartPaste';

const get = (t: string) => Object.fromEntries(parsePaste(t).map((f) => [f.key, f.value]));

describe('parsePaste', () => {
  it('reads an owner WhatsApp message', () => {
    const r = get(`Hi! Respawn Gaming Lounge
Timings 11 am to 11 pm, Monday closed
Call 098480 12345, WhatsApp +91 90000 11111
insta @respawn.hyd
https://maps.app.goo.gl/AbCdEf123
Plot 12, Kompally, Hyderabad 500014`);
    expect(r.phone).toBe('98480 12345');
    expect(r.whatsapp).toBe('90000 11111');
    expect(r.instagram).toBe('respawn.hyd');
    expect(r.googleMapsUrl).toBe('https://maps.app.goo.gl/AbCdEf123');
    expect(r.openingTime).toBe('11:00');
    expect(r.closingTime).toBe('23:00');
    expect(r.weeklyOff).toBe('Monday');
    expect(r.pincode).toBe('500014');
  });

  it('takes the café name out of a long Google Maps link', () => {
    const r = get('https://www.google.com/maps/place/Level+Up+Arena/@17.4,78.4,17z');
    expect(r.name).toBe('Level Up Arena');
  });

  it('handles Instagram share links and skips post links', () => {
    expect(get('https://www.instagram.com/xqz.gaming/?igsh=abc').instagram).toBe('xqz.gaming');
    expect(get('https://www.instagram.com/p/Cxyz/').instagram).toBeUndefined();
  });

  it('does not read an email as Instagram', () => {
    expect(get('mail owner@gmail.com').instagram).toBeUndefined();
  });

  it('understands short hours and 24x7', () => {
    expect(get('open 10 - 2 am')).toMatchObject({ openingTime: '22:00', closingTime: '02:00' });
    expect(get('12 pm - 12 am')).toMatchObject({ openingTime: '12:00', closingTime: '00:00' });
    expect(get('we are open 24x7').open24h).toBe(true);
  });

  it('does not take phone digits as hours or pincode', () => {
    const r = get('98480-12345');
    expect(r.openingTime).toBeUndefined();
    expect(r.pincode).toBeUndefined();
    expect(r.phone).toBe('98480 12345');
  });

  it('reads a landline and a wa.me link', () => {
    const r = get('Landline 040 2345 6789 https://wa.me/919848012345');
    expect(r.phone).toBe('04023456789');
    expect(r.whatsapp).toBe('98480 12345');
  });

  it('sameAs ignores spaces and +91', () => {
    expect(sameAs('+91 98480 12345', { key: 'phone', label: '', value: '98480 12345', show: '' })).toBe(true);
    expect(sameAs('@Respawn', { key: 'instagram', label: '', value: 'respawn', show: '' })).toBe(true);
  });
});
