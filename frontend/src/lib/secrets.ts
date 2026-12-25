/**
 * The hidden bits of KHEL-O. Six small things for people who scroll to the very end, poke at the logo or read every
 * page. Remembered on this phone only. No prizes are promised anywhere: finding them is the fun.
 */
export type SecretId = 'bottom' | 'cheat' | 'logo' | 'stalker' | 'lost' | 'night';

export const SECRETS: { id: SecretId; name: string; found: string; hint: string }[] = [
  { id: 'bottom', name: 'The very bottom', found: 'You scrolled until there was nothing left.', hint: 'Most people never scroll this far.' },
  { id: 'cheat', name: 'The old code', found: 'Up, up, down, down, left, right, left, right.', hint: 'The stick at the bottom remembers a famous code.' },
  { id: 'logo', name: 'Dizzy logo', found: 'You would not leave it alone.', hint: 'Be really annoying to the logo.' },
  { id: 'stalker', name: 'The full tour', found: 'You opened ten different pages in one visit.', hint: 'Look around. Then look around more.' },
  { id: 'lost', name: 'Lost and found', found: 'You got lost and kept the ball up anyway.', hint: 'Open a page that does not exist. Stay a while.' },
  { id: 'night', name: 'Night owl', found: 'You were here when you should have been asleep.', hint: 'Come back after 1 AM.' },
];

const KEY = 'khelo.secrets';
export const SECRET_EVENT = 'khelo:secret';
export const OPEN_SECRETS_EVENT = 'khelo:secrets-open';

export function foundSecrets(): SecretId[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? SECRETS.filter((s) => raw.includes(s.id)).map((s) => s.id) : [];
  } catch {
    return [];
  }
}

/** True the first time only. */
export function findSecret(id: SecretId): boolean {
  const have = foundSecrets();
  if (have.includes(id)) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify([...have, id]));
  } catch {
    return false; // Private window: nothing can be remembered, so do not announce it again and again.
  }
  window.dispatchEvent(new CustomEvent(SECRET_EVENT, { detail: id }));
  return true;
}

export type Push = 'up' | 'down' | 'left' | 'right';
export const CODE: Push[] = ['up', 'up', 'down', 'down', 'left', 'right', 'left', 'right'];

/** How far into the code we are after this push. A wrong push starts again, and an extra "up" still counts as two. */
export function nextInCode(at: number, push: Push): number {
  if (push === CODE[at]) return at + 1;
  if (push !== 'up') return 0;
  return at === 2 ? 2 : 1;
}

/** Scrolled pixels as a real distance on the glass: about 160 to an inch on a phone, 96 on a computer. */
export function scrollDistance(px: number, touch: boolean): string {
  const cm = (px / (touch ? 160 : 96)) * 2.54;
  if (cm < 100) return `${Math.max(1, Math.round(cm))} cm`;
  return `${(cm / 100).toFixed(1)} metres`;
}

/** Working screens (paying, signing in, running a café) are never the place for a joke. */
export function eggQuiet(path: string): boolean {
  return /^\/(bookings\/new|login|register|forgot-password|reset-password|accept-invitation|owner|admin|intern(\/|$)|details|list-your-cafe|delete-account|drops\/|pay|debug)/.test(path);
}
