import type { GamingKind, PriceUnit, PhotoSource, WsPhotoCategory } from '@/lib/api/acquisition';

/** Plain words an intern and a café owner both say. */
export const KIND_LABEL: Record<GamingKind, string> = {
  pc: 'Gaming PCs', ps5: 'PlayStation 5', ps5_slim: 'PS5 Slim', ps5_pro: 'PS5 Pro', ps4: 'PlayStation 4', ps4_pro: 'PS4 Pro',
  xbox_series_x: 'Xbox Series X', xbox_series_s: 'Xbox Series S', xbox_one: 'Xbox One', nintendo: 'Nintendo Switch', other_console: 'Other console',
};
export const GAMING_KINDS: { value: GamingKind; label: string; group: 'PC' | 'PlayStation' | 'Xbox' | 'Other' }[] = [
  { value: 'pc', label: 'Gaming PCs', group: 'PC' },
  { value: 'ps5', label: 'PlayStation 5', group: 'PlayStation' },
  { value: 'ps5_slim', label: 'PS5 Slim', group: 'PlayStation' },
  { value: 'ps5_pro', label: 'PS5 Pro', group: 'PlayStation' },
  { value: 'ps4', label: 'PlayStation 4', group: 'PlayStation' },
  { value: 'ps4_pro', label: 'PS4 Pro', group: 'PlayStation' },
  { value: 'xbox_series_x', label: 'Xbox Series X', group: 'Xbox' },
  { value: 'xbox_series_s', label: 'Xbox Series S', group: 'Xbox' },
  { value: 'xbox_one', label: 'Xbox One', group: 'Xbox' },
  { value: 'nintendo', label: 'Nintendo Switch', group: 'Other' },
  { value: 'other_console', label: 'Other console', group: 'Other' },
];
export const isPc = (k: GamingKind) => k === 'pc';

export const UNIT_LABEL: Record<PriceUnit, string> = {
  per_setup_hour: 'per PC / console, per hour', per_person_hour: 'per player, per hour', per_hour: 'per hour',
  per_session: 'per session', per_game: 'per game', per_person_session: 'per player, per session',
};
export const GAMING_UNITS: PriceUnit[] = ['per_setup_hour', 'per_person_hour', 'per_session'];
export const ACTIVITY_UNITS: PriceUnit[] = ['per_hour', 'per_person_hour', 'per_game', 'per_session', 'per_person_session'];

export const PHOTO_CATEGORIES: { value: WsPhotoCategory; label: string }[] = [
  { value: 'exterior', label: 'Outside / entrance' }, { value: 'interior', label: 'Inside / seating' }, { value: 'pc', label: 'Gaming PCs' },
  { value: 'playstation', label: 'PlayStation' }, { value: 'xbox', label: 'Xbox' }, { value: 'vr', label: 'VR' }, { value: 'racing', label: 'Racing sim' },
  { value: 'other_activity', label: 'Pool / snooker / other' }, { value: 'food', label: 'Food & drinks' }, { value: 'price_menu', label: 'Price menu (team only)' }, { value: 'other', label: 'Other' },
];
export const PHOTO_SOURCES: { value: PhotoSource; label: string; hint: string }[] = [
  { value: 'owner_provided', label: 'Owner sent it to us', hint: 'They shared it for us to use' },
  { value: 'owner_approved_public', label: 'Owner said we may use their Instagram/Google photo', hint: 'They said yes to using a photo that is already public' },
  { value: 'other_authorised', label: 'Another authorised source', hint: 'Someone allowed to give permission' },
  { value: 'permission_pending', label: 'Permission pending', hint: 'Saved, but not published until the owner says yes' },
];
export const SPEC_FIELDS_PC = [
  { key: 'gpu', label: 'Graphics card', placeholder: 'RTX 3060', options: ['GTX 1650', 'GTX 1660', 'RTX 3050', 'RTX 3060', 'RTX 4060', 'RTX 4070', 'RTX 4080', 'RTX 4090'] },
  { key: 'cpu', label: 'Processor', placeholder: 'Ryzen 5 5600', options: [] },
  { key: 'ram', label: 'Memory (RAM)', placeholder: '16 GB', options: ['8 GB', '16 GB', '32 GB', '64 GB'] },
  { key: 'monitor', label: 'Monitor', placeholder: '24" 144 Hz', options: [] },
  { key: 'storage', label: 'Storage', placeholder: '1 TB SSD', options: [] },
  { key: 'peripherals', label: 'Keyboard / mouse / headset', placeholder: 'Mechanical keyboard, mouse, headset', options: [] },
] as const;

// Light theme: tinted pill with dark text of the same hue, so every stage passes contrast on cream and white.
export const STAGE_TONE: Record<string, string> = {
  not_contacted: 'bg-border text-text-primary', research_done: 'bg-sky-100 text-sky-800', no_answer: 'bg-amber-100 text-amber-800',
  call_back: 'bg-amber-100 text-amber-800', contacted: 'bg-sky-100 text-sky-800', neutral: 'bg-border text-text-primary', info_pending: 'bg-primary/10 text-primary-dark',
  info_collected: 'bg-primary/10 text-primary-dark', awaiting_photos: 'bg-amber-100 text-amber-800', ready_for_review: 'bg-violet-100 text-violet-800',
  changes_requested: 'bg-red-100 text-red-800', published: 'bg-emerald-100 text-emerald-800', not_interested: 'bg-border text-text-secondary',
};

export const KIND_TEXT: Record<string, string> = {
  no_answer: 'No answer', busy: 'Line busy', switched_off: 'Switched off', wrong_number: 'Wrong number', call_back: 'Asked to call back',
  spoke_staff: 'Spoke to staff', spoke_owner: 'Spoke to the owner', interested: 'Interested', maybe: 'Neutral', not_interested: 'Not interested',
  info_collected: 'Details collected', whatsapp_sent: 'WhatsApp sent', ig_dm_sent: 'Instagram message sent', wa_requested: 'Owner asked for it on WhatsApp',
  note: 'Note', submitted: 'Sent for review', review: 'Review', stage_change: 'Stage changed',
};

export function fmtWhen(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86_400_000);
  const t = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  if (diff === 0) return `Today, ${t}`;
  if (diff === 1) return `Tomorrow, ${t}`;
  if (diff === -1) return `Yesterday, ${t}`;
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${t}`;
}
export function ago(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} hr ago`;
  return `${Math.round(mins / 1440)} d ago`;
}
export function newKey(): string { return Math.random().toString(36).slice(2, 10); }
