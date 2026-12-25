import type { GamePrices } from '@/types';
import { apiClient, call } from './client';

/** Admin: fix a café before or after approving it, and keep prices right. Backend: admin_cafe_edit.py. */
export interface CafeDetailsPatch {
  name?: string; phoneNumber?: string; addressLine1?: string; area?: string; city?: string; state?: string; pincode?: string;
  googleMapsUrl?: string; description?: string; openingTime?: string; closingTime?: string; removePhotos?: string[]; askFirst?: boolean;
}
export interface SetupPatch {
  pricePerHour?: number; totalSeats?: number; appBookableSeats?: number; price30m?: number | null; minBookingMinutes?: number;
  lengthPrices?: Record<string, number>; gamePrices?: GamePrices; isActive?: boolean;
}
export const editCafeDetails = (cafeId: string, body: CafeDetailsPatch) => call<{ changed: string[] }>(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/details`, body));
export const editCafeSetup = (cafeId: string, tierId: string, body: SetupPatch) => call<{ changed: string[] }>(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/tiers/${tierId}`, body));

export type Gta6Price = 'set' | 'live' | 'ended' | 'part' | 'none' | 'na';
export const GTA6_WORDS: Record<Gta6Price, string> = { set: 'GTA 6 price set', live: 'GTA 6 listing running', ended: 'GTA 6 price ended', part: 'GTA 6 price missing on one setup', none: 'No GTA 6 price', na: 'Can’t run GTA 6' };
export interface PriceUpdateItem {
  cafeId: string; name: string; area: string | null; city: string; slug: string | null; ownerName: string | null;
  phones: { label: string; number: string }[]; group: 'ask' | 'waiting' | 'done'; gta6: Gta6Price;
  gta6Listing: { price: number; endsOn: string | null; live: boolean; packages: { hours: number; price: number }[] } | null;
  setups: { id: string; name: string; prices: string; runsGta6: boolean }[];
  openingTime: string | null; closingTime: string | null;
  askedAt: string | null; checkedAt: string | null; lastChange: string | null;
}
export const getPriceUpdates = () => call<{ items: PriceUpdateItem[]; freshDays: number }>(() => apiClient.get('/api/v1/admin/price-updates'));
export const logPriceCheck = (cafeId: string, outcome: 'asked' | 'same') => call<{ ok: boolean }>(() => apiClient.post(`/api/v1/admin/cafes/${cafeId}/price-check`, { outcome }));
