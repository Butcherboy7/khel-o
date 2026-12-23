import { apiClient, call } from './client';

/** What the café owner can say they have. Consoles become setups; the rest become activities (server maps them). */
export type OwnerKind =
  | 'pc' | 'ps5' | 'ps4' | 'xbox' | 'switch' | 'other_console'
  | 'vr' | 'racing' | 'snooker' | 'pool' | 'foosball' | 'air_hockey' | 'table_tennis' | 'carrom' | 'bowling' | 'custom';

export type PlayerMode = 'same' | 'per_person' | 'extra';
export type Special = 'happy' | 'weekend' | 'packages' | 'short' | 'group' | 'membership';
export interface OwnerGamePrice { price: number | null; price30?: number | null; packages?: OwnerPackage[] }
export interface OwnerPackage { hours: number; price: number | null }
/** One row per type: a café can have two kinds of the same thing at different prices (sofa vs bean bag PS5). */
export interface OwnerItem {
  id: string; kind: OwnerKind; name?: string | null; qty: number; price: number | null;
  playerMode?: PlayerMode; perPerson?: boolean; extraPlayer?: number | null;
  weekendPrice?: number | null; happyPrice?: number | null; price15?: number | null; price30?: number | null; packages?: OwnerPackage[];
  /** The exact console ('ps5_slim', 'series_s'…), or 'not_sure'. */
  model?: string | null;
  /** Games that cost different on this setup: { 'GTA 6': { price: 250 } }. */
  gamePrices?: Record<string, OwnerGamePrice>;
  gpu?: string | null; hz?: number | null; controllers?: number | null; games?: string[];
  /** Most players on one console, and the 30-minute price for the 2nd player (co-op). */
  coopMax?: number | null; coop30?: number | null;
  /** Most people on one table or lane. */
  maxPlayers?: number | null;
  /** Racing rigs: ['own'] = separate; otherwise the consoles or PCs they are plugged into, already counted. */
  runsOn?: string[];
  /** Bowling: `price` is always one whole lane for an hour; gamePrice is what one person pays per game at the counter. */
  chargeBy?: 'game' | 'hour' | null; gamePrice?: number | null; shoes?: 'included' | 'extra' | null; shoePrice?: number | null;
}
export interface TimeSlot { start: string; end: string }
export interface TimePriceRow { weekday: number | null; weekend: number | null }
/** Prices that change by time of day (and weekday vs weekend). Shown on the café page; bookings still charge the hourly price. */
export interface TimePrices { on: boolean; weekendDifferent: boolean; slots: TimeSlot[]; prices: Record<string, TimePriceRow[]> }
export interface OwnerPhoto { url: string; category: string }
export interface OwnerAnswers {
  items: OwnerItem[]; games: string[];
  specials: Special[]; happy: { days: 'weekdays' | 'weekends' | 'all' | null; from: string | null; to: string | null };
  weekendDays: 'sat_sun' | 'fri_sun' | null; groupDeal: string | null; memberships: string | null;
  openingTime: string | null; closingTime: string | null; open24h: boolean; weeklyOff: string | null;
  whatsapp: string | null; instagram: string | null; ownerName: string | null; photos: OwnerPhoto[]; notes: string | null;
  /** Does GTA 6 cost the same as other games, and which other games cost different. */
  gta6Price?: 'same' | 'different' | null; gamePriceNames?: string[];
  ownerRole?: 'owner' | 'manager' | 'partner' | null; phone?: string | null; phoneSame?: boolean; timePrices?: TimePrices;
  /** Where the café is and what it is like: what Google and gamers search by. */
  mapsUrl: string | null; address: string | null; area: string | null; pincode: string | null; description: string | null; amenities: string[];
}
export interface OwnerFormData {
  cafe: { name: string; area: string | null; city: string };
  answers: OwnerAnswers; photosWeHave: number; submittedAt: string | null; savedAt: string | null; published: boolean;
  reviewState?: 'none' | 'submitted' | 'changes_requested' | 'published' | 'rejected' | 'approved';
  notes?: FixNote[]; fixSteps?: string[]; source?: 'intern' | 'self'; claimed?: boolean; handedOver?: boolean; internName?: string | null; rejectionReason?: string | null;
  /** Live only: the café's public page, to paste as the website on Google Maps. */
  /** They sent the fixes and we are checking them. / Published before its owner signed in: they can still ask for the dashboard. */
  fixesSent?: boolean; canClaim?: boolean;
  pageUrl?: string | null; mapsWebsiteAt?: string | null; appAdded?: boolean;
}
export interface FixNote { id?: string; step: string; message: string; by?: string; at?: string }
export interface MyApplication { cafeName: string; state: string; label: string; url: string | null; approved: boolean; handedOver: boolean; fixCount: number; fixes?: string[];
  phase: ApplicationPhase; /** Changes with each new request. */ askedAt?: string | null; /** Edited after sending, not sent again. */ unsent?: boolean; reason?: string | null; pageUrl?: string | null;
}
export type ApplicationPhase = 'filling' | 'checking' | 'fix' | 'checking_fixes' | 'approved' | 'live' | 'rejected';
export interface OwnerFormLink { url: string; message: string }

const enc = encodeURIComponent;
export const getOwnerForm = (token: string) => call<OwnerFormData>(() => apiClient.get(`/api/v1/owner-form/${enc(token)}`));
export const saveOwnerForm = (token: string, answers: OwnerAnswers) =>
  call<{ savedAt: string; missing: string[] }>(() => apiClient.put(`/api/v1/owner-form/${enc(token)}`, { answers }));
export const submitOwnerForm = (token: string, answers: OwnerAnswers, consent: boolean, replies: Record<string, string> = {}) =>
  call<{ submittedAt: string; skipped: string[] }>(() => apiClient.post(`/api/v1/owner-form/${enc(token)}/submit`, { answers, consent, replies }));
export const claimCafe = (token: string) => call<{ claimed: boolean }>(() => apiClient.post(`/api/v1/owner-form/${enc(token)}/claim`));
export const makeOwnerFormLink = (cafeId: string) => call<OwnerFormLink>(() => apiClient.post(`/api/v1/acquisition/cafes/${cafeId}/owner-form`));

export async function uploadOwnerPhoto(token: string, file: File): Promise<string> {
  const type = file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
  const { uploadUrl, publicUrl } = await call<{ uploadUrl: string; publicUrl: string }>(
    () => apiClient.post(`/api/v1/owner-form/${enc(token)}/photos/presign`, { contentType: type }));
  const res = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': type }, body: file });
  if (!res.ok) throw new Error('The photo could not be uploaded. Try again.');
  return publicUrl;
}

export const setOwnerDevice = (token: string, body: { installed?: boolean; alerts?: boolean; mapsWebsite?: boolean; installSaid?: boolean }) =>
  call<{ installedAt: string | null; alertsOnAt: string | null }>(() => apiClient.post(`/api/v1/owner-form/${enc(token)}/device`, body));
/** "I own a café": a signed-in person gets their own details form (or the one they already have). */
export const applyAsOwner = (body: { cafeName: string; city: string; area?: string; mapsUrl?: string; pincode?: string; address?: string; lat?: number; lng?: number; by?: string }) =>
  call<{ token: string; url: string; created: boolean; cafeName: string }>(() => apiClient.post('/api/v1/owner-apply', body));
export const getMyApplication = () => call<MyApplication | null>(() => apiClient.get('/api/v1/owner-apply/mine'));

export interface LocatedPlace { name: string | null; lat: number | null; lng: number | null; mapsUrl: string | null; city: string | null; area: string | null; pincode: string | null; address: string | null; found: boolean }
/** A Google Maps link or the phone's GPS point in, the café's name, area, city and pincode out. */
export const locatePlace = (body: { mapsUrl?: string; lat?: number; lng?: number }) =>
  call<LocatedPlace>(() => apiClient.post('/api/v1/owner-apply/locate', body, { timeout: 25_000 }));
/** Same lookup from inside the details form (its private link is the key, no sign-in needed). */
export const locateForForm = (token: string, body: { mapsUrl?: string; lat?: number; lng?: number }) =>
  call<LocatedPlace>(() => apiClient.post(`/api/v1/owner-form/${enc(token)}/locate`, body, { timeout: 25_000 }));
