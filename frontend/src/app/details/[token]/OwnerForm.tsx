'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import {
  AirVent, Armchair, Camera, Car, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, CircleParking, Clipboard, Clock, CupSoda, DoorClosed, ExternalLink, Eye, Gamepad2, Glasses, ReceiptText, Store, Toilet, Trophy, Wifi,
  ImagePlus, Info, Shapes, Tag, Loader2, LocateFixed, MapPin, Minus, Monitor, Phone, Plus, Search, Smartphone, Trash2, X, BellRing, Copy, Hourglass,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { getCafe, listCafes } from '@/lib/api/cafes';
import { customerPrice } from '@/lib/format';
import { forgetOwnerForm, readOwnerForm, rememberOwnerForm } from '@/lib/ownerFormReturn';
import { useQueryClient } from '@tanstack/react-query';
import { MY_APPLICATION, plainAsk } from '@/hooks/useMyApplication';
import { whatsappHref } from '@/constants/contact';
import type { CafeListItem, HardwareTier } from '@/types';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { useAuthStore } from '@/store/authStore';
import { enablePush, resolvePushState } from '@/lib/alerts/subscribe';
import { canPromptInstall, detectPlatform, isInstalled, promptInstall, subscribeInstall } from '@/lib/pwa/install';
import { cn } from '@/lib/cn';
import { BowlingIcon, PlayStationIcon, PoolIcon, SnookerIcon, XboxIcon } from '@/components/icons/PlatformIcons';
import { AirHockeyIcon, CarromIcon, FoosballIcon, TableTennisIcon } from '@/components/icons/ActivityIcons';
import { shrink } from '@/components/acquisition/PhotosForm';
import type { ApiError } from '@/lib/api/errors';
import {
  claimCafe, getOwnerForm, locateForForm, saveOwnerForm, setOwnerDevice, submitOwnerForm, uploadOwnerPhoto,
  type FixNote, type OwnerAnswers, type OwnerGamePrice, type TimePrices, type OwnerFormData, type OwnerItem, type OwnerKind, type PlayerMode, type Special,
} from '@/lib/api/ownerForm';
import { useSheetHabits } from '@/hooks/useDismiss';

// ------------------------------------------------------------------ words
const GAMING: { kind: OwnerKind; label: string; hint: string }[] = [
  { kind: 'pc', label: 'Gaming PCs', hint: 'Computers for games' },
  { kind: 'ps5', label: 'PS5', hint: 'PlayStation 5 / Slim / Pro' },
  { kind: 'ps4', label: 'PS4', hint: 'PlayStation 4 / Pro' },
  { kind: 'xbox', label: 'Xbox', hint: 'Any Xbox' },
  { kind: 'switch', label: 'Nintendo Switch', hint: '' },
  { kind: 'other_console', label: 'Other console', hint: '' },
];
const EXTRA: { kind: OwnerKind; label: string }[] = [
  { kind: 'vr', label: 'VR' }, { kind: 'racing', label: 'Racing simulator' }, { kind: 'snooker', label: 'Snooker' },
  { kind: 'pool', label: 'Pool' }, { kind: 'foosball', label: 'Foosball' }, { kind: 'air_hockey', label: 'Air hockey' },
  { kind: 'table_tennis', label: 'Table tennis' }, { kind: 'carrom', label: 'Carrom' }, { kind: 'bowling', label: 'Bowling' },
];
// Everything, in one order; 'custom' is whatever the owner typed themselves.
const ALL: { kind: OwnerKind; label: string }[] = [...GAMING, ...EXTRA, { kind: 'custom', label: 'Something else' }];
// Short names for the small tiles on screen 1 (the full name is everywhere else).
const SHORT: Partial<Record<OwnerKind, string>> = { pc: 'PCs', switch: 'Switch', other_console: 'Other console', racing: 'Racing sim', air_hockey: 'Air hockey', table_tennis: 'Table tennis' };
const LABEL: Record<string, string> = Object.fromEntries(ALL.map((x) => [x.kind, x.label]));
const CONSOLE = new Set<OwnerKind>(['ps5', 'ps4', 'xbox', 'switch', 'other_console']);
// Booked whole, by the hour: the price never depends on how many people play.
const TABLES = new Set<OwnerKind>(['snooker', 'pool', 'foosball', 'air_hockey', 'table_tennis', 'carrom']);
const ASK_SEATS = new Set<OwnerKind>(['snooker', 'pool', 'bowling']);
// One lane fits about six person-games in an hour (roughly ten minutes a person), so ₹200 a game is about ₹1,200 a lane-hour.
const GAMES_PER_LANE_HOUR = 6;
const ICON: Record<OwnerKind, ComponentType<{ className?: string }>> = {
  pc: Monitor, ps5: PlayStationIcon, ps4: PlayStationIcon, xbox: XboxIcon, switch: Gamepad2, other_console: Gamepad2, vr: Glasses, racing: Car,
  snooker: SnookerIcon, pool: PoolIcon, foosball: FoosballIcon, air_hockey: AirHockeyIcon, table_tennis: TableTennisIcon, carrom: CarromIcon, bowling: BowlingIcon, custom: Shapes,
};
// Real console photos (credits: public/consoles/CREDITS.md) and our own drawings: quicker to recognise than an outline icon.
const PICTURE: Partial<Record<OwnerKind, string>> = {
  ps5: '/setups/ps5.webp', ps4: '/consoles/ps4.webp', xbox: '/setups/xbox.webp', switch: '/consoles/switch.webp',
  ...Object.fromEntries((['pc', 'vr', 'racing', 'snooker', 'pool', 'foosball', 'air_hockey', 'table_tennis', 'carrom', 'bowling'] as const).map((k) => [k, `/setups/${k}.webp`])),
};
function Pic({ kind, className }: { kind: OwnerKind; className: string }) {
  const Icon = ICON[kind];
  // eslint-disable-next-line @next/next/no-img-element
  return PICTURE[kind] ? <img src={PICTURE[kind]} alt="" className={cn('shrink-0 object-contain', (kind === 'ps5' || kind === 'xbox') && 'mix-blend-multiply', className)} /> : <Icon className={cn('shrink-0 text-text-primary', className)} aria-hidden />;
}
// Quick prices sized to what each thing really costs in Indian cafés.
const priceChips = (k: OwnerKind) => (k === 'pc' ? [50, 60, 70, 80, 100, 120, 150, 200]
  : CONSOLE.has(k) ? [80, 100, 120, 150, 200, 250, 300] : k === 'bowling' ? [600, 800, 1000, 1200, 1500, 2000] : k === 'vr' || k === 'racing' ? [100, 150, 200, 250, 300, 400] : [50, 100, 150, 200, 250, 300]);
// The "type" of a thing, so two kinds of the same thing can have their own price (XQZ: sofa recliner PS5 ₹300, bean bag PS5 ₹200).
const TYPES: Partial<Record<OwnerKind, string[]>> = {
  pc: ['Normal PCs', 'Pro PCs', 'Streaming PCs', 'Private room'],
  ps5: ['Bean bag', 'Sofa / recliner', 'Private room', 'Normal seats'], ps4: ['Bean bag', 'Sofa / recliner', 'Private room'],
  xbox: ['Bean bag', 'Sofa / recliner', 'Private room'], switch: ['Bean bag', 'Sofa / recliner'],
  pool: ['American pool', 'English pool', 'French (carom)', 'Billiards'], snooker: ['Full size', 'Mini table', 'English snooker', 'French billiards'],
  vr: ['VR headset', 'Free-roam VR'], racing: ['Racing seat', 'Motion rig'],
};
// The exact console. Gamers choose by it, and it decides which games run (GTA 6 needs a PS5 or an Xbox Series).
const MODELS: Partial<Record<OwnerKind, [string, string][]>> = {
  ps5: [['ps5_slim', 'PS5 Slim (with disc)'], ['ps5_slim_digital', 'PS5 Slim Digital (no disc)'], ['ps5_pro', 'PS5 Pro'], ['ps5_disc', 'PS5, first model (with disc)'], ['ps5_digital', 'PS5 Digital, first model (no disc)']],
  ps4: [['ps4', 'PS4'], ['ps4_slim', 'PS4 Slim'], ['ps4_pro', 'PS4 Pro']],
  xbox: [['series_x', 'Xbox Series X'], ['series_s', 'Xbox Series S'], ['one_x', 'Xbox One X'], ['one_s', 'Xbox One S']],
  switch: [['switch', 'Nintendo Switch'], ['switch_oled', 'Switch OLED'], ['switch_lite', 'Switch Lite'], ['switch_2', 'Switch 2']],
};
const modelWord = (i: OwnerItem) => MODELS[i.kind]?.find(([k]) => k === i.model)?.[1].replace(/ \(.*\)|, first model/g, '') ?? '';
// Every card a café is likely to have; typing "3060" or "rtx" narrows it.
const GPUS = ['GTX 1050 Ti', 'GTX 1060', 'GTX 1650', 'GTX 1660', 'GTX 1660 Super', 'GTX 1660 Ti', 'RTX 2060', 'RTX 2060 Super', 'RTX 2070', 'RTX 2070 Super', 'RTX 2080',
  'RTX 3050', 'RTX 3060', 'RTX 3060 Ti', 'RTX 3070', 'RTX 3070 Ti', 'RTX 3080', 'RTX 3090', 'RTX 4060', 'RTX 4060 Ti', 'RTX 4070', 'RTX 4070 Super', 'RTX 4070 Ti',
  'RTX 4070 Ti Super', 'RTX 4080', 'RTX 4080 Super', 'RTX 4090', 'RTX 5060', 'RTX 5060 Ti', 'RTX 5070', 'RTX 5070 Ti', 'RTX 5080', 'RTX 5090',
  'RX 570', 'RX 580', 'RX 6500 XT', 'RX 6600', 'RX 6650 XT', 'RX 6700 XT', 'RX 6750 XT', 'RX 6800', 'RX 7600', 'RX 7700 XT', 'RX 7800 XT', 'RX 7900 XT', 'RX 7900 XTX', 'RX 9060 XT', 'RX 9070 XT',
  'Intel Arc A750', 'Intel Arc A770', 'Intel Arc B580'];
const POPULAR_GPUS = ['GTX 1650', 'RTX 3050', 'RTX 3060', 'RTX 4060', 'RTX 4070', 'RTX 4090'];
// The common café screens first; the rest are a swipe away.
const HZ = [144, 165, 180, 240, 60, 75, 100, 120, 280, 360, 500];
const AMENITIES: [string, string][] = [['Air Conditioning', 'AC'], ['High-Speed Wi-Fi', 'Wi-Fi'], ['Snacks & Beverages', 'Snacks & drinks'], ['Parking', 'Parking'],
  ['Restrooms', 'Washroom'], ['Ergonomic Chairs', 'Gaming chairs'], ['Private Booths', 'Private room'], ['Tournament Area', 'Events']];
const AMENITY_ICON: Record<string, ComponentType<{ className?: string }>> = {
  'Air Conditioning': AirVent, 'High-Speed Wi-Fi': Wifi, 'Snacks & Beverages': CupSoda, Parking: CircleParking,
  Restrooms: Toilet, 'Ergonomic Chairs': Armchair, 'Private Booths': DoorClosed, 'Tournament Area': Trophy,
};
const MAPS_HOSTS = ['google.com/maps', 'maps.app.goo.gl', 'goo.gl/maps', 'maps.google.com', 'google.co.in/maps', 'g.co/kgs', 'share.google'];
const isMaps = (v: string) => MAPS_HOSTS.some((h) => v.toLowerCase().includes(h));
const PC_GAMES = ['Valorant', 'CS2', 'GTA V', 'Fortnite', 'PUBG PC', 'Apex Legends', 'Call of Duty', 'Dota 2', 'Minecraft', 'Roblox'];
// On PS5 and Xbox Series only, so it is offered (first) when the café has one.
const GTA6 = 'GTA 6';
const CONSOLE_GAMES = ['EA FC 25', 'GTA V', 'Tekken 8', 'Call of Duty', 'Fortnite', 'Mortal Kombat 1', 'WWE 2K', 'Spider-Man 2', 'NBA 2K', 'Gran Turismo 7'];
const DAYS = ['none', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SLOT_ICON: Record<string, ComponentType<{ className?: string }>> = { price_menu: ReceiptText, exterior: Store, interior: Armchair, pc: Monitor, playstation: Gamepad2, xbox: Gamepad2, racing: Car, vr: Glasses };
/** A photo box only shows for what the café has. */
const PHOTO_FOR: Record<string, OwnerKind[]> = { pc: ['pc'], playstation: ['ps5', 'ps4'], xbox: ['xbox'], racing: ['racing'], vr: ['vr'] };
const RUNS_ON: [OwnerKind, string][] = [['ps5', 'PS5'], ['ps4', 'PS4'], ['xbox', 'Xbox'], ['pc', 'PC']];
const PHOTO_SLOTS = [
  { cat: 'price_menu', label: 'Price menu', tip: 'Your rate card or price board. Only our team sees it.' },
  { cat: 'exterior', label: 'Outside / name board', tip: 'So gamers can find you' },
  { cat: 'interior', label: 'Inside the café', tip: 'Seating, lights, the room' },
  { cat: 'pc', label: 'PC setups', tip: 'A row of PCs, one close-up' },
  { cat: 'playstation', label: 'PS5 / PS4', tip: 'TV + console + seats' },
  { cat: 'xbox', label: 'Xbox', tip: 'TV + console + seats' },
  { cat: 'racing', label: 'Racing simulator', tip: 'The seat, wheel and screen' },
  { cat: 'vr', label: 'VR', tip: 'The headset and the play area' },
  { cat: 'other_activity', label: 'Anything else', tip: 'Bowling, pool, food…' },
];
// From what KHEL-O cafés really do: happy hours, weekend prices, 3 hr / full-day packages, 15-30 min games, group deals, passes.
const SPECIALS: { key: Special; label: string; eg: string }[] = [
  { key: 'happy', label: 'Happy hours', eg: 'Cheaper at quiet times, e.g. weekdays 11 AM – 4 PM' },
  { key: 'weekend', label: 'Different weekend price', eg: 'e.g. ₹20 more on Sat–Sun' },
  { key: 'group', label: 'Group or friends deal', eg: 'e.g. 4 friends, 2 hours ₹600' },
  { key: 'membership', label: 'Membership or monthly pass', eg: 'e.g. ₹1,500 for 20 hours, student offer' },
];
// Lengths a café may sell besides the hour. A full day is kept apart, because its hours differ by café.
const PACK_HOURS = [2, 3, 5];
const OFFERS = 'offers';
const NO_TP: TimePrices = { on: false, weekendDifferent: false, slots: [], prices: {} };
const SLOT_DEFAULTS = [{ start: '10:00', end: '16:00' }, { start: '16:00', end: '23:00' }, { start: '23:00', end: '02:00' }];
const GPU_BRANDS = ['NVIDIA', 'AMD', 'Intel'] as const;
const brandOf = (g: string) => (/^(GTX|RTX)/.test(g) ? 'NVIDIA' : /^RX/.test(g) ? 'AMD' : 'Intel');
const POPULAR_BY_BRAND: Record<string, string[]> = { NVIDIA: POPULAR_GPUS, AMD: ['RX 6600', 'RX 6700 XT', 'RX 7600', 'RX 7800 XT', 'RX 7900 XT', 'RX 9070 XT'], Intel: ['Intel Arc A750', 'Intel Arc A770', 'Intel Arc B580'] };
/** Days closed, stored as "Saturday, Sunday" (or "none"). */
const offDays = (v: string | null | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter((x) => DAYS.includes(x) && x !== 'none');
const toggleOff = (v: string | null | undefined, d: string) => {
  const cur = offDays(v);
  const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d];
  return next.length ? DAYS.slice(1).filter((x) => next.includes(x)).join(', ') : null;
};
const nid = () => Math.random().toString(36).slice(2, 8);
const mode = (i: OwnerItem): PlayerMode => i.playerMode ?? (i.perPerson ? 'per_person' : 'same');
// A name that just repeats the kind ("PS5", "PlayStation 5") adds nothing.
const plain = (i: OwnerItem) => { if (i.kind === 'custom') return true; const n = (i.name ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); return !n || n === LABEL[i.kind].toLowerCase().replace(/[^a-z0-9]/g, '') || n === i.kind.replace('_', '') || n.startsWith('playstation') && n.length <= 13; };
const nameOf = (i: OwnerItem) => (i.kind === 'custom' ? i.name || LABEL.custom : plain(i) ? LABEL[i.kind] : `${LABEL[i.kind]} · ${i.name}`);
const num = (v: string) => Number(v.replace(/\D/g, '')) || null;
const fmtTime = (t: string) => { const [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; const hh = h % 12 || 12; return `${hh}${m ? `:${String(m).padStart(2, '0')}` : ''} ${ap}`; };
// Six short screens, easiest first: tap what you have, fill one card each, then games, photos, where and when, and you.
// Everything about one setup (specs, players, price) is asked in one place.
const STEPS = ['have', 'prices', 'specials', 'photos', 'place', 'contact'] as const;
type Step = (typeof STEPS)[number];
const TITLE: Record<Step, string> = {
  have: 'What do you have?', prices: 'Details and prices', specials: 'Games and extras',
  photos: 'Add photos', place: 'Where and when?', contact: 'How do we reach you?',
};
// "How do I fill this?" for every screen, in the owner's words.
const HOW: Record<Step, string[]> = {
  have: ['Tap what you have, then + for how many. Tap − if you added one too many.', 'Bowling, pool, VR or a racing seat? They are in the lower rows.', 'Not in the list? Tap “Something else” and type it.'],
  prices: ['Tap a picture at the top to fill that one.', 'Type the 1 hour price first. Sell 15 minutes, 30 minutes, 3 hours or a full day too? Tap that time and add its price.', 'Two kinds at different prices (sofa seats and normal seats)? Tap “Add them”.', 'The last picture is Offers: happy hours, weekend prices and more.', 'Not sure about something? Leave it empty and go Next.'],
  specials: ['Tap every game people can play. Missing one? Tap “More games” and type it.', 'Tap what your place has, like AC or parking.'],
  photos: ['Tap Add and pick photos from your gallery. You can pick many at once.', 'Price menu: a photo of your rate card or price board. We use it to check your prices. Players don’t see it.', 'Outside, inside and the setups help gamers trust you.', 'No photos now? Skip, and send them on WhatsApp later.'],
  place: ['Paste your Google Maps link, or tap “I’m at the café”. We fill the area and PIN code for you.', 'Tap a clock and set the time like an alarm.', 'Closed on some days? Tap each one. Open all 7 days? Tap “None”.'],
  contact: ['Type your name and your WhatsApp number. KHEL-O messages you there.', 'Calling number different? Untick the box and type it.', 'Then tap Review to see everything before you send.'],
};
// Words owners ask about.
const TIPS = {
  friends: ['When friends share one console', 'Pick what the whole group pays for one hour.\nExample: your price is ₹100 and 2 friends play. Some cafés take ₹100 in total, some take ₹200, some take a little extra like ₹150.'],
  lengths: ['Shorter or longer times', 'If you sell 15 minutes, 30 minutes, 3 hours or a full day, tap it and type the full price for that time.\nExample: 1 hour ₹100, 30 minutes ₹60, 3 hours ₹250.\nOnly sell by the hour? Leave these alone.'],
  model: ['Which model?', 'It is written on the box and on the back of the console.\nDigital models have no slot for a disc.\nCan’t tell? Choose “Not sure”.'],
  happy: ['Happy hours', 'A cheaper price at quiet times, for example Monday to Friday, 11 AM to 4 PM. Gamers love these and come in the afternoon.'],
  gpu: ['Graphics card', 'The part that makes games look smooth. It is written on the PC box or the bill, e.g. RTX 3060. Ask your PC person, or tap Not sure.'],
  hz: ['Screen speed (Hz)', 'How fast the monitor refreshes. 144 Hz or more feels smoother in Valorant and CS2. It is on the monitor box. Not sure is fine.'],
  controllers: ['Controllers', 'How many controllers you give with one console. This tells us how many friends can play together.'],
  maps: ['Google Maps link', 'Gamers tap it to get directions, and Google uses it to show your café to people searching nearby.\nOn Google Maps: search your café, tap Share, then Copy link. Come back and paste it here.'],
  about: ['About your café', 'Two or three lines on your café page. Say what you have and what is special: RTX PCs, sofa PS5s, food, parking.\nPeople search for these words on Google, so they help gamers find you.'],
  types: ['Type or seating', 'Give each kind its own name, like “Bean bag” or “Sofa / recliner” for PS5s, or “American pool” for a pool table. Gamers see this name with its price.'],
  timeprice: ['Price by time of day', 'Some cafés charge less in the afternoon and more in the evening, or a different price on Sat–Sun. Add the time slots and the price for each. Gamers see these on your page. Bookings still use your normal hourly price for now.'],
  gta6: ['GTA 6 price', 'Many cafés charge more for GTA 6. If you do, tap “Different” and type it.\nPlayers who pick GTA 6 pay that price. Everyone else pays your normal price.'],
  lane: ['How bowling is booked', 'At your counter: keep your own way, like ₹200 per person per game.\nOn KHEL-O: one group books a whole lane for an hour, at one price, up to the most people you allow.\nThat is why we ask for a lane price too. We suggest one from your game price.'],
  dayoff: ['Weekly day off', 'The day your café stays closed every week. Open all 7 days? Tap “None”.'],
} as const;
type TipKey = keyof typeof TIPS;

// ------------------------------------------------------------------ bits
const row = 'scrollbar-hide -mx-4 flex gap-2 overflow-x-auto px-4 pb-1';
const chip = (on: boolean) => cn('min-h-11 rounded-full border px-4 text-body font-semibold transition-colors',
  on ? 'border-primary bg-primary text-white' : 'border-border bg-card text-text-primary active:bg-surface');
const input = 'h-12 w-full rounded-xl border border-border bg-card px-4 text-body text-text-primary placeholder:text-text-secondary focus:border-primary focus:outline-none';
const primaryBtn = 'btn-depth inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-body font-bold text-white disabled:opacity-40';
const ghostBtn = 'inline-flex h-12 items-center justify-center gap-1 rounded-2xl px-4 text-body font-semibold text-text-secondary active:bg-surface';

function Stepper({ value, onChange, label, wide }: { value: number; onChange: (n: number) => void; label: string; wide?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2', wide && 'justify-between')} role="group" aria-label={`How many ${label}`}>
      <button type="button" aria-label={`One less ${label}`} disabled={value <= 0} onClick={() => onChange(Math.max(0, value - 1))}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-border bg-card text-text-primary disabled:opacity-30"><Minus className="h-5 w-5" /></button>
      <input aria-label={`Number of ${label}`} inputMode="numeric" className="h-11 w-12 min-w-0 rounded-xl border border-border bg-card text-center font-data text-h3 text-text-primary"
        value={value || ''} placeholder="0" onChange={(e) => onChange(Math.min(200, Number(e.target.value.replace(/\D/g, '')) || 0))} />
      <button type="button" aria-label={`One more ${label}`} onClick={() => onChange(Math.min(200, value + 1))}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary text-white"><Plus className="h-5 w-5" /></button>
    </div>
  );
}

function Skip({ onClick, children = 'Skip, I’ll tell KHEL-O later' }: { onClick: () => void; children?: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="mt-2 w-full py-3 text-center text-caption font-semibold text-text-secondary underline-offset-4 hover:underline">{children}</button>;
}

// ------------------------------------------------------------------ form
export function OwnerForm({ token }: { token: string }) {
  const [data, setData] = useState<OwnerFormData | null>(null);
  const [err, setErr] = useState('');
  const [a, setA] = useState<OwnerAnswers | null>(null);
  const [step, setStep] = useState<Step | 'intro' | 'review' | 'app' | 'done' | 'status'>('intro');
  const [signIn, setSignIn] = useState(false);
  const [signErr, setSignErr] = useState('');
  const [save, setSave] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [uploading, setUploading] = useState<Record<string, number>>({});
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState('');
  // What they wrote for a request they can't do, and the requests the server says are still not done.
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [left, setLeft] = useState<string[]>([]);
  const qc = useQueryClient();
  const [skipped, setSkipped] = useState<string[]>([]);
  const [customGame, setCustomGame] = useState('');
  const [help, setHelp] = useState<{ title: string; lines: string[] } | null>(null);
  const [tour, setTour] = useState<number | null>(null);
  const [preview, setPreview] = useState(false);
  const [geo, setGeo] = useState<'idle' | 'busy' | 'error'>('idle');
  const [found, setFound] = useState('');
  const [openCard, setOpenCard] = useState<string | null>(null);
  const [moreGames, setMoreGames] = useState(false);
  const [customName, setCustomName] = useState<string | null>(null);
  const autoAbout = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<OwnerAnswers | null>(null);
  const fileFor = useRef<string>('other');
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getOwnerForm(token)
      .then((d) => {
        const raw = d.answers as Partial<OwnerAnswers> & Pick<OwnerAnswers, 'items'>;
        const ans = { ...raw, photos: raw.photos ?? [], games: raw.games ?? [], open24h: !!raw.open24h, specials: (raw.specials ?? []).filter((k) => k !== 'packages' && k !== 'short'), happy: raw.happy ?? { days: null, from: null, to: null }, weekendDays: raw.weekendDays ?? null,
          groupDeal: raw.groupDeal ?? null, memberships: raw.memberships ?? null,
          mapsUrl: raw.mapsUrl ?? null, address: raw.address ?? null, area: raw.area ?? d.cafe.area ?? null, pincode: raw.pincode ?? null,
          description: raw.description ?? null, amenities: raw.amenities ?? [],
          gta6Price: raw.gta6Price ?? null, gamePriceNames: raw.gamePriceNames ?? [],
          ownerRole: raw.ownerRole ?? null, phone: raw.phone ?? null, phoneSame: raw.phoneSame ?? true, timePrices: raw.timePrices ?? NO_TP,
          items: (raw.items ?? []).map((i) => ({ ...i, id: i.id || nid() })) } as OwnerAnswers;
        setData(d); setA(ans); latest.current = ans;
        if (d.reviewState === 'published' || d.reviewState === 'rejected') setStep('status');
        else if (d.reviewState === 'changes_requested' && !d.fixesSent) setStep('intro');
        else if (d.submittedAt) setStep(d.appAdded || isInstalled() || isStaff() ? 'done' : 'app');
        else {
          // Back from a look around KHEL-O: open the step they left.
          const left = readOwnerForm();
          if (left?.token === token && (left.step !== 'prices' || ans.items.some((i) => i.qty > 0)) && (left.step === 'review' || (STEPS as readonly string[]).includes(left.step))) setStep(left.step as Step);
        }
      })
      .catch((e: ApiError) => setErr(e?.message || 'This link doesn’t work. Ask KHEL-O on WhatsApp for a new one.'));
  }, [token]);

  // Save a second after the last change; nothing is lost if they close the page.
  const persist = useCallback(async () => {
    if (!latest.current) return;
    setSave('saving');
    try { await saveOwnerForm(token, latest.current); setSave('saved'); } catch { setSave('error'); }
  }, [token]);
  const update = useCallback((fn: (x: OwnerAnswers) => OwnerAnswers) => {
    setA((cur) => {
      if (!cur) return cur;
      const next = fn(cur);
      latest.current = next;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => { timer.current = null; void persist(); }, 1000);
      return next;
    });
  }, [persist]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const items = useMemo(() => a?.items ?? [], [a]);
  const ofKind = (k: OwnerKind) => items.filter((i) => i.kind === k);
  const item = (k: OwnerKind) => ofKind(k)[0];
  // Same order everywhere: all PS5 types together, then the next kind.
  const have = ALL.flatMap((g) => items.filter((i) => i.kind === g.kind && i.qty > 0));
  const hasPc = have.some((i) => i.kind === 'pc');
  const racing = have.find((i) => i.kind === 'racing');
  const racingChoices = RUNS_ON.filter(([k]) => have.some((i) => i.kind === k));
  const racingShared = !!racing?.runsOn?.length && racing.runsOn[0] !== 'own';
  const totalSetups = have.reduce((n, i) => n + (i.kind === 'racing' && racingShared ? 0 : i.qty), 0);
  const setRuns = (v: string) => racing && setEntry(racing.id, { runsOn: v === 'own' ? ['own'] : ((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]))((racing.runsOn ?? []).filter((x) => x !== 'own')) });
  const canGta6 = have.filter((i) => (i.kind === 'ps5' || i.kind === 'xbox') && i.model !== 'one_x' && i.model !== 'one_s');
  const runsGta6 = canGta6.length > 0;
  const hasConsole = have.some((i) => CONSOLE.has(i.kind));
  const sp = new Set(a?.specials ?? []);
  const setEntry = (id: string, patch: Partial<OwnerItem>) => update((x) => ({ ...x, items: x.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  // The first row of a kind is "the" PS5 / PC; more rows are other types at other prices.
  const setItem = (k: OwnerKind, patch: Partial<OwnerItem>) => update((x) => {
    const found = x.items.find((i) => i.kind === k);
    if (found) return { ...x, items: x.items.map((i) => (i.id === found.id ? { ...i, ...patch } : i)) };
    return { ...x, items: [...x.items, { id: nid(), kind: k, qty: 0, price: null, playerMode: 'same', ...patch }] };
  });
  // One card per thing, one open at a time, so the screen never becomes a long scroll.
  const cards = ALL.flatMap((g) => (ofKind(g.kind).some((i) => i.qty > 0) ? ofKind(g.kind) : []));
  const cardDone = (i: OwnerItem) => i.qty === 0 || (!!i.price && (i.kind !== 'pc' || !!i.gpu) && (!MODELS[i.kind] || !!i.model) && (!ASK_SEATS.has(i.kind) || !!i.maxPlayers));
  const showCard = (id: string) => {
    setOpenCard(id);
    setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 60); // keeps the picture tabs in view
  };
  const nextCard = step === 'prices' && openCard && openCard !== OFFERS ? cards.slice(cards.findIndex((i) => i.id === openCard) + 1).find((i) => !cardDone(i)) : undefined;
  useEffect(() => { if (openCard) document.getElementById(`tab-${openCard}`)?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [openCard]);
  const addType = (k: OwnerKind) => {
    const id = nid();
    update((x) => ({ ...x, items: [...x.items, { id, kind: k, qty: 1, price: null, name: '', playerMode: 'same' }] }));
    showCard(id);
  };
  const addCustom = () => {
    const name = (customName ?? '').trim().slice(0, 40);
    if (name.length > 1 && !items.some((i) => i.kind === 'custom' && i.qty > 0 && i.name?.toLowerCase() === name.toLowerCase())) update((x) => ({ ...x, items: [...x.items, { id: nid(), kind: 'custom', qty: 1, price: null, name, playerMode: 'same' }] }));
    setCustomName(null);
  };
  const removeEntry = (id: string) => update((x) => ({ ...x, items: x.items.filter((i) => i.id !== id) }));
  const toggleSpecial = (k: Special) => update((x) => ({ ...x, specials: x.specials.includes(k) ? x.specials.filter((y) => y !== k) : [...x.specials, k] }));

  useEffect(() => {
    if (step === 'prices') setOpenCard(cards.find((i) => !cardDone(i))?.id ?? (missing.some((m) => m.offers) ? OFFERS : cards[0]?.id ?? null));
    // "About" is written from their answers when they reach the review, and rewritten only while it is still ours.
    if (step === 'review' && data && latest.current && (!latest.current.description || latest.current.description === autoAbout.current)) {
      autoAbout.current = about(latest.current, data.cafe);
      update((x) => ({ ...x, description: autoAbout.current }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Steps that have nothing to ask are skipped.
  const flow = useMemo(() => STEPS.filter((s) => (s === 'prices' ? have.length > 0 : true)), [have.length]);
  const idx = typeof step === 'string' ? flow.indexOf(step as Step) : -1;
  // Keep their place while the form is open; once it is sent there is nothing to come back to.
  useEffect(() => {
    if (!data) return;
    if (step === 'done' || step === 'app' || step === 'status') return forgetOwnerForm(token);
    rememberOwnerForm({ token, name: data.cafe.name, step: step as string, n: step === 'review' ? flow.length : idx + 1, of: flow.length });
  }, [step, idx, flow.length, data, token]);
  // Leaving within a second of the last tap must not lose it.
  useEffect(() => () => { if (latest.current && timer.current) void saveOwnerForm(token, latest.current).catch(() => undefined); }, [token]);
  const go = (d: 1 | -1) => {
    void persist();
    if (d === 1 && nextCard) return showCard(nextCard.id);
    if (d === 1 && step === 'prices' && openCard !== OFFERS) return showCard(OFFERS);
    if (d === -1 && step === 'prices' && openCard === OFFERS && cards.length) return showCard(cards[cards.length - 1].id);
    if (step === 'intro') return setStep(flow[0]);
    const i = flow.indexOf(step as Step);
    if (d === 1 && i === flow.length - 1) return setStep('review');
    if (d === -1 && i === 0) return setStep('intro');
    setStep(flow[i + d]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const missing = useMemo(() => {
    type Gap = { what: string; step: Step; offers?: boolean };
    if (!a) return [] as Gap[];
    const m: Gap[] = [];
    if (!have.length) m.push({ what: 'What you have (PCs, consoles…)', step: 'have' });
    have.forEach((i) => {
      if (!i.price) m.push({ what: i.kind === 'bowling' ? 'Bowling: price of one lane for an hour' : `${nameOf(i)} price`, step: 'prices' });
      if (MODELS[i.kind] && !i.model) m.push({ what: `${nameOf(i)}: which model`, step: 'prices' });
      if (ASK_SEATS.has(i.kind) && !i.maxPlayers) m.push({ what: `${nameOf(i)}: most players on one ${i.kind === 'bowling' ? 'lane' : 'table'}`, step: 'prices' });
      if (mode(i) === 'extra' && !i.extraPlayer) m.push({ what: `${nameOf(i)}: extra player price`, step: 'prices' });
      if (i.kind === 'pc' && !i.gpu) m.push({ what: `${nameOf(i)} graphics card`, step: 'prices' });
    });
    if (a.games.includes(GTA6) && canGta6.length) {
      if (!a.gta6Price) m.push({ what: 'GTA 6: same price or different?', step: 'specials' });
      else if (a.gta6Price === 'different') canGta6.forEach((i) => { if (!i.gamePrices?.[GTA6]?.price) m.push({ what: `${nameOf(i)}: GTA 6 price`, step: 'specials' }); });
    }
    (a.gamePriceNames ?? []).forEach((g) => { if (!have.some((i) => i.gamePrices?.[g]?.price)) m.push({ what: `${g} price`, step: 'specials' }); });
    if (sp.has('happy') && !(a.happy.days && a.happy.from && a.happy.to)) m.push({ what: 'Happy hours: days and time', step: 'prices', offers: true });
    if (sp.has('happy') && !have.some((i) => i.happyPrice != null)) m.push({ what: 'Happy hours prices', step: 'prices', offers: true });
    if (sp.has('weekend') && !have.some((i) => i.weekendPrice)) m.push({ what: 'Weekend prices', step: 'prices', offers: true });
    if (sp.has('group') && !a.groupDeal) m.push({ what: 'Group deal', step: 'prices', offers: true });
    if (sp.has('membership') && !a.memberships) m.push({ what: 'Membership / pass details', step: 'prices', offers: true });
    if (!(a.open24h || (a.openingTime && a.closingTime && a.openingTime !== a.closingTime))) m.push({ what: 'Opening hours', step: 'place' });
    if (!a.mapsUrl) m.push({ what: 'Google Maps link', step: 'place' });
    if (!a.area) m.push({ what: 'Area', step: 'place' });
    if (racing && !racing.runsOn?.length && racingChoices.length) m.push({ what: 'Racing simulators: separate, or on your own consoles?', step: 'have' });
    if (a.photos.some((p) => p.category !== 'price_menu')) PHOTO_SLOTS.forEach((p) => {
      if (PHOTO_FOR[p.cat] && have.some((i) => PHOTO_FOR[p.cat].includes(i.kind)) && !a.photos.some((x) => x.category === p.cat)) m.push({ what: `${p.label} photos`, step: 'photos' });
    });
    if (!a.photos.some((p) => p.category === 'price_menu')) m.push({ what: 'Price menu photo', step: 'photos' });
    if (!a.photos.some((p) => p.category !== 'price_menu')) m.push({ what: 'Photos of your café', step: 'photos' });
    if (!a.ownerName) m.push({ what: 'Your name', step: 'contact' });
    if (!a.whatsapp) m.push({ what: 'WhatsApp number', step: 'contact' });
    if (a.phoneSame === false && !a.phone) m.push({ what: 'Calling number', step: 'contact' });
    if (a.timePrices?.on && !a.timePrices.slots.length) m.push({ what: 'Time slots for your prices', step: 'prices', offers: true });
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a]);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const cat = fileFor.current;
    for (const f of Array.from(files).slice(0, 12)) {
      const id = `${Date.now()}-${Math.random()}`;
      setUploading((u) => ({ ...u, [id]: 1 }));
      try {
        const url = await uploadOwnerPhoto(token, await shrink(f));
        update((x) => ({ ...x, photos: [...x.photos, { url, category: cat }] }));
      } catch {
        setSendErr('A photo didn’t upload. Check your internet and try again.');
      } finally {
        setUploading((u) => { const n = { ...u }; delete n[id]; return n; });
      }
    }
  };

  /** Google Maps link or GPS: fill the area, PIN code and address they haven't typed. */
  const fillFrom = async (body: { mapsUrl?: string; lat?: number; lng?: number }) => {
    setGeo('busy'); setFound('');
    try {
      const p = await locateForForm(token, body);
      update((x) => ({ ...x, mapsUrl: x.mapsUrl || p.mapsUrl, pincode: x.pincode || p.pincode, address: x.address || p.address,
        area: x.area && x.area.toLowerCase() !== (data?.cafe.city ?? '').toLowerCase() ? x.area : p.area || x.area }));
      setFound([p.area, p.city, p.pincode].filter(Boolean).join(', '));
    } catch { /* the link itself is kept; they can type the rest */ }
    setGeo('idle');
  };

  const submit = async () => {
    if (!a) return;
    setSending(true); setSendErr(''); setLeft([]);
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }      // sending carries every answer
    try {
      const r = await submitOwnerForm(token, a, consent, replies);
      void qc.invalidateQueries({ queryKey: [MY_APPLICATION] });
      setData((d) => (d ? { ...d, notes: [], fixesSent: d.reviewState === 'changes_requested' } : d));
      setSkipped(r.skipped); setSignIn(false); setStep(data?.appAdded || isInstalled() || isStaff() ? 'done' : 'app'); window.scrollTo({ top: 0 });
    } catch (e) {
      if ((e as ApiError)?.code === 'SIGN_IN_TO_SUBMIT') { setSignIn(true); setSending(false); return; }
      if ((e as ApiError)?.code === 'FIXES_LEFT') {
        const ids = ((e as ApiError).details as { id: string }[] | undefined ?? []).map((x) => x.id);
        // Asked for something new while they were filling: show it instead of an error about a thing they never saw.
        const fresh = await getOwnerForm(token).catch(() => null);
        if (fresh) setData((d) => (d ? { ...d, notes: fresh.notes, fixSteps: fresh.fixSteps, reviewState: fresh.reviewState } : d));
        setSignIn(false); setLeft(ids); window.scrollTo({ top: 0, behavior: 'smooth' }); return;
      }
      if (['FORM_CLOSED', 'FORM_REJECTED'].includes((e as ApiError)?.code ?? '')) {
        const fresh = await getOwnerForm(token).catch(() => null);
        if (fresh) { setData(fresh); setSignIn(false); setStep('status'); window.scrollTo({ top: 0 }); return; }
      }
      setSendErr((e as ApiError)?.message || 'Couldn’t send. Check your internet and try again.');
    } finally { setSending(false); }
  };

  const tip = (k: TipKey) => (
    <button type="button" aria-label={`What is ${TIPS[k][0]}?`} onClick={() => setHelp({ title: TIPS[k][0], lines: TIPS[k][1].split('\n') })}
      className="-my-2 inline-grid h-10 w-10 shrink-0 place-items-center rounded-full text-text-secondary active:bg-surface"><Info className="h-[18px] w-[18px]" /></button>
  );
  const overlays = (
    <>
      {help && <Sheet title={help.title} onClose={() => setHelp(null)}>
        <ul className="space-y-3">{help.lines.map((l) => <li key={l} className="flex gap-3 text-body text-text-primary"><Check className="mt-0.5 h-5 w-5 shrink-0 text-primary" />{l}</li>)}</ul>
        <button type="button" onClick={() => { setHelp(null); setTour(0); }} className="mt-5 w-full py-2 text-center text-caption font-semibold text-primary-dark">Show me the 4-step guide</button>
      </Sheet>}
      {tour !== null && <Tour at={tour} onAt={setTour} onClose={() => setTour(null)} />}
      {signIn && <Sheet title="Sign in to send it" onClose={() => setSignIn(false)} cta="Not now">
        <p className="text-body text-text-primary">Your answers are saved. Sign in with Google so KHEL-O knows it’s you, and you get your café login when you’re approved.</p>
        <div className="mt-4 flex justify-center"><GoogleSignInButton onSuccess={() => { setSignErr(''); void submit(); }} onError={setSignErr} inAppKeeps="Come back to this page. Your answers are saved." /></div>
        {signErr && <p role="alert" className="mt-2 text-center text-caption text-red-700">{signErr}</p>}
        <p className="mt-3 text-center"><Link href={`/login?redirect=${encodeURIComponent(typeof window !== 'undefined' ? window.location.pathname : '/')}`} className="inline-flex min-h-11 items-center text-caption font-semibold text-text-secondary underline">Use email instead</Link></p>
      </Sheet>}
      {preview && data && a && <Sheet title="How gamers will see you" onClose={() => setPreview(false)}>
        <p className="mb-3 text-caption text-text-secondary">{typeof step === 'string' && (STEPS as readonly string[]).includes(step) ? 'The parts in a red outline come from this screen.' : 'Your answers fill this in.'}</p>
        <div className="max-h-[58vh] overflow-y-auto"><CafePreview a={a} cafe={data.cafe} focus={step as Step} page /></div>
      </Sheet>}
    </>
  );

  // The small form under each special price the owner ticked.
  const perRow = (label: string, key: 'happyPrice' | 'weekendPrice', hint: (i: OwnerItem) => string) => (
    <div className="mt-3 space-y-2">
      <p className="text-caption font-semibold text-text-secondary">{label}</p>
      {have.map((i) => (
        <div key={i.id} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-body text-text-primary">{nameOf(i)}</span>
          <span className="text-body text-text-primary">₹</span>
          <input aria-label={`${nameOf(i)} ${label}`} inputMode="numeric" className={cn(input, 'h-11 w-24 font-data')} placeholder={hint(i)}
            value={i[key] ?? ''} onChange={(e) => setEntry(i.id, { [key]: e.target.value === '' ? null : Number(e.target.value.replace(/\D/g, '')) })} />
          <span className="text-caption text-text-secondary">/hr</span>
        </div>
      ))}
    </div>
  );
  const specialBody = (k: Special) => {
    if (!a) return null;
    if (k === 'happy') return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {([['weekdays', 'Mon–Fri'], ['weekends', 'Sat–Sun'], ['all', 'Every day']] as const).map(([d, t]) => (
            <button key={d} type="button" className={chip(a.happy.days === d)} onClick={() => update((x) => ({ ...x, happy: { ...x.happy, days: d } }))}>{t}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <ClockTime label="From" value={a.happy.from} fallback="11:00" onChange={(v) => update((x) => ({ ...x, happy: { ...x.happy, from: v } }))} />
          <ClockTime label="Till" value={a.happy.to} fallback="16:00" onChange={(v) => update((x) => ({ ...x, happy: { ...x.happy, to: v } }))} />
        </div>
        {perRow('Happy hours price', 'happyPrice', (i) => (i.price ? String(Math.round(i.price * 0.75)) : ''))}
      </div>
    );
    if (k === 'weekend') return (
      <div>
        <div className="flex flex-wrap gap-2">
          {([['sat_sun', 'Sat–Sun'], ['fri_sun', 'Fri–Sun']] as const).map(([d, t]) => (
            <button key={d} type="button" className={chip((a.weekendDays ?? 'sat_sun') === d)} onClick={() => update((x) => ({ ...x, weekendDays: d }))}>{t}</button>
          ))}
        </div>
        {perRow('Weekend price', 'weekendPrice', (i) => (i.price ? String(i.price + 20) : ''))}
      </div>
    );
    if (k === 'group') return <textarea aria-label="Group deal" className={cn(input, 'h-20 py-3')} placeholder="e.g. 4 friends, 2 hours on PS5: ₹600" value={a.groupDeal ?? ''} onChange={(e) => update((x) => ({ ...x, groupDeal: e.target.value || null }))} />;
    return <textarea aria-label="Membership or pass" className={cn(input, 'h-20 py-3')} placeholder="e.g. Monthly pass ₹1,500 for 20 hours. Students 10% off with ID." value={a.memberships ?? ''} onChange={(e) => update((x) => ({ ...x, memberships: e.target.value || null }))} />;
  };

  const tp = a?.timePrices ?? NO_TP;
  const setTp = (fn: (t: TimePrices) => TimePrices) => update((x) => ({ ...x, timePrices: fn(x.timePrices ?? NO_TP) }));
  const setCell = (id: string, n: number, key: 'weekday' | 'weekend', v: number | null) => setTp((t) => {
    const rows = [...(t.prices[id] ?? [])];
    while (rows.length <= n) rows.push({ weekday: null, weekend: null });
    rows[n] = { ...rows[n], [key]: v };
    return { ...t, prices: { ...t.prices, [id]: rows } };
  });
  // "Different price by time of day": slots first (clock tiles), then one row per type and slot.
  function timeBlock() {
    return (
      <div className={cn('mt-2 rounded-2xl border', tp.on ? 'border-primary bg-primary/5' : 'border-border bg-card')}>
        <div className="flex items-center pr-2">
          <button type="button" aria-pressed={tp.on} onClick={() => setTp((t) => ({ ...t, on: !t.on, slots: !t.on && !t.slots.length ? SLOT_DEFAULTS.slice(0, 2) : t.slots }))} className="flex min-w-0 flex-1 items-center gap-3 p-4 text-left">
            <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-md border-2', tp.on ? 'border-primary bg-primary text-white' : 'border-border')}>{tp.on && <Check className="h-4 w-4" />}</span>
            <span className="min-w-0 flex-1"><span className="block text-body font-bold text-text-primary">Different price by time of day</span><span className="block text-caption text-text-secondary">e.g. ₹80 from 10 AM–4 PM, ₹120 from 5–11 PM</span></span>
          </button>
          {tip('timeprice')}
        </div>
        {tp.on && (
          <div className="space-y-4 border-t border-primary/20 px-4 pb-4 pt-3">
            <div className="space-y-2">
              {tp.slots.map((sl, n) => (
                <div key={n} className="flex items-center gap-2">
                  <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
                    <ClockTime label="From" value={sl.start} fallback={SLOT_DEFAULTS[n]?.start ?? '10:00'} onChange={(v) => setTp((t) => ({ ...t, slots: t.slots.map((q, j) => (j === n ? { ...q, start: v ?? q.start } : q)) }))} />
                    <ClockTime label="Till" value={sl.end} fallback={SLOT_DEFAULTS[n]?.end ?? '16:00'} onChange={(v) => setTp((t) => ({ ...t, slots: t.slots.map((q, j) => (j === n ? { ...q, end: v ?? q.end } : q)) }))} />
                  </div>
                  <button type="button" aria-label={`Remove time slot ${n + 1}`} onClick={() => setTp((t) => ({ ...t, slots: t.slots.filter((_, j) => j !== n) }))} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-text-secondary active:bg-surface"><Trash2 className="h-5 w-5" /></button>
                </div>
              ))}
              {tp.slots.length < 3 && <button type="button" onClick={() => setTp((t) => ({ ...t, slots: [...t.slots, SLOT_DEFAULTS[t.slots.length] ?? SLOT_DEFAULTS[0]] }))} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border text-caption font-semibold text-primary-dark"><Plus className="h-4 w-4" /> Add a time slot</button>}
            </div>
            <label className="flex min-h-11 items-center gap-3 text-body text-text-primary">
              <input type="checkbox" className="h-5 w-5 accent-[var(--color-primary,#d9442f)]" checked={tp.weekendDifferent} onChange={(e) => setTp((t) => ({ ...t, weekendDifferent: e.target.checked }))} /> Sat–Sun prices are different
            </label>
            {tp.slots.length > 0 && have.map((i) => (
              <div key={i.id}>
                <p className="text-body font-semibold text-text-primary">{nameOf(i)}</p>
                {tp.slots.map((sl, n) => (
                  <div key={n} className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="w-full text-caption text-text-secondary">{fmtTime(sl.start)} – {fmtTime(sl.end)}</span>
                    <span className="text-body text-text-primary">₹</span>
                    <input aria-label={`${nameOf(i)} ${fmtTime(sl.start)} to ${fmtTime(sl.end)} price`} inputMode="numeric" className={cn(input, 'h-11 w-24 font-data')} placeholder={i.price ? String(i.price) : ''}
                      value={tp.prices[i.id]?.[n]?.weekday ?? ''} onChange={(e) => setCell(i.id, n, 'weekday', num(e.target.value))} />
                    <span className="text-caption text-text-secondary">{tp.weekendDifferent ? 'Mon–Fri' : '/hr'}</span>
                    {tp.weekendDifferent && <>
                      <span className="ml-2 text-body text-text-primary">₹</span>
                      <input aria-label={`${nameOf(i)} ${fmtTime(sl.start)} to ${fmtTime(sl.end)} weekend price`} inputMode="numeric" className={cn(input, 'h-11 w-24 font-data')}
                        value={tp.prices[i.id]?.[n]?.weekend ?? ''} onChange={(e) => setCell(i.id, n, 'weekend', num(e.target.value))} />
                      <span className="text-caption text-text-secondary">Sat–Sun</span></>}
                  </div>
                ))}
              </div>
            ))}
            <p className="text-caption text-text-secondary">Gamers see these on your page. Bookings still use your normal hourly price for now.</p>
          </div>
        )}
      </div>
    );
  }

  if (err) return <Shell><div className="rounded-2xl border border-border bg-card p-6 text-center"><p className="text-h3 text-text-primary">Link not working</p><p className="mt-2 text-body text-text-secondary">{err}</p></div></Shell>;
  if (!data || !a) return <Shell><div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Loading" /></div></Shell>;
  const busyUploads = Object.keys(uploading).length;

  // ------------------------------------------------------------------ screens
  if (step === 'intro') return (
    <Shell>
      <h1 className="font-heading text-[28px] font-bold leading-tight text-text-primary">Hi {data.cafe.name}!</h1>
      {(data.notes ?? []).length > 0 ? (
        <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-body font-bold text-amber-900">{data.internName ? `${data.internName} from KHEL-O` : 'KHEL-O'} needs {(data.notes ?? []).length === 1 ? 'one change' : `${(data.notes ?? []).length} changes`}</p>
          <ul className="mt-2 divide-y divide-amber-200">
            {(data.notes ?? []).map((n, k) => (
              <FixRow key={n.id ?? k} note={n} reply={replies[n.id ?? ''] ?? ''} onReply={(v) => setReplies((r) => ({ ...r, [n.id ?? '']: v }))} onFix={() => setStep(n.step as Step)} />
            ))}
          </ul>
        </div>
      ) : <p className="mt-2 text-body text-text-secondary">{have.length ? 'Your page so far. Your answers fill it in.' : 'This is a real café on KHEL-O, exactly as gamers see it. Yours will look like this.'}</p>}
      <div className="mt-4">{have.length ? <CafePreview a={a} cafe={data.cafe} /> : <ExampleCafe />}</div>
      <ul className="mt-4 space-y-2 text-body text-text-primary">
        {['3–4 minutes, mostly taps. Skip anything you don’t know.', 'It saves by itself. We check everything with you before it goes live.'].map((t) => (
          <li key={t} className="flex gap-3"><Check className="mt-0.5 h-5 w-5 shrink-0 text-primary" />{t}</li>
        ))}
      </ul>
      <button type="button" onClick={() => setTour(0)} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-body font-semibold text-text-primary">
        <CircleHelp className="h-5 w-5 text-primary" /> Show me how (20 seconds)
      </button>
      <BottomBar><button type="button" onClick={() => go(1)} className={cn(primaryBtn, 'w-full')}>Start <ChevronRight className="h-5 w-5" /></button></BottomBar>
      {overlays}
    </Shell>
  );

  if (step === 'app') return (
    <Shell>
      <p className="mt-4 flex items-center justify-center gap-2 text-body font-semibold text-success"><Check className="h-5 w-5" /> We got {data.cafe.name}’s details</p>
      <h1 className="mt-3 text-center font-heading text-[26px] font-bold leading-tight text-text-primary [text-wrap:balance]">Last step: add <span className="whitespace-nowrap">KHEL-O</span> to your phone</h1>
      <GetTheApp token={token} onDone={() => { setData((d) => (d ? { ...d, appAdded: true } : d)); setStep('done'); window.scrollTo({ top: 0 }); }} />
      <div className="text-center"><button type="button" onClick={() => setStep('review')} className={cn(ghostBtn, 'mt-2')}>Change my details</button></div>
    </Shell>
  );

  if (step === 'done') return (
    <Shell>
      <div className="py-4 text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-primary text-white"><Check className="h-8 w-8" /></div>
        <h1 className="mt-5 font-heading text-[26px] font-bold text-text-primary">Thank you!</h1>
        <p className="mt-2 text-body text-text-secondary">We got {data.cafe.name}’s details. KHEL-O checks them and messages you on WhatsApp. If something needs a change, we tell you here.</p>
        {skipped.length > 0 && (
          <p className="mt-4 rounded-xl bg-surface p-3 text-caption text-text-secondary">We’ll ask you later about: {skipped.join(', ')}.</p>
        )}
      </div>
      <GetTheApp token={token} added={data.appAdded} />
      <ol className="mt-4 space-y-2 rounded-2xl border border-border bg-card p-4 text-body text-text-primary">
        {['KHEL-O checks your details (usually within a day)', 'We message you if anything needs a change', 'You get your café login, and go live'].map((t, n) => (
          <li key={t} className="flex items-center gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/10 font-data text-caption font-bold text-primary-dark">{n + 1}</span>{t}</li>
        ))}
      </ol>
      <div className="text-center"><button type="button" onClick={() => setStep('review')} className={cn(ghostBtn, 'mt-2')}>Change something</button></div>
    </Shell>
  );

  if (step === 'status') return (
    <Shell>
      {data.reviewState === 'published' ? (
        <div className="py-6 text-center">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-success text-white"><Check className="h-8 w-8" /></div>
          <h1 className="mt-5 font-heading text-[26px] font-bold text-text-primary">{data.cafe.name} is {data.pageUrl ? 'live' : 'approved'}</h1>
          <p className="mt-2 text-body text-text-secondary">{data.handedOver ? 'Your café login is ready. Manage bookings, prices and photos from your dashboard.' : data.pageUrl ? 'Players can find and book your café on KHEL-O.' : 'KHEL-O is setting up your café page. We message you when it goes live.'}</p>
          {data.handedOver && <Link href="/owner/dashboard" className={cn(primaryBtn, 'mt-5 w-full')}>Open my café dashboard</Link>}
          {data.canClaim && <ClaimCafe token={token} />}
        </div>
      ) : (
        <div className="py-6 text-center">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-surface text-text-secondary"><Hourglass className="h-8 w-8" /></div>
          <h1 className="mt-5 font-heading text-[26px] font-bold text-text-primary">Not listed this time</h1>
          <p className="mt-2 text-body text-text-secondary">{data.rejectionReason || 'KHEL-O could not list this café right now.'}</p>
          <a href={whatsappHref(`Hi KHEL-O, can you look at ${data.cafe.name} again?`)} target="_blank" rel="noopener noreferrer" className={cn(primaryBtn, 'mt-5 w-full')}>Ask us to look again</a>
        </div>
      )}
      {data.pageUrl && <MapsWebsiteCard token={token} url={data.pageUrl} done={!!data.mapsWebsiteAt} />}
      {data.reviewState === 'published' && <GetTheApp token={token} added={data.appAdded} live={!!data.pageUrl && !!data.handedOver} />}
    </Shell>
  );

  if (step === 'review') return (
    <Shell>
      <Progress at={flow.length} of={flow.length} save={save} />
      <h1 className="mt-2 font-heading text-[24px] font-bold leading-tight text-text-primary">Almost done</h1>
      {left.length > 0 && (
        <div role="alert" className="mt-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3" data-testid="fixes-left">
          <p className="text-body font-bold text-amber-900">Not sent yet. {left.length === 1 ? 'This one is' : 'These are'} still the same as before:</p>
          <ul className="mt-1 divide-y divide-amber-200">
            {(data.notes ?? []).filter((n) => left.includes(n.id ?? '')).map((n) => (
              <FixRow key={n.id} note={n} reply={replies[n.id ?? ''] ?? ''} onReply={(v) => setReplies((r) => ({ ...r, [n.id ?? '']: v }))} onFix={() => setStep(n.step as Step)} />
            ))}
          </ul>
        </div>
      )}
      {missing.length > 0 ? (
        <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-body font-semibold text-amber-900">Still empty. Add now? (optional)</p>
          <ul className="mt-1 divide-y divide-amber-200">
            {flow.filter((f) => missing.some((m) => m.step === f)).map((f) => {
              const gaps = missing.filter((m) => m.step === f);
              return (
                <li key={f} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0"><span className="block text-body font-semibold text-amber-950">{TITLE[f]}</span><span className="line-clamp-2 text-caption text-amber-900">{gaps.map((m) => m.what).join(', ')}</span></span>
                  <button type="button" aria-label={`Add: ${TITLE[f]}`} onClick={() => setStep(f)} className="h-11 shrink-0 rounded-full bg-white px-4 text-caption font-bold text-amber-900 shadow-sm">Add</button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : <p className="mt-3 text-body text-text-secondary">Everything is filled in. Nice!</p>}
      <details className="group mt-3 rounded-2xl border border-border bg-card">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-body font-bold text-text-primary">Check your answers <ChevronDown className="h-5 w-5 text-text-secondary transition-transform group-open:rotate-180" aria-hidden /></summary>
        <div className="px-3 pb-3"><Summary a={a} /></div>
      </details>
      <details className="group mt-3 rounded-2xl border border-border bg-card">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2">
          <span className="min-w-0"><span className="block text-body font-bold text-text-primary">About your café</span><span className="block truncate text-caption text-text-secondary">{a.description || 'We write this for you'}</span></span>
          <ChevronDown className="h-5 w-5 shrink-0 text-text-secondary transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="px-4 pb-4">
          <p className="flex items-center gap-1 text-caption text-text-secondary">We wrote this from your answers. Change anything you like. {tip('about')}</p>
          <textarea aria-label="About your café" className={cn(input, 'mt-2 h-32 py-3')} maxLength={600} value={a.description ?? ''} onChange={(e) => update((x) => ({ ...x, description: e.target.value || null }))} />
        </div>
      </details>
      <label className="mt-3 flex items-start gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <input type="checkbox" className="mt-1 h-6 w-6 shrink-0 accent-[var(--color-primary,#d9442f)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span className="text-body text-text-primary">These details are correct. KHEL-O can show them and my photos (not the price menu).</span>
      </label>
      {sendErr && (
        <p className="mt-3 flex items-center justify-between gap-3 text-caption font-semibold text-red-700" role="alert">
          <span>{sendErr}</span>
          {/WhatsApp|Instagram|Maps|PIN|Your name|Calling|price|Time slot/.test(sendErr) && <button type="button" onClick={() => { setSendErr(''); setStep(/Maps|PIN/.test(sendErr) ? 'place' : /price|Time slot/.test(sendErr) ? 'prices' : 'contact'); }} className="h-10 shrink-0 rounded-full bg-red-50 px-4 text-red-800">Fix it</button>}
        </p>
      )}
      <BottomBar>
        <button type="button" onClick={() => setStep(flow[flow.length - 1])} className={ghostBtn}><ChevronLeft className="h-5 w-5" /> Back</button>
        <button type="button" disabled={!consent || sending || busyUploads > 0} onClick={submit} className={cn(primaryBtn, 'flex-1')}>
          {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />} Send to KHEL-O
        </button>
      </BottomBar>
      {overlays}
    </Shell>
  );

  const s = step as Step;
  const onOffers = s === 'prices' && openCard === OFFERS;
  // Sent back for changes: only walk through the screens KHEL-O asked about, not the whole form again.
  const fixSteps = flow.filter((f) => (data.notes ?? []).some((n) => n.step === f));
  const fixing = fixSteps.includes(s);
  const nextFix = fixing ? fixSteps[fixSteps.indexOf(s) + 1] : undefined;
  return (
    <Shell>
      <Progress at={idx + 1} of={flow.length} save={save}>
        <button type="button" onClick={() => setPreview(true)}
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-caption font-semibold text-text-primary"><Eye className="h-4 w-4 text-primary" /> Preview</button>
        <button type="button" aria-label="Help" onClick={() => setHelp({ title: TITLE[s], lines: HOW[s] })}
          className="grid h-10 w-10 place-items-center rounded-full border border-border bg-card text-primary"><CircleHelp className="h-5 w-5" /></button>
      </Progress>
      <h1 className="mt-2 font-heading text-[24px] font-bold leading-tight text-text-primary [text-wrap:balance]">{onOffers ? 'Happy hours and offers' : TITLE[s]}</h1>
      {(data.notes ?? []).filter((n: FixNote) => n.step === s).map((n: FixNote, k: number) => (
        <p key={n.id ?? k} className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-caption font-semibold text-amber-900">KHEL-O asked: {plainAsk(n.message)}</p>
      ))}

      {s === 'have' && (
        <div>
          <p className="text-body text-text-secondary">Tap what you have, then − and + for how many.</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {[...GAMING, ...EXTRA].map((g, n) => {
              const q = item(g.kind)?.qty ?? 0;
              const name = SHORT[g.kind] ?? g.label;
              const head = n === GAMING.length && <span key="gap" className="col-span-3 -my-0.5 border-t border-dashed border-border" aria-hidden />;
              return [head, q > 0 ? (
                <div key={g.kind} className="flex h-[70px] flex-col justify-between rounded-2xl border-2 border-primary bg-primary/5 p-1.5">
                  <p className="flex items-center justify-center gap-1 text-caption font-bold leading-tight text-text-primary"><Pic kind={g.kind} className="h-5 w-6" />{name}</p>
                  <div className="flex items-center justify-between" role="group" aria-label={`How many ${g.label}`}>
                    <button type="button" aria-label={`One less ${g.label}`} onClick={() => setItem(g.kind, { qty: Math.max(0, q - 1) })}
                      className="grid h-9 w-9 place-items-center rounded-full border border-border bg-card text-text-primary"><Minus className="h-4 w-4" /></button>
                    <span className="font-data text-body font-bold tabular-nums text-text-primary" aria-live="polite">{q}</span>
                    <button type="button" aria-label={`One more ${g.label}`} onClick={() => setItem(g.kind, { qty: Math.min(200, q + 1) })}
                      className="grid h-9 w-9 place-items-center rounded-full bg-primary text-white"><Plus className="h-4 w-4" /></button>
                  </div>
                </div>
              ) : (
                <button key={g.kind} type="button" aria-label={`Add ${g.label}`} onClick={() => setItem(g.kind, { qty: 1 })}
                  className="flex h-[70px] flex-col items-center justify-center gap-1 rounded-2xl border border-border bg-card px-1 text-center active:bg-surface">
                  <Pic kind={g.kind} className={g.kind === 'other_console' ? 'h-7 w-7' : 'h-9 w-14'} />
                  <span className="text-caption font-semibold leading-tight text-text-primary">{name}</span>
                </button>
              )];
            })}
            {ofKind('custom').filter((i) => i.qty > 0).map((i) => (
              <div key={i.id} className="flex h-[70px] flex-col justify-between rounded-2xl border-2 border-primary bg-primary/5 p-1.5">
                <p className="flex min-w-0 items-center justify-center gap-1 text-caption font-bold leading-tight text-text-primary"><Shapes className="h-4 w-4 shrink-0" aria-hidden /><span className="truncate">{i.name}</span></p>
                <div className="flex items-center justify-between" role="group" aria-label={`How many ${i.name}`}>
                  <button type="button" aria-label={`One less ${i.name}`} onClick={() => (i.qty > 1 ? setEntry(i.id, { qty: i.qty - 1 }) : removeEntry(i.id))}
                    className="grid h-9 w-9 place-items-center rounded-full border border-border bg-card text-text-primary"><Minus className="h-4 w-4" /></button>
                  <span className="font-data text-body font-bold tabular-nums text-text-primary" aria-live="polite">{i.qty}</span>
                  <button type="button" aria-label={`One more ${i.name}`} onClick={() => setEntry(i.id, { qty: Math.min(200, i.qty + 1) })}
                    className="grid h-9 w-9 place-items-center rounded-full bg-primary text-white"><Plus className="h-4 w-4" /></button>
                </div>
              </div>
            ))}
            {customName === null && ofKind('custom').length < 8 && (
              <button type="button" onClick={() => setCustomName('')} className={cn('flex items-center justify-center gap-2 rounded-2xl border border-dashed border-primary px-2 text-caption font-semibold text-primary-dark active:bg-surface', ofKind('custom').some((i) => i.qty > 0) ? 'h-[70px] flex-col gap-1' : 'col-span-3 h-12')}>
                <Plus className="h-5 w-5" /> Something else
              </button>
            )}
          </div>
          {customName !== null && (
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); addCustom(); }}>
              <input autoFocus aria-label="What else do you have" className={cn(input, 'min-w-0')} maxLength={40} placeholder="e.g. Dart board, PS3, arcade" value={customName} onChange={(e) => setCustomName(e.target.value)} />
              <button type="submit" className="h-12 shrink-0 rounded-xl bg-primary px-5 text-body font-semibold text-white">Add</button>
            </form>
          )}
          {racing && racingChoices.length > 0 && (
            <div className="mt-3 rounded-2xl border border-border bg-card p-3">
              <p className="text-body font-semibold text-text-primary">What {racing.qty === 1 ? 'does your racing seat' : 'do your racing seats'} run on?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" aria-pressed={racing.runsOn?.[0] === 'own'} onClick={() => setRuns('own')} className={cn(chip(racing.runsOn?.[0] === 'own'), 'min-h-11 px-3 text-caption')}>Their own console or PC</button>
                {racingChoices.map(([k, t]) => <button key={k} type="button" aria-pressed={!!racing.runsOn?.includes(k)} onClick={() => setRuns(k)} className={cn(chip(!!racing.runsOn?.includes(k)), 'min-h-11 px-3 text-caption')}>A {t} I counted above</button>)}
              </div>
            </div>
          )}
          {have.length > 0 && (
            <p className="mt-3 rounded-2xl bg-surface px-4 py-3 text-body text-text-primary" aria-live="polite" data-testid="total"><b>{totalSetups} in total.</b> {racingShared ? 'Racing seats are not counted twice.' : 'Is that right? If not, change the numbers above.'}</p>
          )}
          {items.some((i) => i.qty > 9) && <p className="mt-2 text-caption text-text-secondary">Got many? Type the exact number on the next screen.</p>}
        </div>
      )}

      {s === 'prices' && (
        <div className="mt-2 space-y-3">
          <div className={row} role="tablist" aria-label="Your setups">
            {cards.map((c) => (
              <button key={c.id} id={`tab-${c.id}`} type="button" role="tab" aria-selected={c.id === openCard} onClick={() => setOpenCard(c.id)}
                className={cn('relative flex h-16 w-[76px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-1', c.id === openCard ? 'border-2 border-primary bg-primary/5' : 'border border-border bg-card')}>
                <Pic kind={c.kind} className="h-7 w-10" /><span className="w-full truncate text-center text-[11px] font-semibold text-text-primary">{c.name || `${SHORT[c.kind] ?? LABEL[c.kind]}${ofKind(c.kind)[0]?.id === c.id ? '' : ` ${ofKind(c.kind).findIndex((o) => o.id === c.id) + 1}`}`}</span>
                {cardDone(c) && c.qty > 0 && <span className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-success text-white"><Check className="h-3 w-3" aria-label="Filled" /></span>}
              </button>
            ))}
            <button id={`tab-${OFFERS}`} type="button" role="tab" aria-selected={onOffers} onClick={() => setOpenCard(OFFERS)}
              className={cn('relative flex h-16 w-[76px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl px-1', onOffers ? 'border-2 border-primary bg-primary/5' : 'border border-border bg-card')}>
              <Tag className="h-6 w-6 text-primary" aria-hidden /><span className="text-[11px] font-semibold text-text-primary">Offers</span>
              {(sp.size > 0 || tp.on) && <span className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-success text-white"><Check className="h-3 w-3" aria-label="Filled" /></span>}
            </button>
          </div>
          {onOffers && (
            <div className="space-y-2">
              <p className="text-body text-text-secondary">Tap the ones you have. None? Just tap Next.</p>
              {SPECIALS.map((x) => {
                const on = sp.has(x.key);
                return (
                  <div key={x.key} className={cn('rounded-2xl border', on ? 'border-primary bg-primary/5' : 'border-border bg-card')}>
                    <div className="flex items-center pr-2">
                      <button type="button" aria-pressed={on} onClick={() => toggleSpecial(x.key)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left">
                        <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-md border-2', on ? 'border-primary bg-primary text-white' : 'border-border')}>{on && <Check className="h-4 w-4" />}</span>
                        <span className="min-w-0 flex-1"><span className="block text-body font-bold text-text-primary">{x.label}</span><span className="block text-caption text-text-secondary">{x.eg}</span></span>
                      </button>
                      {x.key === 'happy' && tip('happy')}
                    </div>
                    {on && <div className="border-t border-primary/20 px-4 pb-4 pt-3">{specialBody(x.key)}</div>}
                  </div>
                );
              })}
              {timeBlock()}
            </div>
          )}
          {cards.map((i, n) => {
            if (i.id !== openCard) return null;
            const k = i.kind;
            const open = openCard === i.id;
            const rows = ofKind(k);
            const first = rows[0]?.id === i.id;
            const lastOfKind = cards[n + 1]?.kind !== k;
            const typeRow = (
              <div className="mt-2.5">
                <p className="flex items-center gap-1 text-caption font-semibold text-text-secondary">{k === 'pool' ? 'Which pool table?' : rows.length > 1 ? 'What makes this one different?' : 'Type or seating (optional)'} {tip('types')}</p>
                <div className={cn(row, 'mt-1')} aria-label="Pick a type">
                  {(TYPES[k] ?? []).map((t) => <button key={t} type="button" aria-pressed={i.name === t} className={cn(chip(i.name === t), 'min-h-10 shrink-0 px-3 text-caption')}
                    onClick={() => setEntry(i.id, { name: i.name === t ? '' : t })}>{t}</button>)}
                  <input aria-label={`Type of ${LABEL[k]} in your own words`} className={cn(input, 'h-10 w-36 shrink-0 rounded-full px-3 text-caption', i.name && !(TYPES[k] ?? []).includes(i.name) && 'border-primary')}
                    placeholder="Or type your own" value={i.name && !(TYPES[k] ?? []).includes(i.name) ? i.name : ''} onChange={(e) => setEntry(i.id, { name: e.target.value })} />
                </div>
              </div>
            );
            const typeFirst = k === 'pool' || (rows.length > 1 && k !== 'custom' && k !== 'other_console');
            const oldPerPlayer = TABLES.has(k) && mode(i) === 'per_person';
            return (
              <div key={i.id} className="space-y-3">
                <section id={`card-${i.id}`} aria-label={nameOf(i)} className={cn('scroll-mt-3 rounded-2xl border bg-card', open ? 'border-primary' : 'border-border')}>
                  {open && (
                    <div className="px-4 pb-2 pt-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-body text-text-primary">{k === 'bowling' ? 'How many lanes' : TABLES.has(k) ? 'How many tables' : 'How many'}</span>
                        <span className="flex shrink-0 items-center gap-1">
                          <Stepper value={i.qty} label={nameOf(i)} onChange={(q) => setEntry(i.id, { qty: q })} />
                          {(!first || k === 'custom') && <button type="button" aria-label="Remove this type" onClick={() => { removeEntry(i.id); setOpenCard(cards.find((c) => c.id !== i.id && c.kind === k)?.id ?? cards.find((c) => c.id !== i.id)?.id ?? OFFERS); }} className="grid h-11 w-9 place-items-center rounded-full text-text-secondary active:bg-surface"><Trash2 className="h-5 w-5" /></button>}
                        </span>
                      </div>
                      {MODELS[k] && (
                        <div className="mt-2.5">
                          <p className="flex items-center gap-1 text-caption font-semibold text-text-secondary">Which {LABEL[k]}? {tip('model')}</p>
                          <div className="relative mt-1">
                            <select aria-label={`Which ${LABEL[k]} model`} value={i.model ?? ''} onChange={(e) => setEntry(i.id, { model: e.target.value || null })}
                              className={cn(input, 'appearance-none pr-11 font-semibold', i.model ? 'border-primary' : 'text-text-secondary')}>
                              <option value="">Choose the model</option>
                              {MODELS[k]!.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                              <option value="not_sure">Not sure</option>
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-text-secondary" aria-hidden />
                          </div>
                        </div>
                      )}
                      {k === 'other_console' && <input aria-label="Which console" className={cn(input, 'mt-2.5')} maxLength={40} placeholder="Which console? e.g. PS3, Xbox 360" value={i.name ?? ''} onChange={(e) => setEntry(i.id, { name: e.target.value })} />}
                      {typeFirst && typeRow}
                      {k === 'bowling' ? <BowlingPrice i={i} set={(p) => setEntry(i.id, p)} info={tip('lane')} /> : (
                        <>
                          {oldPerPlayer && <p className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-caption text-amber-900">You gave a price per player{i.price ? ` (₹${i.price})` : ''}. On KHEL-O a group books the whole table, so tell us the table price. <button type="button" className="min-h-11 font-bold underline" onClick={() => setEntry(i.id, { playerMode: 'same', perPerson: false, price: null })}>Change it</button></p>}
                          <p className="mt-2.5 text-caption font-semibold text-text-secondary">{TABLES.has(k) ? 'Price for the whole table' : k === 'pc' ? 'Price for one PC' : `Price for one ${k === 'racing' ? 'seat' : k === 'vr' ? 'VR set' : k === 'custom' ? i.name : LABEL[k]}`}, 1 hour</p>
                          <PriceInput label={`${nameOf(i)} price per hour`} chips={priceChips(k)} value={i.price} onChange={(v) => setEntry(i.id, { price: v })} />
                        </>
                      )}
                      <LengthPrices key={`len-${i.id}`} i={i} name={nameOf(i)} info={tip('lengths')} set={(p) => setEntry(i.id, p)} />
                      {k === 'pc' && (
                        <>
                          <p className="mt-2.5 flex items-center gap-1 text-caption font-semibold text-text-secondary">Graphics card {tip('gpu')}</p>
                          <GpuPicker value={i.gpu ?? null} onChange={(g) => setEntry(i.id, { gpu: g })} />
                          <p className="mt-2.5 flex items-center gap-1 text-caption font-semibold text-text-secondary">Screen speed {tip('hz')}</p>
                          <div className={cn(row, 'mt-1')} aria-label="Screen speed in Hz">
                            {HZ.map((h) => <button key={h} type="button" aria-pressed={i.hz === h} className={cn(chip(i.hz === h), 'min-h-10 shrink-0 px-3 text-caption')} onClick={() => setEntry(i.id, { hz: i.hz === h ? null : h })}>{h} Hz</button>)}
                          </div>
                        </>
                      )}
                      {CONSOLE.has(k) && (
                        <Pick label={`How many can play on one ${LABEL[k]}?`} hint={tip('controllers')} options={[1, 2, 3, 4]} value={i.controllers ?? null}
                          onPick={(v) => setEntry(i.id, { controllers: v, coopMax: Math.max(2, v ?? 2), ...(v === 1 ? { playerMode: 'same', perPerson: false, extraPlayer: null } : {}) })} />
                      )}
                      {(k === 'snooker' || k === 'pool') && (
                        <Pick label="Most players on one table" options={[2, 3, 4, 6, 8]} value={i.maxPlayers ?? null} onPick={(v) => setEntry(i.id, { maxPlayers: v })} />
                      )}
                      {CONSOLE.has(k) && i.controllers !== 1 && <FriendsPrice i={i} info={tip('friends')} set={(p) => setEntry(i.id, p)} />}
                      {!typeFirst && TYPES[k] && (i.name ? typeRow : <details className="group mt-1"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-caption font-semibold text-text-secondary">Type or seating (optional) <ChevronDown className="h-5 w-5 transition-transform group-open:rotate-180" aria-hidden /></summary><div className="-mt-3">{typeRow}</div></details>)}
                    </div>
                  )}
                </section>
                {openCard && (lastOfKind || rows.some((x) => x.id === openCard)) && rows.length < 4 && k !== 'bowling' && k !== 'custom' && (
                  <button type="button" onClick={() => addType(k)} className="flex min-h-11 w-full items-center gap-2 rounded-2xl border border-dashed border-border px-4 py-2 text-left text-caption font-semibold text-primary-dark">
                    <Plus className="h-4 w-4 shrink-0" /> <span className="flex-1">Some {SHORT[k] ?? LABEL[k]} at a different price? Add them</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {s === 'specials' && (
        <div className="mt-2">
          {(hasPc || hasConsole) && <div className="mb-5">
          <p className="text-body font-bold text-text-primary">Games people can play</p>
          {(() => {
            const list = [...(runsGta6 ? [GTA6] : []), ...(hasPc || !hasConsole ? PC_GAMES : []), ...(hasConsole || !hasPc ? CONSOLE_GAMES : [])];
            const every = Array.from(new Set([...list, ...a.games]));
            const top = [...(runsGta6 ? [GTA6] : []), ...(hasPc || !hasConsole ? PC_GAMES : []).slice(0, hasConsole ? 4 : 8), ...(hasConsole || !hasPc ? CONSOLE_GAMES : []).slice(0, hasPc ? 4 : 8)];
            const all = moreGames ? every : every.filter((g) => top.includes(g) || a.games.includes(g));
            return (
              <div className="mt-3 flex flex-wrap gap-2">
                {all.map((g) => {
                  const on = a.games.includes(g);
                  return <button key={g} type="button" aria-pressed={on} className={cn(chip(on), 'min-h-10 px-3 text-caption')} onClick={() => update((x) => ({ ...x, games: on ? x.games.filter((y) => y !== g) : [...x.games, g] }))}>{on && <Check className="mr-1 inline h-4 w-4" />}{g}</button>;
                })}
                {!moreGames && <button type="button" onClick={() => setMoreGames(true)} className="inline-flex min-h-10 items-center gap-1 rounded-full border border-dashed border-primary px-3 text-caption font-semibold text-primary-dark"><Plus className="h-4 w-4" /> More games</button>}
              </div>
            );
          })()}
          {moreGames && <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const g = customGame.trim(); if (g && !a.games.includes(g)) update((x) => ({ ...x, games: [...x.games, g] })); setCustomGame(''); }}>
            <input aria-label="Add another game" className={input} placeholder="Another game? Type it" value={customGame} onChange={(e) => setCustomGame(e.target.value)} />
            <button type="submit" className="h-12 shrink-0 rounded-xl border border-border bg-card px-4 text-body font-semibold text-text-primary">Add</button>
          </form>}
          <GamePricing a={a} have={have} canGta6={canGta6} update={update} tip={tip('gta6')} />
          </div>}
          <p className="text-body font-bold text-text-primary">What your place has</p>
          <div className="mb-5 mt-2 grid grid-cols-4 gap-2">
            {AMENITIES.map(([v, t]) => {
              const on = a.amenities.includes(v);
              const Icon = AMENITY_ICON[v];
              return (
                <button key={v} type="button" aria-pressed={on} onClick={() => update((x) => ({ ...x, amenities: on ? x.amenities.filter((y) => y !== v) : [...x.amenities, v] }))}
                  className={cn('relative flex h-[72px] flex-col items-center justify-center gap-1 rounded-2xl px-0.5 text-center', on ? 'border-2 border-primary bg-primary/5' : 'border border-border bg-card active:bg-surface')}>
                  <Icon className={cn('h-5 w-5', on ? 'text-primary' : 'text-text-primary')} />
                  <span className="text-[11px] font-semibold leading-tight text-text-primary">{t}</span>
                  {on && <span className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-primary text-white"><Check className="h-3 w-3" /></span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {s === 'photos' && (
        <div className="mt-2">
          <p className="text-body text-text-secondary">Tap a box, pick from your gallery. {data.photosWeHave > 0 && `We already have ${data.photosWeHave}.`}</p>
          <input ref={fileInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void onFiles(e.target.files); e.target.value = ''; }} />
          <div className="mt-3 grid grid-cols-2 gap-2">
            {PHOTO_SLOTS.filter((p) => !have.length || a.photos.some((x) => x.category === p.cat) || (PHOTO_FOR[p.cat] ? have.some((i) => PHOTO_FOR[p.cat].includes(i.kind)) : true)).map((p) => {
              const mine = a.photos.filter((x) => x.category === p.cat);
              const Icon = SLOT_ICON[p.cat] ?? Camera;
              return (
                <div key={p.cat} className={cn('rounded-2xl bg-card', mine.length ? 'border-2 border-primary' : 'border border-dashed border-border')}>
                  <button type="button" aria-label={`Add photo: ${p.label}`} onClick={() => { fileFor.current = p.cat; fileInput.current?.click(); }}
                    className="flex min-h-[108px] w-full flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-center active:bg-surface">
                    <span className="relative grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-primary"><Icon className="h-5 w-5" /><span className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full bg-primary text-white"><Plus className="h-3 w-3" /></span></span>
                    <span className="text-caption font-bold leading-tight text-text-primary">{p.label}{mine.length > 0 && ` (${mine.length})`}</span>
                    <span className="text-[11px] leading-tight text-text-secondary">{p.tip}</span>
                  </button>
                  {mine.length > 0 && (
                    <div className="flex gap-1.5 overflow-x-auto px-2 pb-2">
                      {mine.map((ph) => (
                        <div key={ph.url} className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-surface">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={ph.url} alt="" className="h-full w-full object-cover" />
                          <button type="button" aria-label="Remove photo" onClick={() => update((x) => ({ ...x, photos: x.photos.filter((y) => y.url !== ph.url) }))}
                            className="absolute right-0.5 top-0.5 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white"><X className="h-4 w-4" /></button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {busyUploads > 0 && <p className="mt-3 flex items-center gap-2 text-caption text-text-secondary"><Loader2 className="h-4 w-4 animate-spin" /> Uploading {busyUploads} photo{busyUploads > 1 ? 's' : ''}…</p>}
          {sendErr && <p className="mt-3 text-caption font-semibold text-red-700" role="alert">{sendErr}</p>}
          <Skip onClick={() => go(1)}>Skip, I’ll send photos on WhatsApp</Skip>
        </div>
      )}

      {s === 'place' && (() => {
        const typed = a.mapsUrl ?? '';
        const mapsOk = !!typed && isMaps(typed);
        const find = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([data.cafe.name, a.area, data.cafe.city].filter(Boolean).join(' '))}`;
        const here = () => {
          if (!navigator.geolocation) { setGeo('error'); return; }
          setGeo('busy');
          navigator.geolocation.getCurrentPosition(
            (pos) => { update((x) => ({ ...x, mapsUrl: `https://www.google.com/maps?q=${pos.coords.latitude.toFixed(6)},${pos.coords.longitude.toFixed(6)}` })); void fillFrom({ lat: pos.coords.latitude, lng: pos.coords.longitude }); },
            () => setGeo('error'), { enableHighAccuracy: true, timeout: 15000 });
        };
        const paste = async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (t) { update((x) => ({ ...x, mapsUrl: t })); if (isMaps(t)) void fillFrom({ mapsUrl: t }); } } catch { document.getElementById('maps-link')?.focus(); } };
        return (
          <div className="mt-2 space-y-3">
            <div className="rounded-2xl border border-border bg-card p-3">
              <p className="flex items-center gap-1 text-body font-bold text-text-primary">Google Maps link {tip('maps')}</p>
              <div className="mt-2 flex gap-2">
                <input id="maps-link" aria-label="Google Maps link" inputMode="url" autoCapitalize="off" className={cn(input, 'min-w-0 flex-1', mapsOk && 'border-primary')}
                  placeholder="Paste the link here" value={typed} onChange={(e) => update((x) => ({ ...x, mapsUrl: e.target.value.trim() || null }))}
                  onBlur={() => { if (mapsOk && !(a.pincode && a.address)) void fillFrom({ mapsUrl: typed }); }} />
                <button type="button" onClick={() => void paste()} className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-caption font-semibold text-text-primary"><Clipboard className="h-4 w-4" /> Paste</button>
              </div>
              {typed && (mapsOk
                ? <p className="mt-1.5 flex items-center gap-1 text-caption font-semibold text-primary-dark">{geo === 'busy' ? <><Loader2 className="h-4 w-4 animate-spin" /> Finding your area…</> : <><Check className="h-4 w-4 shrink-0" /> {found ? `Found: ${found}` : 'Looks right'}</>}</p>
                : <p className="mt-1.5 text-caption text-amber-800">That isn’t a Google Maps link. On Google Maps tap Share, then Copy link.</p>)}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" onClick={here} disabled={geo === 'busy'} className={cn(chip(false), 'inline-flex items-center justify-center gap-1.5 px-2 text-caption')}>
                  {geo === 'busy' ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4 text-primary" />} I’m at the café
                </button>
                <a href={find} target="_blank" rel="noopener noreferrer" className={cn(chip(false), 'inline-flex items-center justify-center gap-1.5 px-2 text-caption')}>
                  <ExternalLink className="h-4 w-4 text-primary" /> Find on Maps
                </a>
              </div>
              {geo === 'error' && <p className="mt-2 text-caption text-amber-800">Couldn’t get your location. Turn location on, or paste the link.</p>}
            </div>
            <div className="grid grid-cols-[1fr_7.5rem] gap-2">
              <label className="block"><span className="mb-0.5 block text-caption font-semibold text-text-primary">Area</span>
                <input className={input} value={a.area ?? ''} placeholder="e.g. Kukatpally" onChange={(e) => update((x) => ({ ...x, area: e.target.value || null }))} /></label>
              <label className="block"><span className="mb-0.5 block text-caption font-semibold text-text-primary">PIN code</span>
                <input className={cn(input, 'px-3 font-data')} inputMode="numeric" maxLength={6} value={a.pincode ?? ''} placeholder="500072"
                  onChange={(e) => update((x) => ({ ...x, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) || null }))} /></label>
            </div>
            {a.pincode && a.pincode.length < 6 && <p className="-mt-3 text-caption text-amber-800">Type all 6 digits.</p>}
            <label className="block"><span className="mb-0.5 block text-caption font-semibold text-text-primary">Address <span className="font-normal text-text-secondary">(shop no., building, landmark)</span></span>
              <input className={input} autoComplete="street-address" value={a.address ?? ''} placeholder="e.g. 2nd floor, Sri Plaza, near Metro" onChange={(e) => update((x) => ({ ...x, address: e.target.value || null }))} /></label>
          </div>
        );
      })()}

      {s === 'place' && (
        <div className="mt-3 space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-body font-bold text-text-primary">Opening hours</p>
              <label className="flex min-h-11 items-center gap-2 text-caption font-semibold text-text-primary">
                <input type="checkbox" className="h-5 w-5 accent-[var(--color-primary,#d9442f)]" checked={a.open24h} onChange={(e) => update((x) => ({ ...x, open24h: e.target.checked }))} /> Open 24 hours
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <ClockTime label="Opens" value={a.openingTime} fallback="11:00" disabled={a.open24h} onChange={(v) => update((x) => ({ ...x, openingTime: v, open24h: false }))} />
              <ClockTime label="Closes" value={a.closingTime} fallback="23:00" disabled={a.open24h} onChange={(v) => update((x) => ({ ...x, closingTime: v, open24h: false }))} />
            </div>
            {!a.open24h && a.openingTime && a.openingTime === a.closingTime && <p className="mt-1 text-caption font-semibold text-error" role="alert">Opens and closes at the same time. Check AM and PM, or tick Open 24 hours.</p>}
          </div>
          <div>
            <p className="flex items-center gap-1 text-body font-bold text-text-primary">Which days are you closed? {tip('dayoff')}</p>
            <div className="mt-1 grid grid-cols-8 gap-1" role="group" aria-label="Days you are closed">
              {DAYS.slice(1).map((d) => { const on = offDays(a.weeklyOff).includes(d); return <button key={d} type="button" aria-label={`Closed on ${d}`} aria-pressed={on} className={cn(chip(on), 'rounded-xl px-0 text-caption')} onClick={() => update((x) => ({ ...x, weeklyOff: toggleOff(x.weeklyOff, d) }))}>{d.slice(0, 3)}</button>; })}
              <button type="button" aria-label="Open every day" aria-pressed={a.weeklyOff === 'none'} className={cn(chip(a.weeklyOff === 'none'), 'rounded-xl px-0 text-caption')} onClick={() => update((x) => ({ ...x, weeklyOff: 'none' }))}>None</button>
            </div>
          </div>
        </div>
      )}

      {s === 'contact' && (
        <div className="mt-3 space-y-5">
          <p className="text-body text-text-secondary">So KHEL-O can reach the right person about {data.cafe.name}.</p>
          <label className="block"><span className="mb-1 block text-body font-semibold text-text-primary">Your name</span>
            <input className={input} autoComplete="name" value={a.ownerName ?? ''} placeholder="e.g. Ravi" onChange={(e) => update((x) => ({ ...x, ownerName: e.target.value || null }))} /></label>
          <div>
            <p className="mb-1 text-body font-semibold text-text-primary">You are the</p>
            <div className="flex gap-2">{([['owner', 'Owner'], ['manager', 'Manager'], ['partner', 'Partner']] as const).map(([v, t]) => <button key={v} type="button" aria-pressed={a.ownerRole === v} className={chip(a.ownerRole === v)} onClick={() => update((x) => ({ ...x, ownerRole: v }))}>{t}</button>)}</div>
          </div>
          <label className="block"><span className="mb-1 block text-body font-semibold text-text-primary">WhatsApp number</span>
            <input className={cn(input, 'font-data')} inputMode="tel" autoComplete="tel" value={a.whatsapp ?? ''} placeholder="98765 43210" onChange={(e) => update((x) => ({ ...x, whatsapp: e.target.value || null }))} />
            {a.whatsapp && a.whatsapp.replace(/\D/g, '').replace(/^(91|0)/, '').length < 10 && <span className="mt-1 block text-caption text-amber-800">Type all 10 digits.</span>}</label>
          <div>
            <label className="flex min-h-11 items-center gap-3 text-body text-text-primary">
              <input type="checkbox" className="h-5 w-5 accent-[var(--color-primary,#d9442f)]" checked={a.phoneSame !== false} onChange={(e) => update((x) => ({ ...x, phoneSame: e.target.checked }))} /> I take calls on this same number
            </label>
            {a.phoneSame === false && (
              <label className="mt-2 block"><span className="mb-1 flex items-center gap-1 text-body font-semibold text-text-primary"><Phone className="h-4 w-4" aria-hidden /> Calling number</span>
                <input className={cn(input, 'font-data')} inputMode="tel" value={a.phone ?? ''} placeholder="98765 43210" onChange={(e) => update((x) => ({ ...x, phone: e.target.value || null }))} /></label>
            )}
          </div>
          <label className="block"><span className="mb-1 block text-body font-semibold text-text-primary">Instagram <span className="font-normal text-text-secondary">(optional)</span></span>
            <input className={input} autoCapitalize="off" value={a.instagram ?? ''} placeholder="@yourcafe" onChange={(e) => update((x) => ({ ...x, instagram: e.target.value || null }))} /></label>
        </div>
      )}

      <BottomBar>
        {fixing && <button type="button" onClick={() => setStep('intro')} className={ghostBtn}><ChevronLeft className="h-5 w-5" /> List</button>}
        {fixing && <button type="button" disabled={busyUploads > 0} onClick={() => { setStep(nextFix ?? 'review'); window.scrollTo({ top: 0 }); }} className={cn(primaryBtn, 'flex-1')}>{nextFix ? 'Next fix' : 'Done, check and send'} <ChevronRight className="h-5 w-5" /></button>}
        {!fixing && <button type="button" onClick={() => go(-1)} className={ghostBtn}><ChevronLeft className="h-5 w-5" /> Back</button>}
        {!fixing && <button type="button" disabled={busyUploads > 0} onClick={() => go(1)} className={cn(primaryBtn, 'flex-1')}><span className="min-w-0 truncate">{nextCard ? `Next: ${nameOf(nextCard)}` : step === 'prices' && openCard !== OFFERS ? 'Next: Offers' : idx === flow.length - 1 ? 'Review' : 'Next'}</span> <ChevronRight className="h-5 w-5" /></button>}
      </BottomBar>
      {overlays}
    </Shell>
  );
}

function Pick({ label, options, value, onPick, hint }: { label: string; options: number[]; value: number | null; onPick: (v: number | null) => void; hint?: React.ReactNode }) {
  return (
    <div className="mt-4">
      <p className="flex items-center gap-1 text-caption font-semibold text-text-secondary">{label} {hint}</p>
      <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label={label}>
        {options.map((n) => <button key={n} type="button" aria-pressed={value === n} className={cn(chip(value === n), 'w-12 px-0')} onClick={() => onPick(value === n ? null : n)}>{n}</button>)}
      </div>
    </div>
  );
}

/** Every other length a setup is sold for, in words: "30 min ₹60 · 3 hrs ₹250". */
const lengthLine = (i: OwnerItem) => [i.price15 && `15 min ₹${i.price15}`, i.price30 && `30 min ₹${i.price30}`,
  ...[...(i.packages ?? [])].filter((p) => p.price).sort((p, q) => p.hours - q.hours).map((p) => `${p.hours} hrs ₹${p.price}`)].filter(Boolean).join(' · ');

/** 15 min, 30 min, 3 hours, full day…: tap a time, its price box appears. The hour price stays the main one above. */
function LengthPrices({ i, name, info, set }: { i: OwnerItem; name: string; info: React.ReactNode; set: (p: Partial<OwnerItem>) => void }) {
  const [short, setShort] = useState({ price15: !!i.price15, price30: !!i.price30 });
  const [fresh, setFresh] = useState('');            // the box just opened gets the cursor
  const pk = i.packages ?? [];
  const full = pk.find((p) => !PACK_HOURS.includes(p.hours));
  const setPk = (next: typeof pk) => set({ packages: next });
  const togglePk = (h: number, on: boolean) => { setFresh(on ? '' : `h${h}`); setPk(on ? pk.filter((p) => p.hours !== h) : [...pk, { hours: h, price: null }]); };
  const eg = (share: number) => (i.price ? String(Math.round((i.price * share) / 10) * 10) : '');
  const box = (key: string, label: React.ReactNode, words: string, value: number | null, hint: string, onChange: (v: number | null) => void) => (
    <div key={key} className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-1.5 text-body font-semibold text-text-primary">{label}</span>
      <span className="flex items-center gap-1.5 text-body text-text-primary">₹
        <input autoFocus={fresh === key} aria-label={`${name}: price for ${words}`} inputMode="numeric" className={cn(input, 'h-11 w-28 font-data')} placeholder={hint && `e.g. ${hint}`} value={value ?? ''} onChange={(e) => onChange(num(e.target.value))} /></span>
    </div>
  );
  const shorts = ([['price15', '15 min', 0.3], ['price30', '30 min', 0.6]] as const).filter(([k]) => i.kind !== 'bowling' || k === 'price30');
  const wrong = i.price && i.price30 && i.price30 > i.price ? '30 minutes costs more than 1 hour. Please check.' : i.price15 && (i.price30 || i.price) && i.price15 > (i.price30 || i.price)! ? '15 minutes costs more than a longer time. Please check.' : '';
  const open = short.price15 || short.price30 || pk.length > 0;
  return (
    <div className="mt-3">
      <p className="flex items-center gap-1 text-caption font-semibold text-text-secondary">Do you sell other times too? {info}</p>
      <div className={cn(row, 'mt-1')} role="group" aria-label="Other times you sell">
        {shorts.map(([k, t]) => <button key={k} type="button" aria-pressed={short[k]} className={cn(chip(short[k]), 'min-h-11 shrink-0 px-3 text-caption')} onClick={() => { if (short[k]) set({ [k]: null }); setFresh(short[k] ? '' : k); setShort((s) => ({ ...s, [k]: !s[k] })); }}>{t}</button>)}
        {PACK_HOURS.map((h) => { const on = pk.some((p) => p.hours === h); return <button key={h} type="button" aria-pressed={on} className={cn(chip(on), 'min-h-11 shrink-0 px-3 text-caption')} onClick={() => togglePk(h, on)}>{h} hours</button>; })}
        <button type="button" aria-pressed={!!full} className={cn(chip(!!full), 'min-h-11 shrink-0 px-3 text-caption')} onClick={() => { setFresh(full ? '' : 'full'); setPk(full ? pk.filter((p) => p !== full) : [...pk, { hours: 10, price: null }]); }}>Full day</button>
      </div>
      {open && (
        <div className="mt-2 space-y-2 rounded-2xl bg-surface p-3">
          {shorts.filter(([k]) => short[k]).map(([k, t, share]) => box(k, t, t, i[k] ?? null, eg(share), (v) => set({ [k]: v })))}
          {PACK_HOURS.map((h) => pk.find((p) => p.hours === h)).filter((p) => !!p).map((p) => box(`h${p!.hours}`, `${p!.hours} hours`, `${p!.hours} hours`, p!.price, eg(p!.hours * 0.85), (v) => setPk(pk.map((q) => (q === p ? { ...q, price: v } : q)))))}
          {full && box('full', <>Full day <select aria-label="Hours in a full day" className={cn(input, 'h-11 w-[72px] px-2 font-data')} value={full.hours} onChange={(e) => setPk(pk.map((q) => (q === full ? { ...q, hours: Number(e.target.value) } : q)))}>
            {Array.from(new Set([6, 7, 8, 9, 10, 11, 12, full.hours])).sort((p, q) => p - q).map((h) => <option key={h} value={h}>{h} h</option>)}</select></>, 'a full day', full.price, eg((full.hours || 10) * 0.7), (v) => setPk(pk.map((q) => (q === full ? { ...q, price: v } : q))))}
          {wrong && <p className="text-caption font-semibold text-amber-800" role="alert">{wrong}</p>}
        </div>
      )}
    </div>
  );
}

/** What a group sharing one console pays, shown as the total so nobody has to work it out. */
function FriendsPrice({ i, info, set }: { i: OwnerItem; info: React.ReactNode; set: (p: Partial<OwnerItem>) => void }) {
  const p = i.price;
  const max = Math.max(2, i.controllers ?? 2);
  const more = (each: number) => (p && max > 2 ? Array.from({ length: max - 2 }, (_, n) => `${n + 3} friends ₹${p + each * (n + 2)}`).join(', ') : '');
  const rows: [PlayerMode, string, string, string][] = [
    ['same', 'Same price for the group', p && max > 2 ? `Up to ${max} friends pay ₹${p} together` : 'They split it', p ? `₹${p}` : '1 price'],
    ['per_person', 'Each friend pays full price', more(p ?? 0) || (p ? `₹${p} + ₹${p}` : 'Price × friends'), p ? `₹${p * 2}` : '2 prices'],
    ['extra', 'Small extra per friend', i.extraPlayer ? more(i.extraPlayer) || (p ? `₹${p} + ₹${i.extraPlayer}` : `+₹${i.extraPlayer}`) : 'You choose the extra', p && i.extraPlayer ? `₹${p + i.extraPlayer}` : '+ extra'],
  ];
  return (
    <div className="mt-3">
      <p className="flex items-center gap-1 text-caption font-semibold text-text-secondary">2 friends play 1 hour on one {LABEL[i.kind]}. Total they pay? {info}</p>
      <div className="mt-1 divide-y divide-border overflow-hidden rounded-2xl border border-border" role="radiogroup" aria-label="Total when 2 friends share">
        {rows.map(([m, t, sub, total]) => {
          const on = mode(i) === m;
          return (
            <button key={m} type="button" role="radio" aria-checked={on} onClick={() => set({ playerMode: m, perPerson: m === 'per_person' })} className={cn('flex min-h-[52px] w-full items-center gap-3 px-3 py-1.5 text-left', on ? 'bg-primary/5' : 'bg-card active:bg-surface')}>
              <span className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-full border-2', on ? 'border-primary' : 'border-border')}>{on && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}</span>
              <span className="min-w-0 flex-1"><span className="block text-body font-semibold leading-tight text-text-primary">{t}</span><span className="block text-caption leading-tight text-text-secondary">{sub}</span></span>
              <span className={cn('shrink-0 font-data text-h3 font-bold tabular-nums', on ? 'text-primary' : 'text-text-primary')}>{total}</span>
            </button>
          );
        })}
      </div>
      {mode(i) === 'extra' && (
        <label className="mt-2 flex items-center justify-between gap-2 text-body text-text-primary">Extra for each friend, per hour
          <span className="flex items-center gap-1.5">₹<input aria-label="Extra for each friend per hour" inputMode="numeric" className={cn(input, 'h-11 w-24 font-data')} placeholder="50" value={i.extraPlayer ?? ''} onChange={(e) => set({ extraPlayer: num(e.target.value) })} /></span>
        </label>
      )}
    </div>
  );
}

/** The games this café charges a different price for. */
const pricedGames = (a: OwnerAnswers): string[] => [...(a.gta6Price === 'different' && a.games.includes(GTA6) ? [GTA6] : []), ...(a.gamePriceNames ?? [])];

/** "Is GTA 6 the same price?", then one small price row per console. Other games only if they ask for it. */
function GamePricing({ a, have, canGta6, update, tip }: { a: OwnerAnswers; have: OwnerItem[]; canGta6: OwnerItem[]; update: (f: (x: OwnerAnswers) => OwnerAnswers) => void; tip: React.ReactNode }) {
  const [adding, setAdding] = useState(false);
  const setups = have.filter((i) => i.kind === 'pc' || CONSOLE.has(i.kind));
  const gta = a.games.includes(GTA6) && canGta6.length > 0;
  const others = a.gamePriceNames ?? [];
  const more = a.games.filter((g) => g !== GTA6 && !others.includes(g));
  const set = (id: string, g: string, p: Partial<OwnerGamePrice>) => update((x) => ({ ...x, items: x.items.map((i) => (i.id === id ? { ...i, gamePrices: { ...i.gamePrices, [g]: { price: null, ...i.gamePrices?.[g], ...p } } } : i)) }));
  const setLength = (i: OwnerItem, g: string, hours: number, price: number | null) => {
    const rest = (i.gamePrices?.[g]?.packages ?? []).filter((p) => p.hours !== hours);
    set(i.id, g, { packages: price ? [...rest, { hours, price }].sort((p, q) => p.hours - q.hours) : rest });
  };
  const box = (name: string, label: string, value: number | null | undefined, on: (v: number | null) => void) => (
    <label key={label} className="block min-w-0 text-center text-[11px] font-semibold text-text-secondary">{label}
      <input aria-label={`${name}, ${label}`} inputMode="numeric" className={cn(input, 'mt-0.5 h-11 px-1 text-center font-data')} placeholder="₹" value={value ?? ''} onChange={(e) => on(num(e.target.value))} />
    </label>
  );
  const rows = (g: string, list: OwnerItem[]) => list.map((i) => (
    <div key={i.id} className="mt-2" data-testid="game-price-row">
      <p className="text-caption font-semibold text-text-primary">{nameOf(i)}{i.price ? <span className="font-normal text-text-secondary"> · normal ₹{i.price}/hr</span> : null}</p>
      <div className="mt-1 grid grid-cols-4 gap-1.5">
        {box(`${g} on ${nameOf(i)}`, '1 hour', i.gamePrices?.[g]?.price, (v) => set(i.id, g, { price: v }))}
        {box(`${g} on ${nameOf(i)}`, '30 min', i.gamePrices?.[g]?.price30, (v) => set(i.id, g, { price30: v }))}
        {[3, 5].map((h) => box(`${g} on ${nameOf(i)}`, `${h} hours`, i.gamePrices?.[g]?.packages?.find((p) => p.hours === h)?.price, (v) => setLength(i, g, h, v)))}
      </div>
    </div>
  ));
  return (
    <>
      {gta && (
        <div className="mt-4 rounded-2xl border border-border bg-card p-3" data-testid="gta6-price">
          <p className="flex items-center gap-1 text-body font-bold text-text-primary">Is GTA 6 the same price? {tip}</p>
          <div className="mt-2 grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1" role="radiogroup" aria-label="Is GTA 6 the same price as other games">
            {([['same', 'Same price'], ['different', 'Different']] as const).map(([v, t]) => (
              <button key={v} type="button" role="radio" aria-checked={a.gta6Price === v} onClick={() => update((x) => ({ ...x, gta6Price: v }))} className={cn('min-h-11 rounded-xl px-1 text-body font-semibold', a.gta6Price === v ? 'bg-primary text-white shadow-sm' : 'text-text-primary')}>{t}</button>
            ))}
          </div>
          {a.gta6Price === 'different' && <>{rows(GTA6, canGta6)}<p className="mt-2 text-caption text-text-secondary">Only 1 hour is needed. Leave the rest empty if you don’t sell it.</p></>}
        </div>
      )}
      {others.map((g) => (
        <div key={g} className="mt-3 rounded-2xl border border-border bg-card p-3">
          <div className="flex items-center justify-between">
            <p className="text-body font-bold text-text-primary">{g} price</p>
            <button type="button" aria-label={`Remove the ${g} price`} onClick={() => update((x) => ({ ...x, gamePriceNames: (x.gamePriceNames ?? []).filter((y) => y !== g) }))} className="-mr-2 -mt-1 grid h-11 w-11 place-items-center text-text-secondary"><X className="h-4 w-4" /></button>
          </div>
          {rows(g, setups)}
        </div>
      ))}
      {more.length > 0 && setups.length > 0 && !adding && <button type="button" onClick={() => setAdding(true)} className="mt-2 inline-flex min-h-11 items-center gap-1 text-caption font-semibold text-primary-dark"><Plus className="h-4 w-4" /> Another game costs different?</button>}
      {adding && (
        <div className="mt-3">
          <p className="text-caption font-semibold text-text-secondary">Which game?</p>
          <div className="mt-1 flex flex-wrap gap-2">{more.map((g) => <button key={g} type="button" className={cn(chip(false), 'min-h-10 px-3 text-caption')} onClick={() => { update((x) => ({ ...x, gamePriceNames: [...(x.gamePriceNames ?? []), g] })); setAdding(false); }}>{g}</button>)}</div>
        </div>
      )}
    </>
  );
}

/** Bowling is sold per person per game at the counter, but booked online as a whole lane for an hour. Ask for the first, suggest the second. */
function BowlingPrice({ i, set, info }: { i: OwnerItem; set: (p: Partial<OwnerItem>) => void; info: React.ReactNode }) {
  const byGame = i.chargeBy !== 'hour';
  const suggest = byGame && i.gamePrice ? i.gamePrice * GAMES_PER_LANE_HOUR : null;
  return (
    <>
      <Pick label="Most people on one lane" options={[4, 5, 6, 8, 10]} value={i.maxPlayers ?? null} onPick={(v) => set({ maxPlayers: v })} />
      <p className="mt-4 flex items-center gap-1 text-caption font-semibold text-text-secondary">How do you charge? {info}</p>
      <div className="mt-1 grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1" role="radiogroup" aria-label="How do you charge for bowling">
        {([['game', 'Per person, per game'], ['hour', 'Per lane, per hour']] as const).map(([v, t]) => (
          <button key={v} type="button" role="radio" aria-checked={byGame === (v === 'game')} onClick={() => set({ chargeBy: v, ...(v === 'hour' ? { gamePrice: null } : {}) })}
            className={cn('min-h-11 rounded-xl px-1 text-caption font-semibold', byGame === (v === 'game') ? 'bg-primary text-white shadow-sm' : 'text-text-primary')}>{t}</button>
        ))}
      </div>
      {byGame && <PriceInput label="Bowling price per person per game" unit="per person, per game" chips={[100, 150, 200, 250, 300, 400]} value={i.gamePrice ?? null} onChange={(v) => set({ gamePrice: v, chargeBy: 'game' })} />}
      {(!byGame || !!i.gamePrice || !!i.price) && (
        <div className="mt-4">
          <p className="text-caption font-semibold text-text-secondary">{byGame ? 'Price for a whole lane, for online bookings' : 'Price for a whole lane'}</p>
          {suggest && i.price !== suggest && (
            <button type="button" onClick={() => set({ price: suggest })} className="mt-2 w-full rounded-xl border border-primary bg-primary/5 px-4 py-2 text-left">
              <span className="block text-body font-bold text-primary">Use ₹{suggest.toLocaleString('en-IN')} per hour</span>
              <span className="block text-caption text-text-secondary">About {GAMES_PER_LANE_HOUR} games of ₹{i.gamePrice} fit on a lane in an hour</span>
            </button>
          )}
          <PriceInput label="Bowling price per lane per hour" chips={byGame ? [] : priceChips('bowling')} value={i.price} onChange={(v) => set({ price: v })} />
        </div>
      )}
      <p className="mt-4 text-caption font-semibold text-text-secondary">Bowling shoes</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {([['included', 'Included'], ['extra', 'Extra charge']] as const).map(([v, t]) => <button key={v} type="button" aria-pressed={i.shoes === v} className={cn(chip(i.shoes === v), 'px-4 text-caption')} onClick={() => set({ shoes: i.shoes === v ? null : v, shoePrice: null })}>{t}</button>)}
        {i.shoes === 'extra' && <span className="flex items-center gap-1 text-body text-text-primary">₹<input aria-label="Shoes price per person" inputMode="numeric" className={cn(input, 'h-11 w-20 px-3 font-data')} placeholder="50" value={i.shoePrice ?? ''} onChange={(e) => set({ shoePrice: num(e.target.value) })} /></span>}
      </div>
    </>
  );
}

function PriceInput({ label, value, onChange, chips, unit = 'per hour' }: { label: string; unit?: string; value: number | null; onChange: (v: number | null) => void; chips: number[] }) {
  return (
    <>
      <div className="mt-1.5 flex items-center gap-2">
        <span className="text-h3 font-bold text-text-primary">₹</span>
        <input aria-label={label} inputMode="numeric" className={cn(input, 'w-32 font-data text-h3 placeholder:text-body placeholder:font-sans')} placeholder={chips[2] ? `e.g. ${chips[2]}` : ''}
          value={value ?? ''} onChange={(e) => onChange(num(e.target.value))} />
        <span className="text-caption text-text-secondary">{unit}</span>
      </div>
      {chips.length > 0 && <div className={cn(row, 'mt-2')} aria-label="Quick prices">
        {chips.map((p) => <button key={p} type="button" className={cn(chip(value === p), 'min-h-10 shrink-0 px-3')} onClick={() => onChange(p)}>₹{p}</button>)}
      </div>}
    </>
  );
}

/** The phone's own clock (the one people set alarms with), shown as a clock face + the time in big type. */
function ClockTime({ label, value, fallback, onChange, disabled }: { label: string; value: string | null; fallback: string; onChange: (v: string | null) => void; disabled?: boolean }) {
  const [h, m] = (value ?? '12:00').split(':').map(Number);
  const hand = (deg: number, len: number) => ({ x2: 20 + len * Math.sin((deg * Math.PI) / 180), y2: 20 - len * Math.cos((deg * Math.PI) / 180) });
  return (
    <div className={cn('relative rounded-2xl border bg-card focus-within:ring-2 focus-within:ring-primary/40', value && !disabled ? 'border-primary' : 'border-border', disabled && 'opacity-40')}>
      <div className="flex w-full items-center gap-2 px-3 py-2" aria-hidden>
        <svg viewBox="0 0 40 40" className="h-11 w-11 shrink-0">
          <circle cx="20" cy="20" r="18" className="fill-surface stroke-border" strokeWidth="2" />
          {[0, 90, 180, 270].map((d) => { const t = hand(d, 15); const t2 = hand(d, 17); return <line key={d} x1={t.x2} y1={t.y2} x2={t2.x2} y2={t2.y2} className="stroke-text-secondary" strokeWidth="2" strokeLinecap="round" />; })}
          <line x1="20" y1="20" {...hand(((h % 12) + m / 60) * 30, 9)} className="stroke-text-primary" strokeWidth="3" strokeLinecap="round" />
          <line x1="20" y1="20" {...hand(m * 6, 13)} className={value ? 'stroke-primary' : 'stroke-text-secondary'} strokeWidth="2" strokeLinecap="round" />
          <circle cx="20" cy="20" r="2" className="fill-text-primary" />
        </svg>
        <span className="min-w-0">
          <span className="block text-caption text-text-secondary">{label}</span>
          <span className={cn('block whitespace-nowrap font-data font-bold', value ? 'text-h3' : 'text-body', value ? 'text-text-primary' : 'text-text-secondary')}>{value ? fmtTime(value) : 'Tap to set'}</span>
        </span>
      </div>
      {/* The real time input covers the whole tile, so a tap always opens the phone's own clock (Android dial, iPhone wheel),
          even where showPicker() isn't supported. */}
      <input type="time" aria-label={`${label} time`} disabled={disabled} value={value ?? ''}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-2xl text-base opacity-0 disabled:cursor-not-allowed"
        onPointerDown={(e) => { if (!e.currentTarget.value) e.currentTarget.value = fallback; }}
        onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the tap already opened it */ } }}
        onChange={(e) => onChange(e.target.value || null)}
        onBlur={(e) => { if (e.target.value && e.target.value !== value) onChange(e.target.value); }} />
    </div>
  );
}

/** A bottom sheet: how phone apps show help. */
function Sheet({ title, onClose, children, cta = 'Got it' }: { title: string; onClose: () => void; children: React.ReactNode; cta?: string }) {
  const panel = useRef<HTMLDivElement>(null);
  useSheetHabits(panel, true, onClose);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose} role="presentation">
      <div ref={panel} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="mx-auto w-full max-w-lg animate-fade-in-up rounded-t-3xl bg-card px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-3 shadow-overlay">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-border" aria-hidden />
        <div className="flex items-start justify-between gap-3">
          <p className="font-heading text-h3 font-bold text-text-primary">{title}</p>
          <button type="button" aria-label="Close" onClick={onClose} className="-mr-2 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-text-secondary active:bg-surface"><X className="h-5 w-5" /></button>
        </div>
        <div className="mt-3">{children}</div>
        <button type="button" onClick={onClose} className={cn(primaryBtn, 'mt-4 w-full')}>{cta}</button>
      </div>
    </div>
  );
}

/** "Show me how": 4 cards, each showing the real control it talks about. */
function Tour({ at, onAt, onClose }: { at: number; onAt: (n: number) => void; onClose: () => void }) {
  const cards: { title: string; body: string; demo: React.ReactNode }[] = [
    { title: 'Tap + for what you have', body: 'One tap for each PC or console. Tap − if you added one too many.',
      demo: <div className="flex items-center gap-2"><span className="grid h-11 w-11 place-items-center rounded-full border border-border"><Minus className="h-5 w-5" /></span><span className="grid h-11 w-14 place-items-center rounded-xl border border-border font-data text-h3">3</span><span className="grid h-11 w-11 animate-guide-ring place-items-center rounded-full bg-primary text-white"><Plus className="h-5 w-5" /></span></div> },
    { title: 'Tap a price', body: 'Or type your own. Swipe the row to see more prices.',
      demo: <div className="flex gap-2">{[80, 100, 120].map((p) => <span key={p} className={chip(p === 100)}>₹{p}</span>)}</div> },
    { title: 'Set times like an alarm', body: 'Tap the clock. Your phone’s own clock opens.',
      demo: <div className="pointer-events-none w-44"><ClockTime label="Opens" value="11:00" fallback="11:00" onChange={() => undefined} /></div> },
    { title: 'Skip anything. It saves itself.', body: 'Don’t know something? Go Next. Tap ⓘ or Help on any screen if a word is confusing. You can close and come back.',
      demo: <div className="flex items-center gap-2 text-caption text-text-secondary"><Check className="h-5 w-5 text-primary" /> Saved</div> },
  ];
  const c = cards[at];
  const last = at === cards.length - 1;
  return (
    <Sheet title={`${at + 1} of ${cards.length}: ${c.title}`} onClose={onClose}>
      <div className="grid min-h-24 place-items-center rounded-2xl bg-surface p-4" aria-hidden>{c.demo}</div>
      <p className="mt-3 text-body text-text-primary">{c.body}</p>
      <div className="mt-3 flex items-center justify-between">
        <div className="flex gap-1.5" aria-hidden>{cards.map((_, i) => <span key={i} className={cn('h-2 rounded-full transition-all', i === at ? 'w-6 bg-primary' : 'w-2 bg-border')} />)}</div>
        {!last && <button type="button" onClick={() => onAt(at + 1)} className="inline-flex h-11 items-center gap-1 rounded-full px-4 text-body font-semibold text-primary">Next tip <ChevronRight className="h-4 w-4" /></button>}
      </div>
    </Sheet>
  );
}

function Summary({ a }: { a: OwnerAnswers }) {
  const have = a.items.filter((i) => i.qty > 0);
  const sp = new Set(a.specials ?? []);
  const line = (i: OwnerItem) => `${i.qty} ${nameOf(i)}${modelWord(i) ? ` [${modelWord(i)}]` : ''}${i.kind === 'bowling' ? ` lane${i.qty > 1 ? 's' : ''}` : ''}${i.price ? ` (₹${i.price}/hr${i.kind === 'bowling' ? ` a lane${i.gamePrice ? `, ₹${i.gamePrice} per person per game` : ''}` : ''}${mode(i) === 'per_person' ? ' per player' : mode(i) === 'extra' && i.extraPlayer ? `, 2nd player +₹${i.extraPlayer}` : ''})` : ''}`;
  const specials = SPECIALS.filter((x) => sp.has(x.key)).map((x) => x.label);
  const gamePrices = have.flatMap((i) => pricedGames(a).filter((g) => i.gamePrices?.[g]?.price).map((g) => `${g} on ${nameOf(i)}: ₹${i.gamePrices![g].price}/hr`));
  const lengths = have.filter((i) => lengthLine(i)).map((i) => `${nameOf(i)}: ${lengthLine(i)}`);
  const rows: [string, string][] = [
    ['You have', have.length ? have.map(line).join(', ') : '—'],
    ['Special prices', specials.length ? specials.join(', ') : 'None'],
    ...(gamePrices.length ? [['Game prices', gamePrices.join('; ')] as [string, string]] : a.gta6Price === 'same' && a.games.includes(GTA6) ? [['GTA 6', 'Same price as other games'] as [string, string]] : []),
    ['Other times', lengths.length ? lengths.join('; ') : 'Only by the hour'],
    ['Games', a.games.length ? a.games.join(', ') : '—'],
    ['Open', a.open24h ? '24 hours' : a.openingTime && a.closingTime ? `${fmtTime(a.openingTime)} – ${fmtTime(a.closingTime)}` : '—'],
    ['Day off', a.weeklyOff ? (a.weeklyOff === 'none' ? 'No day off' : offDays(a.weeklyOff).map((d) => d.slice(0, 3)).join(', ')) : '—'],
    ['Where', [a.address, a.area, a.pincode].filter(Boolean).join(', ') || '—'],
    ['Maps link', a.mapsUrl ? 'Added' : '—'],
    ['Photos', String(a.photos.length)],
    ['Contact', [a.ownerName, a.whatsapp && `WhatsApp ${a.whatsapp}`, a.phoneSame === false && a.phone ? `Call ${a.phone}` : null].filter(Boolean).join(' · ') || '—'],
    ['By time', a.timePrices?.on && a.timePrices.slots.length ? a.timePrices.slots.map((t) => `${fmtTime(t.start)}–${fmtTime(t.end)}`).join(', ') : 'Same all day'],
  ];
  return (
    <dl className="mt-5 divide-y divide-border rounded-2xl border border-border bg-card">
      {rows.map(([k, v]) => <div key={k} className="flex gap-3 p-3"><dt className="w-24 shrink-0 text-caption text-text-secondary">{k}</dt><dd className="min-w-0 flex-1 text-body text-text-primary">{v}</dd></div>)}
    </dl>
  );
}

function Progress({ at, of, save, children }: { at: number; of: number; save: string; children?: React.ReactNode }) {
  return (
    <div>
      <div className="flex min-h-10 items-center justify-between gap-2 text-caption text-text-secondary">
        <span className="min-w-0">Step {at} of {of}<span aria-live="polite" className={cn(save === 'error' && 'font-semibold text-red-700')}>{save === 'saving' ? ' · Saving…' : save === 'saved' ? ' · Saved' : save === 'error' ? ' · Not saved: check internet' : ''}</span></span>
        {children && <span className="flex shrink-0 items-center gap-1.5">{children}</span>}
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.round((at / of) * 100)}%` }} /></div>
    </div>
  );
}

function BottomBar({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="h-[60px]" aria-hidden />
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center gap-2">{children}</div>
      </div>
    </>
  );
}

/** One thing KHEL-O asked for: go and do it, or say why not. Never a dead end. */
function FixRow({ note, reply, onReply, onFix }: { note: FixNote; reply: string; onReply: (v: string) => void; onFix: () => void }) {
  const [open, setOpen] = useState(!!reply);
  return (
    <li className="py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 break-words text-body font-semibold text-amber-950">{plainAsk(note.message)}</span>
        <button type="button" onClick={onFix} aria-label={`Fix: ${plainAsk(note.message)}`} className="h-11 shrink-0 rounded-full bg-white px-5 text-caption font-bold text-amber-900 shadow-sm">Fix</button>
      </div>
      {open ? (
        <label className="mt-1 block text-caption text-amber-900">Why not?
          <input className={cn(input, 'mt-1')} maxLength={300} placeholder="e.g. We don’t have a printed menu" value={reply} onChange={(e) => onReply(e.target.value)} />
        </label>
      ) : <button type="button" onClick={() => setOpen(true)} className="min-h-11 text-caption font-semibold text-amber-900 underline underline-offset-4">Can’t do this</button>}
    </li>
  );
}

/** Published before its owner ever signed in: they ask for the dashboard here and KHEL-O checks it's them. */
function ClaimCafe({ token }: { token: string }) {
  const user = useAuthStore((s) => s.user);
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [msg, setMsg] = useState('');
  const ask = async () => {
    setState('busy'); setMsg('');
    try { await claimCafe(token); setState('done'); } catch (e) { setState('idle'); setMsg((e as ApiError)?.message || 'Couldn’t send. Try again.'); }
  };
  if (state === 'done') return <p role="status" className="mt-5 rounded-2xl bg-surface p-4 text-body text-text-primary">Got it. We’ll check it’s your café and open your dashboard. You’ll get a message.</p>;
  return (
    <div className="mt-5">
      <p className="text-body font-semibold text-text-primary">Is this your café? Get your dashboard to manage bookings and prices.</p>
      {user ? <button type="button" disabled={state === 'busy'} onClick={() => void ask()} className={cn(primaryBtn, 'mt-3 w-full')}>Yes, it’s my café</button>
        : <div className="mt-3 w-full"><GoogleSignInButton onSuccess={() => void ask()} onError={setMsg} inAppKeeps="Come back to this page and tap again." /></div>}
      {msg && <p role="alert" className="mt-2 text-caption text-red-700">{msg}</p>}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-3">{children}</div>;
}

/** A first draft of "About" from what the owner already told us. They can change every word. */
function about(a: OwnerAnswers, cafe: OwnerFormData['cafe']): string {
  const have = a.items.filter((i) => i.qty > 0);
  const pcs = have.filter((i) => i.kind === 'pc');
  const parts: string[] = [];
  const pcQty = pcs.reduce((t, i) => t + i.qty, 0);
  if (pcQty) {
    const gpu = pcs.map((i) => i.gpu).find(Boolean); const hz = pcs.map((i) => i.hz).find(Boolean);
    const bits = [...Array.from(new Set(pcs.filter((i) => !plain(i)).map((i) => i.name!.trim()))), gpu, hz && `${hz} Hz`].filter(Boolean);
    parts.push(`${pcQty} gaming PC${pcQty > 1 ? 's' : ''}${bits.length ? ` (${bits.join(', ')})` : ''}`);
  }
  // One phrase per kind: "5 PS5s (Bean bag, Sofa / recliner)", never one per type.
  have.filter((i) => i.kind === 'custom').forEach((i) => parts.push(`${i.qty} ${i.name}`));
  [...GAMING, ...EXTRA].filter((g) => g.kind !== 'pc').forEach((g) => {
    const rows = have.filter((i) => i.kind === g.kind);
    const n = rows.reduce((t, i) => t + i.qty, 0);
    if (!n) return;
    const types = Array.from(new Set(rows.flatMap((i) => [modelWord(i) !== g.label ? modelWord(i) : '', plain(i) ? '' : i.name!.trim()]).filter(Boolean)));
    const base = g.kind === 'bowling' ? 'bowling lane' : g.kind === 'pool' || g.kind === 'snooker' || g.kind === 'table_tennis' || g.kind === 'air_hockey' || g.kind === 'foosball' || g.kind === 'carrom' ? `${g.label} table` : g.label;
    parts.push(`${n} ${base}${n > 1 && !/s$/.test(base) ? 's' : ''}${types.length ? ` (${types.join(', ')})` : ''}`);
  });

  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  const where = a.area ? `${a.area}, ${cafe.city}` : cafe.city;
  const kinds = new Set(have.map((i) => i.kind));
  const gaming = have.some((i) => i.kind === 'pc' || CONSOLE.has(i.kind) || i.kind === 'vr' || i.kind === 'racing');
  const what = gaming || !have.length ? 'a gaming café' : kinds.has('bowling') ? 'a bowling alley' : kinds.has('snooker') || kinds.has('pool') ? 'a snooker and pool place' : 'a game zone';
  const out = [`${cafe.name} is ${what} in ${where}${list ? ` with ${list}` : ''}.`];
  if (a.games.length) out.push(`Play ${a.games.slice(0, 5).join(', ')} and more.`);
  const am = AMENITIES.filter(([v]) => a.amenities.includes(v)).map(([, t]) => t);
  if (am.length) out.push(`${am.join(', ')}.`);
  if (a.open24h) out.push('Open 24 hours.');
  else if (a.openingTime && a.closingTime) out.push(`Open ${fmtTime(a.openingTime)} to ${fmtTime(a.closingTime)}${a.weeklyOff === 'none' ? ', all 7 days' : ''}.`);
  out.push('Book on KHEL-O.');
  return out.join(' ').slice(0, 600);
}

/** Type a card ("3060", "rtx") and it narrows; tap to pick. Anything not in the list is kept as typed. */
function GpuPicker({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  const q = norm(value ?? '');
  const picked = !!value && GPUS.includes(value);
  const [brand, setBrand] = useState<string>(picked ? brandOf(value!) : 'NVIDIA');
  const popular = POPULAR_BY_BRAND[brand] ?? POPULAR_GPUS;
  const list = !q || picked ? (picked && brandOf(value!) === brand && !popular.includes(value!) ? [...popular, value!] : popular) : GPUS.filter((g) => norm(g).includes(q)).slice(0, 9);
  return (
    <div className="mt-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-text-secondary" aria-hidden />
        <input aria-label="Graphics card" autoCapitalize="characters" autoCorrect="off" className={cn(input, 'pl-11 pr-11', picked && 'border-primary font-semibold')}
          placeholder="Type it, e.g. 3060" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} />
        {value && <button type="button" aria-label="Clear graphics card" onClick={() => onChange(null)} className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full text-text-secondary"><X className="h-5 w-5" /></button>}
      </div>
      {(!q || picked) && <div className="mt-2 grid grid-cols-3 gap-1 rounded-2xl bg-surface p-1" role="radiogroup" aria-label="Card brand">
        {GPU_BRANDS.map((b) => <button key={b} type="button" role="radio" aria-checked={brand === b} onClick={() => setBrand(b)}
          className={cn('min-h-10 rounded-xl text-caption font-semibold', brand === b ? 'bg-primary text-white shadow-sm' : 'text-text-primary')}>{b}</button>)}
      </div>}
      <p className={cn('mt-2 text-caption text-text-secondary', (!q || picked) && 'sr-only')}>{!q || picked ? 'Popular' : list.length ? 'Tap yours' : `Not in our list. We’ll keep “${value}”.`}</p>
      {list.length > 0 && (
        <div className={cn(row, 'mt-1.5')}>
          {list.map((g) => <button key={g} type="button" aria-pressed={value === g} className={cn(chip(value === g), 'min-h-10 shrink-0 whitespace-nowrap px-3 text-caption')} onClick={() => { setBrand(brandOf(g)); onChange(value === g ? null : g); }}>{value === g && <Check className="mr-1 inline h-4 w-4" />}{g}</button>)}
        </div>
      )}
    </div>
  );
}

/** A small copy of the KHEL-O café card and page, filled with the owner's answers, so they see why each question matters. */
function CafePreview({ a, cafe, focus, page }: { a: OwnerAnswers; cafe: OwnerFormData['cafe']; focus?: Step | string; page?: boolean }) {
  const have = a.items.filter((i) => i.qty > 0);
  const prices = have.map((i) => i.price).filter((p): p is number => !!p);
  const from = prices.length ? Math.min(...prices) : null;
  const byKind = [...GAMING, ...EXTRA].map((g) => [g, have.filter((i) => i.kind === g.kind).reduce((t, i) => t + i.qty, 0)] as const).filter(([, n]) => n > 0);
  const kit = byKind.slice(0, 3).map(([g, n]) => `${n} ${g.kind === 'pc' ? (n > 1 ? 'PCs' : 'PC') : g.kind === 'bowling' ? `bowling lane${n > 1 ? 's' : ''}` : g.label}`).join(' · ');
  const photo = a.photos.find((p) => p.category !== 'price_menu')?.url;
  const on = (...st: string[]) => !!focus && st.includes(focus);
  const ring = (x: boolean) => cn('rounded-md transition-shadow', x && 'ring-2 ring-primary ring-offset-2 ring-offset-card');
  const eg = 'text-text-secondary';
  const hours = a.open24h ? 'Open 24 hours' : a.openingTime && a.closingTime ? `${fmtTime(a.openingTime)} – ${fmtTime(a.closingTime)}` : null;
  const offers = [a.specials.includes('happy') && 'Happy hours', a.specials.includes('weekend') && 'Weekend price', have.some((i) => (i.packages ?? []).some((p) => p.price)) && 'Packages', have.some((i) => i.price15 || i.price30) && '15/30 minutes',
    a.specials.includes('group') && 'Group deal', a.specials.includes('membership') && 'Pass'].filter(Boolean) as string[];
  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
        <div className={cn('relative h-32 bg-gradient-to-br from-secondary via-secondary/90 to-primary/40', on('photos') && 'ring-2 ring-inset ring-primary')}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : <span className="absolute inset-0 grid place-items-center px-4 text-center text-caption font-semibold text-white/80">Your best photo goes here</span>}
          <span className={cn('absolute bottom-0 left-0 inline-flex items-baseline gap-1 rounded-tr-xl bg-black/75 py-1 pl-2.5 pr-3 text-white', on('prices') && 'ring-2 ring-primary')}>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-white/80">Starts at</span>
            <span className="font-data text-body font-extrabold">₹{from ?? '—'}</span><span className="text-[11px] font-semibold text-white/80">/hr</span>
          </span>
        </div>
        <div className="space-y-1 px-3 py-2.5">
          <p className="font-heading text-h3 leading-tight text-text-primary">{cafe.name}</p>
          <p className={cn('flex items-center gap-1 text-caption text-text-secondary', ring(on('place')))}><MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">{a.area || <span className={eg}>Your area</span>}, {cafe.city}</span></p>
          <p className={cn('flex items-center gap-1 text-caption text-text-secondary', ring(on('have')))}><Gamepad2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{kit || 'e.g. 6 PCs · 2 PS5'}{from ? <> · from <b className="text-text-primary">₹{from}</b>/hr</> : null}</span></p>
          <p className={cn('flex items-center gap-1 text-caption text-text-secondary', ring(on('place')))}><Clock className="h-3.5 w-3.5 shrink-0" />{hours ?? 'Your timings'}</p>
        </div>
      </div>
      {page && (
        <div className="rounded-2xl border border-border bg-card p-3 text-caption text-text-secondary">
          <p className="font-semibold text-text-primary">On your café page</p>
          <ul className={cn('mt-2 space-y-1.5', ring(on('prices', 'have')))}>
            {(have.length ? have : [{ id: 'eg', kind: 'pc', qty: 6, price: 100, gpu: 'RTX 3060', hz: 144 } as OwnerItem]).slice(0, 5).map((i) => (
              <li key={i.id} className="flex justify-between gap-2">
                <span className="min-w-0"><b className="text-text-primary">{nameOf(i)}</b>{[modelWord(i), i.gpu, i.hz && `${i.hz} Hz`].filter(Boolean).map((t) => ` · ${t}`).join('')}{lengthLine(i) && <span className="block">{lengthLine(i)}</span>}</span>
                <span className="shrink-0 font-data text-text-primary">{i.price ? `₹${i.price}/hr` : '₹—'}</span>
              </li>
            ))}
          </ul>
          {(offers.length > 0 || on('prices')) && <p className={cn('mt-2', ring(on('prices')))}>Offers: {offers.join(', ') || 'Happy hours, packages…'}</p>}
          <p className={cn('mt-2', ring(on('specials')))}>Games: {a.games.slice(0, 6).join(', ') || 'Valorant, GTA V, EA FC…'}</p>
          {a.amenities.length > 0 && <p className={cn('mt-2 flex flex-wrap gap-x-3 gap-y-1', ring(on('specials')))}>{AMENITIES.filter(([v]) => a.amenities.includes(v)).map(([v, t]) => { const Icon = AMENITY_ICON[v]; return <span key={v} className="inline-flex items-center gap-1"><Icon className="h-3.5 w-3.5" />{t}</span>; })}</p>}
          <p className={cn('mt-2', ring(on('place')))}>{a.description ? (a.description.length > 160 ? `${a.description.slice(0, 157).trimEnd()}…` : a.description) : 'About your café: 2–3 lines that Google shows people searching nearby.'}</p>
          <p className={cn('mt-2 flex items-center gap-1', ring(on('place')))}><MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />{a.mapsUrl ? 'Directions on Google Maps' : 'Directions (your Maps link)'}</p>
        </div>
      )}
    </div>
  );
}

// A made-up café, always labelled as an example.
const EXAMPLE: OwnerAnswers = {
  items: [
    { id: 'e1', kind: 'pc', qty: 10, price: 80, gpu: 'RTX 3060', hz: 144 }, { id: 'e2', kind: 'ps5', qty: 3, price: 150 },
    { id: 'e3', kind: 'pool', qty: 1, price: 200, maxPlayers: 4 }, { id: 'e4', kind: 'bowling', qty: 2, price: 1200, maxPlayers: 6 },
  ],
  games: ['Valorant', 'GTA V', 'EA FC 25', 'Tekken 8'], specials: ['happy', 'packages'], happy: { days: 'weekdays', from: '11:00', to: '16:00' }, weekendDays: null, groupDeal: null, memberships: null,
  openingTime: '11:00', closingTime: '23:00', open24h: false, weeklyOff: 'none', whatsapp: null, instagram: null, ownerName: null, photos: [{ url: '/community/hands.webp', category: 'interior' }], notes: null,
  mapsUrl: 'example', address: null, area: 'Madhapur', pincode: null, description: 'Gaming café in Madhapur with 10 gaming PCs, 3 PS5, a pool table and 2 bowling lanes. AC, Wi-Fi, snacks and parking.',
  amenities: ['Air Conditioning', 'High-Speed Wi-Fi', 'Snacks & Beverages', 'Parking'],
};
const RealCard = dynamic(() => import('@/components/customer/CafeCard').then((m) => m.CafeCard), { ssr: false, loading: () => <div className="h-60 rounded-2xl bg-surface" aria-hidden /> });
const EXAMPLE_SLUG = 'xqz-hyderabad-gachibowli';
const lengthWord = (min: number) => (min >= 480 ? `Full day (${min / 60} hrs)` : `${min / 60} hrs`);
/**
 * A real café, live from the site: the very card gamers see, with today's prices, so an owner knows what they are making.
 * If it can't be loaded, the made-up example stands in.
 */
export function ExampleCafe() {
  const [full, setFull] = useState(false);
  const [card, setCard] = useState<CafeListItem | null | undefined>(undefined);
  const [tiers, setTiers] = useState<HardwareTier[]>([]);
  useEffect(() => {
    listCafes({ query: 'XQZ', limit: 5 }).then((r) => setCard(r.items.find((c) => c.slug === EXAMPLE_SLUG) ?? null)).catch(() => setCard(null));
    getCafe(EXAMPLE_SLUG).then((r) => setTiers(r.cafe.tiers ?? [])).catch(() => undefined);
  }, []);
  if (card === null) return (
    <div className="relative">
      <span className="absolute right-3 top-3 z-10 rounded-full bg-white px-3 py-1 text-caption font-bold text-text-primary shadow-sm">Example</span>
      <CafePreview a={EXAMPLE} cafe={{ name: 'Your Gaming Café', area: 'Madhapur', city: 'Hyderabad' }} />
    </div>
  );
  return (
    <div>
      {/* The real card is a link; here a tap opens the prices instead, so nobody leaves the form by accident. */}
      <div onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); if (tiers.length) setFull(true); }}>
        {card ? <RealCard cafe={card} /> : <div className="h-60 animate-pulse rounded-2xl bg-surface" aria-hidden />}
      </div>
      <button type="button" disabled={!tiers.length} onClick={() => setFull(true)} className="mt-2 inline-flex min-h-11 items-center gap-2 text-body font-semibold text-primary disabled:opacity-50"><Eye className="h-5 w-5" /> See their setups and prices</button>
      {full && card && (
        <Sheet title={card.name} onClose={() => setFull(false)}>
          <div className="max-h-[58vh] overflow-y-auto">
            <ul className="divide-y divide-border rounded-2xl border border-border">
              {tiers.filter((t) => t.isActive !== false).map((t) => {
                const other = [t.price15m && `15 min ₹${customerPrice(t.price15m)}`, t.price30m && `30 min ₹${customerPrice(t.price30m)}`,
                  ...Object.entries(t.lengthPrices ?? {}).sort((p, q) => Number(p[0]) - Number(q[0])).map(([m, v]) => `${lengthWord(Number(m))} ₹${customerPrice(v)}`)].filter(Boolean).join(' · ');
                return (
                  <li key={t.id} className="flex items-start justify-between gap-3 p-3">
                    <span className="min-w-0"><span className="block text-body font-bold text-text-primary">{t.name}</span><span className="block text-caption text-text-secondary">{t.totalSeats} here{t.refreshRateHz ? ` · ${t.refreshRateHz} Hz` : ''}</span>
                      {other && <span className="block text-caption text-text-secondary">{other}</span>}
                      {t.activePromotion && <span className="block text-caption font-semibold text-primary-dark">{[t.activePromotion.label, t.activePromotion.when].filter(Boolean).join(' · ')}</span>}</span>
                    <span className="shrink-0 font-data text-body font-bold text-text-primary">₹{customerPrice(t.pricePerHour)}<span className="text-caption font-semibold text-text-secondary">/hr</span></span>
                  </li>
                );
              })}
            </ul>
            <a href={`/cafe/${EXAMPLE_SLUG}`} target="_blank" rel="noopener" className="mt-3 inline-flex min-h-11 items-center gap-2 text-body font-semibold text-primary"><ExternalLink className="h-5 w-5" /> Open their real page</a>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** Live: the link that sends people from Google Maps straight to the café's own booking page. */
function MapsWebsiteCard({ token, url, done }: { token: string; url: string; done: boolean }) {
  const [copied, setCopied] = useState(false);
  const [added, setAdded] = useState(done);
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); } };
  return (
    <section className="mt-4 space-y-3 rounded-2xl border border-primary bg-card p-4" aria-label="Add your link to Google Maps">
      <p className="font-heading text-h3 font-bold text-text-primary">Get bookings from Google Maps</p>
      <p className="text-caption text-text-secondary">Put your KHEL-O page as the website on your Google Maps listing. People who find you there can then book in a tap.</p>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 select-all truncate rounded-xl bg-surface px-3 py-3 text-caption text-text-primary">{url}</p>
        <button type="button" onClick={() => void copy()} className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 text-caption font-bold text-white">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy'}</button>
      </div>
      <ol className="space-y-2 text-body text-text-primary">
        {['Open Google Maps with the Google account that manages your café', 'Open your business profile, then tap Edit profile', 'Under Contact, tap Website, paste the link and save'].map((t, n) => (
          <li key={t} className="flex items-start gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/10 font-data text-caption font-bold text-primary-dark">{n + 1}</span><span className="min-w-0 pt-0.5">{t}</span></li>
        ))}
      </ol>
      <button type="button" disabled={added} onClick={() => { setAdded(true); void setOwnerDevice(token, { mapsWebsite: true }).catch(() => setAdded(false)); }} className={cn(chip(added), 'inline-flex w-full items-center justify-center gap-2')}>
        {added && <Check className="h-5 w-5" />}{added ? 'Done, thank you!' : 'I’ve added it'}
      </button>
    </section>
  );
}

/** An intern or admin filling the form for an owner should not be asked to install the owner's app on their own phone. */
const isStaff = () => { const r = useAuthStore.getState().user?.roles ?? []; return r.some((x) => (x as string) === 'admin' || (x as string) === 'intern'); };

/**
 * KHEL-O on their home screen, then alerts. With `onDone` it is a step they must do: there is no skip.
 * Many phones never tell a website that it was added (iPhone, Instagram's browser), so after the steps are shown we take their word for it.
 */
function GetTheApp({ token, live, added, onDone }: { token: string; live?: boolean; added?: boolean; onDone?: () => void }) {
  const user = useAuthStore((st) => st.user);
  const [installed, setInstalled] = useState(!!added);
  const [canPrompt, setCanPrompt] = useState(false);
  const [alerts, setAlerts] = useState<'idle' | 'busy' | 'on' | 'blocked' | 'needs-install'>('idle');
  const [howTo, setHowTo] = useState(false);
  const [copied, setCopied] = useState(false);
  const platform = typeof window === 'undefined' ? 'desktop' : detectPlatform();
  const inApp = typeof navigator !== 'undefined' && /Instagram|FBAN|FBAV|FB_IAB/.test(navigator.userAgent);
  useEffect(() => {
    const sync = () => { const now = isInstalled(); if (now) void setOwnerDevice(token, { installed: true }).catch(() => undefined); setInstalled((v) => v || now); setCanPrompt(canPromptInstall()); };
    sync();
    const off = subscribeInstall(sync);
    void resolvePushState().then((p) => { if (p === 'granted') setAlerts('on'); else if (p === 'denied') setAlerts('blocked'); else if (p === 'needs-install') setAlerts('needs-install'); });
    return off;
  }, [token]);
  useEffect(() => { if (alerts === 'on') void setOwnerDevice(token, { alerts: true }).catch(() => undefined); }, [alerts, token]);
  const install = async () => {
    if (canPrompt && await promptInstall()) { setInstalled(true); void setOwnerDevice(token, { installed: true }).catch(() => undefined); return; }
    setHowTo(true);
  };
  const said = () => { setInstalled(true); void setOwnerDevice(token, { installSaid: true }).catch(() => undefined); };
  const turnOn = async () => {
    setAlerts('busy');
    try { const r = await enablePush(); setAlerts(r === 'granted' ? 'on' : r === 'denied' ? 'blocked' : 'needs-install'); } catch { setAlerts('idle'); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(window.location.href); setCopied(true); } catch { setCopied(false); } };
  const steps = inApp ? ['Tap the ⋯ menu at the top', `Tap “Open in ${platform === 'ios' ? 'Safari' : 'Chrome'}”`, 'Then add KHEL-O to your home screen from there']
    : platform === 'ios' ? ['Tap the Share button (square with an arrow)', 'Scroll down and tap “Add to Home Screen”', 'Tap “Add” at the top']
    : platform === 'android' ? ['Tap the ⋮ menu at the top right', 'Tap “Add to Home screen” or “Install app”', 'Tap “Install” or “Add”']
    : ['Copy this link and open it on your phone', 'Add KHEL-O to your home screen there'];
  return (
    <section className="mt-4 space-y-3 rounded-2xl border border-border bg-card p-4" aria-label="Get the KHEL-O app">
      <p className="font-heading text-h3 font-bold text-text-primary">{live ? 'Know the moment someone books' : 'Get a message when we reply'}</p>
      <p className="text-caption text-text-secondary">{live ? 'Your bookings show up like any other notification.' : 'If we need a change, or your café goes live, you see it right away.'}</p>
      {(onDone || !installed) && (
        <button type="button" onClick={() => void install()} disabled={installed} className={cn(installed ? chip(true) : primaryBtn, 'inline-flex w-full items-center justify-center gap-2')}>
          {installed ? <><Check className="h-5 w-5" /> KHEL-O is on your phone</> : <><Smartphone className="h-5 w-5" /> Add KHEL-O to my phone</>}
        </button>
      )}
      {howTo && !installed && (
        <div className="rounded-xl bg-surface p-3">
          <ol className="space-y-2 text-body text-text-primary">
            {steps.map((t, n) => <li key={t} className="flex items-start gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-card font-data text-caption font-bold text-primary-dark">{n + 1}</span><span className="min-w-0 pt-0.5">{t}</span></li>)}
          </ol>
          {(platform === 'desktop' || inApp) && <button type="button" onClick={() => void copy()} className={cn(chip(copied), 'mt-3 inline-flex w-full items-center justify-center gap-2')}>{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? 'Link copied' : 'Copy my link'}</button>}
          <button type="button" onClick={said} className={cn(chip(false), 'mt-3 w-full')}>I’ve added it</button>
        </div>
      )}
      {user && (installed || !onDone) ? (
        <button type="button" onClick={() => void turnOn()} disabled={alerts === 'on' || alerts === 'busy'} className={cn(chip(alerts === 'on'), 'inline-flex w-full items-center justify-center gap-2')}>
          {alerts === 'busy' ? <Loader2 className="h-5 w-5 animate-spin" /> : alerts === 'on' ? <Check className="h-5 w-5" /> : <BellRing className="h-5 w-5 text-primary" />}
          {alerts === 'on' ? 'Alerts are on' : 'Turn on alerts'}
        </button>
      ) : null}
      {alerts === 'blocked' && <p className="text-caption text-amber-800">Alerts are blocked in your phone’s settings for this site. We’ll message you on WhatsApp instead.</p>}
      {alerts === 'needs-install' && installed && <p className="text-caption text-text-secondary">On iPhone, open KHEL-O from your home screen to turn on alerts.</p>}
      {onDone && <button type="button" disabled={!installed} onClick={onDone} className={cn(primaryBtn, 'w-full')}>Finish <ChevronRight className="h-5 w-5" /></button>}
    </section>
  );
}
