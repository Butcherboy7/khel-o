/**
 * Reads whatever an intern pastes (an owner's WhatsApp message, a Google Maps share, an Instagram link)
 * and finds the café details in it, so nothing has to be typed twice.
 * Deliberately cautious: it only suggests; the intern ticks what to fill.
 */
import type { ProfileDraft } from '@/lib/api/acquisition';

export type FoundKey = 'name' | 'googleMapsUrl' | 'instagram' | 'phone' | 'whatsapp' | 'website' | 'openingTime' | 'closingTime' | 'open24h' | 'pincode' | 'weeklyOff';
export interface Found { key: FoundKey; label: string; value: string | boolean; show: string }

const LABEL: Record<FoundKey, string> = {
  name: 'Café name', googleMapsUrl: 'Google Maps link', instagram: 'Instagram', phone: 'Phone', whatsapp: 'WhatsApp',
  website: 'Website', openingTime: 'Opens at', closingTime: 'Closes at', open24h: 'Open 24 hours', pincode: 'Pincode', weeklyOff: 'Weekly off',
};

const MAPS = /\bhttps?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)[^\s<>"']*/i;
const IG_URL = /\b(?:https?:\/\/)?(?:www\.)?instagram\.com\/([A-Za-z0-9._]{1,30})/i;
const IG_AT = /(?:^|[\s(:,])@([A-Za-z0-9._]{2,30})\b(?!\.[a-z]{2,}\b)/;
const WA_ME = /\bhttps?:\/\/(?:wa\.me|api\.whatsapp\.com\/send\?phone=)\/?(\d{10,13})/i;
const URL_RE = /\bhttps?:\/\/[^\s<>"']+|\bwww\.[^\s<>"']+/gi;
const IG_RESERVED = new Set(['p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'tv']);
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const pad = (n: number) => String(n).padStart(2, '0');
function to24(h: number, m: number, ap: string | undefined): string | null {
  if (m > 59) return null;
  if (ap) {
    const a = ap.toLowerCase().replace(/\./g, '');
    if (h < 1 || h > 12) return null;
    if (a.startsWith('a')) h = h === 12 ? 0 : h; else h = h === 12 ? 12 : h + 12;
  } else if (h > 23) return null;
  return `${pad(h)}:${pad(m)}`;
}
export function show12(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'pm' : 'am';
  const hh = h % 12 || 12;
  return m ? `${hh}:${pad(m)} ${ap}` : `${hh} ${ap}`;
}

/** Indian phone numbers in free text, as typed (spaces kept out). */
function phones(text: string): { num: string; wa: boolean }[] {
  const out: { num: string; wa: boolean }[] = [];
  const re = /(?:\+?91[\s-]?|0)?[6-9]\d{2}[\s-]?\d{2}[\s-]?\d{5}\b|(?:\+?91[\s-]?|\b0)\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g;
  for (const line of text.split(/\n/)) {
    for (const m of Array.from(line.matchAll(re))) {
      // "WhatsApp" just before this number (not anywhere on the line) marks it as the WhatsApp one.
      const wa = /whats\s?app|\bwa\b/i.test(line.slice(Math.max(0, (m.index ?? 0) - 16), m.index));
      let d = m[0].replace(/\D/g, '');
      if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
      if (d.length === 11 && d.startsWith('0') && /^[6-9]/.test(d.slice(1))) d = d.slice(1);
      if (!(d.length === 10 || (d.length === 11 && d.startsWith('0')))) continue;
      const num = d.length === 10 && /^[6-9]/.test(d) ? `${d.slice(0, 5)} ${d.slice(5)}` : d.startsWith('0') ? d : `0${d}`;
      if (!out.some((o) => o.num === num)) out.push({ num, wa });
    }
  }
  return out;
}

export function parsePaste(raw: string): Found[] {
  const text = raw.replace(/ /g, ' ').trim();
  if (!text) return [];
  const f: Partial<Record<FoundKey, string | boolean>> = {};

  const maps = text.match(MAPS)?.[0]?.replace(/[).,]+$/, '');
  if (maps) {
    f.googleMapsUrl = maps;
    const place = maps.match(/\/maps\/place\/([^/@?]+)/)?.[1];
    if (place) { try { f.name = decodeURIComponent(place.replace(/\+/g, ' ')).trim(); } catch { /* bad escape */ } }
  }
  // "@handle" counts only when the @ starts a word, so emails (abc@gmail.com) are skipped.
  const ig = text.match(IG_URL)?.[1] ?? text.match(IG_AT)?.[1];
  if (ig && !IG_RESERVED.has(ig.toLowerCase())) f.instagram = ig.replace(/\.+$/, '').toLowerCase();

  const waMe = text.match(WA_ME)?.[1];
  // Numbers: strip links first so digits inside URLs aren't read as phones.
  const plain = text.replace(URL_RE, ' ');
  const ph = phones(plain);
  if (waMe) { const d = waMe.replace(/^91(?=\d{10}$)/, ''); f.whatsapp = d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : d; }
  const forWa = ph.find((p) => p.wa);
  const forPhone = ph.find((p) => !p.wa) ?? (ph.length && !forWa ? ph[0] : undefined);
  if (forPhone) f.phone = forPhone.num;
  if (forWa && !f.whatsapp) f.whatsapp = forWa.num;
  if (f.phone === f.whatsapp) delete f.whatsapp;

  const site = (text.match(URL_RE) ?? []).map((u) => u.replace(/[).,]+$/, '')).find((u) => !/google\.|goo\.gl|instagram\.com|wa\.me|whatsapp\.com|youtu|facebook\.com|zomato|swiggy/i.test(u));
  if (site) f.website = site.startsWith('http') ? site : `https://${site}`;

  // Phone digits out of the way before reading times and pincodes.
  const noPhones = plain.replace(/(?:\+?91[\s-]?|0)?\d[\d\s-]{8,}\d/g, ' ');
  if (/\b24\s*(?:x|\/|\*)\s*7\b|\b24\s*hours?\b|\b24\s*hrs?\b|round the clock|open all (?:day|night)/i.test(noPhones)) f.open24h = true;
  else {
    const hm = noPhones.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:-|–|—|to|till|until|se)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/i);
    if (hm) {
      const [oh, om, ch, cm] = [Number(hm[1]), Number(hm[2] ?? 0), Number(hm[4]), Number(hm[5] ?? 0)];
      const flip = (ap: string) => (/^a/i.test(ap) ? 'pm' : 'am');
      const h12 = (h: number) => (h === 12 ? 0 : h);
      let o: string | null = null; let c: string | null = null;
      if (hm[3] && hm[6]) { o = to24(oh, om, hm[3]); c = to24(ch, cm, hm[6]); }
      // "11 - 11 pm" = 11 am to 11 pm; "10 - 2 am" = 10 pm to 2 am.
      else if (hm[6]) { o = to24(oh, om, h12(oh) < h12(ch) ? hm[6] : flip(hm[6])); c = to24(ch, cm, hm[6]); }
      else if (hm[3]) { o = to24(oh, om, hm[3]); c = to24(ch, cm, h12(ch) > h12(oh) ? hm[3] : flip(hm[3])); }
      // No am/pm at all: only trust a 24-hour clock written with minutes ("10:00 - 23:00").
      else if (hm[2] && hm[5]) { o = to24(oh, om, undefined); c = to24(ch, cm, undefined); }
      if (o && c && o !== c) { f.openingTime = o; f.closingTime = c; }
    }
  }

  const pin = noPhones.match(/\b[1-9]\d{2}\s?\d{3}\b/)?.[0];
  if (pin) f.pincode = pin.replace(/\s/g, '');

  const low = plain.toLowerCase();
  const day = DAYS.find((d) => new RegExp(`\\b(?:${d}|${d.slice(0, 3)})\\b[^\\n.]{0,12}\\b(?:holiday|closed|off|leave|band)|\\b(?:closed|holiday|off)\\b[^\\n.]{0,12}\\b(?:${d}|${d.slice(0, 3)})\\b`).test(low));
  if (day) f.weeklyOff = day[0].toUpperCase() + day.slice(1);

  const order: FoundKey[] = ['name', 'phone', 'whatsapp', 'instagram', 'googleMapsUrl', 'website', 'open24h', 'openingTime', 'closingTime', 'weeklyOff', 'pincode'];
  return order.filter((k) => f[k] !== undefined && f[k] !== '').map((k) => {
    const v = f[k]!;
    const s = k === 'open24h' ? 'Yes' : k === 'openingTime' || k === 'closingTime' ? show12(v as string) : k === 'instagram' ? `@${v}` : String(v);
    return { key: k, label: LABEL[k], value: v, show: s };
  });
}

/**
 * Values KHEL-O puts in by itself (a Maps *search* link made from the name, a 000000 pincode, a 0000 phone)
 * are not real answers: a pasted value should replace them without asking.
 */
export function isFiller(key: string, v: unknown): boolean {
  if (v === undefined || v === null || v === '' || v === false) return true;
  const s = String(v);
  if (key === 'googleMapsUrl') return /\/maps\/search\//.test(s);
  if (key === 'pincode' || key === 'phone' || key === 'whatsapp') return /^[+0\s-]*$/.test(s) || /^\+?91?0+$/.test(s.replace(/\D/g, ''));
  return false;
}

/** For the box offers: a WhatsApp number also fills an empty phone box. */
export function withPhoneFromWhatsapp(found: Found[], profile: Record<string, unknown>): Found[] {
  const wa = found.find((x) => x.key === 'whatsapp');
  if (!wa || found.some((x) => x.key === 'phone') || !isFiller('phone', profile.phone)) return found;
  return [{ ...wa, key: 'phone', label: LABEL.phone }, ...found];
}

/** True when the box already holds the same thing (ignoring spaces, case, a leading 0/+91). */
export function sameAs(cur: unknown, f: Found): boolean {
  if (cur === undefined || cur === null || cur === '') return false;
  if (typeof f.value === 'boolean') return cur === f.value;
  const norm = (x: string) => x.toLowerCase().replace(/^@/, '').replace(/[\s-]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, '');
  return norm(String(cur)) === norm(String(f.value));
}

export function toPatch(items: Found[]): Partial<ProfileDraft> {
  const p: Record<string, unknown> = {};
  for (const i of items) p[i.key] = i.value;
  if (p.openingTime || p.closingTime) p.open24h = false;
  return p as Partial<ProfileDraft>;
}
