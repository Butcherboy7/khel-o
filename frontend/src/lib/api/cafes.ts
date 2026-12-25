import { apiClient, call } from './client';
import type {
  CafeListItem,
  CafeDetail,
  PaginatedResponse,
  CafeCreateRequest,
  CafeUpdateRequest,
  CafeListParams,
  ActivityFacet,
} from '@/types';
import type { Taxonomy } from '@/types/taxonomy';
import type { GameCafe } from '@/lib/gameSearch';

export async function listCafes(params: CafeListParams): Promise<PaginatedResponse<CafeListItem>> {
  return call(() => apiClient.get('/api/v1/cafes', { params }));
}

/** Every café that matches, not just the first 50: Mumbai alone has more than 100. Pages are fetched side by
 *  side once the first one says how many there are. Capped at 10 pages (500) so a runaway never hangs a page. */
export async function listAllCafes(params: Omit<CafeListParams, 'page' | 'limit'>): Promise<CafeListItem[]> {
  const first = await listCafes({ ...params, limit: 50, page: 1 });
  const pages = Math.min(first.totalPages ?? 1, 10);
  if (pages <= 1) return first.items;
  const rest = await Promise.all(
    Array.from({ length: pages - 1 }, (_, i) =>
      listCafes({ ...params, limit: 50, page: i + 2 }).then((r) => r.items).catch(() => [] as CafeListItem[]),
    ),
  );
  return [...first.items, ...rest.flat()];
}

/** Cafés that list games, with the titles each lists. Small; drives the game search. */
export async function listGameCafes(): Promise<GameCafe[]> {
  return call(() => apiClient.get('/api/v1/cafes/games'));
}

/** A café whose setups run GTA 6 (PS5, PS5 Pro, Xbox Series), with its lowest GTA 6 setup price. */
export interface Gta6ApiCafe {
  id: string; slug: string | null; name: string; addressLine2: string | null; address: string | null; city: string;
  isLeadListing: boolean; price: number; openingTime: string | null; closingTime: string | null; photo: string | null;
}
export async function listGta6ApiCafes(): Promise<Gta6ApiCafe[]> {
  return call(() => apiClient.get('/api/v1/cafes/gta6'));
}

/** Activities on offer in a city (all cities when omitted), gaming first. */
export async function listActivities(city?: string): Promise<ActivityFacet[]> {
  return call(() => apiClient.get('/api/v1/cafes/activities', { params: { city } }));
}

/** Category -> Activity -> Style -> Attributes. Static, safe to cache for long. */
export async function getTaxonomy(): Promise<Taxonomy> {
  return call(() => apiClient.get('/api/v1/cafes/taxonomy'));
}

export interface CafeLive {
  openNow: boolean;
  tiers: { tierId: string; bookable: number; freeNow: number }[];
}

/** Stations free to book right now, per tier (KHEL-O bookings only). */
export interface PcStatus {
  status: 'ok' | 'closed' | 'unavailable';
  tierId: string;
  total: number | null;
  free: number | null;
  pcs: { number: number; free: boolean }[];
  asOf: string;
}

/** Logged-in only; asks the café's own software on every call. */
export async function getPcStatus(cafeId: string): Promise<PcStatus> {
  return call(() => apiClient.get(`/api/v1/cafes/${cafeId}/pc-status`));
}

export async function getCafeLive(cafeId: string): Promise<CafeLive> {
  return call(() => apiClient.get(`/api/v1/cafes/${cafeId}/live`));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isCafeUuid = (value: string) => UUID_RE.test(value);

/** Public café page path — the readable slug when the café has one. */
export const cafePath = (cafe: { id: string; slug?: string | null }) => `/cafe/${cafe.slug || cafe.id}`;

/** Accepts either a café id or its slug (what /cafe/<param> URLs carry). */
export async function getCafe(idOrSlug: string): Promise<{ cafe: CafeDetail }> {
  const path = isCafeUuid(idOrSlug) ? idOrSlug : `slug/${encodeURIComponent(idOrSlug)}`;
  return call(() => apiClient.get(`/api/v1/cafes/${path}`));
}

export async function createCafe(body: CafeCreateRequest): Promise<{ cafe: CafeDetail }> {
  return call(() => apiClient.post('/api/v1/cafes', body));
}

export async function updateCafe(cafeId: string, body: CafeUpdateRequest): Promise<{ cafe: CafeDetail }> {
  return call(() => apiClient.patch(`/api/v1/cafes/${cafeId}`, body));
}

export interface CafeAvailabilityResponse {
  appBookableSeats: number;
  remainingSeats?: number;
  bookedSlots: Array<{ startTime: string; endTime: string }>;
  /** Seats of this setup kept for a launch drop on this day. */
  /** Machines the café set aside for an event or private booking, with the reason (only when the café chose to show it). */
  keptForEvents?: Array<{ title: string; seats: number; startTime: string; endTime: string }>;
  keptForDrops?: Array<{ title: string; slug: string; game: string; seats: number; startTime: string; endTime: string }>;
}

export async function getCafeAvailability(cafeId: string, tierId: string, date: string): Promise<CafeAvailabilityResponse> {
  return call(() => apiClient.get(`/api/v1/cafes/${cafeId}/availability`, {
    params: { tier_id: tierId, date }
  }));
}
