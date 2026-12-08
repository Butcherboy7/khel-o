/** What this admin opens most, kept on this device only. Never throws: storage can be blocked. */
const KEY = 'khelo_admin_usage';

export const ADMIN_PLACES: { href: string; label: string; hint: string }[] = [
  { href: '/admin/gta6-requests', label: 'GTA 6 requests', hint: 'Who asked for a slot' },
  { href: '/admin/whatsapp', label: 'WhatsApp', hint: 'Message people back' },
  { href: '/admin/reviews', label: 'Reviews', hint: 'Ask, read, reply' },
  { href: '/admin/support', label: 'Support', hint: 'Open tickets' },
  { href: '/admin/inbox', label: 'Inbox', hint: 'Everything waiting' },
  { href: '/admin/bookings', label: 'Bookings', hint: 'Today and upcoming' },
  { href: '/admin/launch-list', label: 'GTA 6 list', hint: 'The waiting list' },
  { href: '/admin/lead-desk', label: 'Outreach', hint: 'Cafés to call' },
];

function read(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, number>; } catch { return {}; }
}

export function recordAdminVisit(pathname: string): void {
  const hit = ADMIN_PLACES.find((p) => pathname === p.href || pathname.startsWith(`${p.href}/`));
  if (!hit) return;
  const c = read();
  c[hit.href] = (c[hit.href] ?? 0) + 1;
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* ignore */ }
}

/** The places opened most; the usual ones (GTA 6 requests, WhatsApp, Reviews, Support) fill any gaps. */
export function topAdminPlaces(n = 4): typeof ADMIN_PLACES {
  const c = read();
  return [...ADMIN_PLACES]
    .map((p, idx) => ({ p, idx, n: c[p.href] ?? 0 }))
    .sort((a, b) => b.n - a.n || a.idx - b.idx)
    .slice(0, n)
    .map((x) => x.p);
}
