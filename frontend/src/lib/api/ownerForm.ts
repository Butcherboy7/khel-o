import { apiClient, call } from './client';

/** What the café owner can say they have. Consoles become setups; the rest become activities (server maps them). */
export type OwnerKind =
  | 'pc' | 'ps5' | 'ps4' | 'xbox' | 'switch' | 'other_console'
  | 'vr' | 'racing' | 'snooker' | 'pool' | 'foosball' | 'air_hockey' | 'table_tennis' | 'carrom';

export interface OwnerItem {
  kind: OwnerKind; qty: number; price: number | null; perPerson: boolean;
  gpu?: string | null; hz?: number | null; controllers?: number | null; games?: string[];
}
export interface OwnerPhoto { url: string; category: string }
export interface OwnerAnswers {
  items: OwnerItem[]; games: string[];
  openingTime: string | null; closingTime: string | null; open24h: boolean; weeklyOff: string | null;
  whatsapp: string | null; instagram: string | null; ownerName: string | null; photos: OwnerPhoto[]; notes: string | null;
}
export interface OwnerFormData {
  cafe: { name: string; area: string | null; city: string };
  answers: OwnerAnswers; photosWeHave: number; submittedAt: string | null; savedAt: string | null; published: boolean;
}
export interface OwnerFormLink { url: string; message: string }

const enc = encodeURIComponent;
export const getOwnerForm = (token: string) => call<OwnerFormData>(() => apiClient.get(`/api/v1/owner-form/${enc(token)}`));
export const saveOwnerForm = (token: string, answers: OwnerAnswers) =>
  call<{ savedAt: string; missing: string[] }>(() => apiClient.put(`/api/v1/owner-form/${enc(token)}`, { answers }));
export const submitOwnerForm = (token: string, answers: OwnerAnswers, consent: boolean) =>
  call<{ submittedAt: string; skipped: string[] }>(() => apiClient.post(`/api/v1/owner-form/${enc(token)}/submit`, { answers, consent }));
export const makeOwnerFormLink = (cafeId: string) => call<OwnerFormLink>(() => apiClient.post(`/api/v1/acquisition/cafes/${cafeId}/owner-form`));

export async function uploadOwnerPhoto(token: string, file: File): Promise<string> {
  const type = file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
  const { uploadUrl, publicUrl } = await call<{ uploadUrl: string; publicUrl: string }>(
    () => apiClient.post(`/api/v1/owner-form/${enc(token)}/photos/presign`, { contentType: type }));
  const res = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': type }, body: file });
  if (!res.ok) throw new Error('The photo could not be uploaded. Try again.');
  return publicUrl;
}
