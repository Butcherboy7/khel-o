import axios from 'axios';
import { apiClient, call } from './client';
import { getPublicEnv } from '@/lib/runtimeEnv';
import type { Review, ReviewCreateRequest, PaginatedResponse } from '@/types';

export async function createReview(body: ReviewCreateRequest): Promise<{ review: Review }> {
  return call(() => apiClient.post('/api/v1/reviews', body));
}

/** Uploads one review photo straight to storage and returns its address (JPEG, PNG or WebP). */
export async function uploadReviewPhoto(file: File): Promise<string> {
  const { uploadUrl, publicUrl } = await call<{ uploadUrl: string; publicUrl: string }>(() =>
    apiClient.post('/api/v1/reviews/photos/presign', { contentType: file.type }),
  );
  await axios.put(uploadUrl, file, { headers: { 'Content-Type': file.type } });
  return publicUrl;
}

/** Temporary admin toggle — see PlatformSetting.reviews_require_booking.
 *  When false, the "Write a review" card lets anyone submit without an
 *  eligible completed booking for the café. */
export async function getReviewSettings(): Promise<{ requireBooking: boolean }> {
  return call(() => apiClient.get('/api/v1/reviews/settings'));
}

export async function listCafeReviews(
  cafeId: string,
  params: { page?: number; limit?: number } = {},
): Promise<PaginatedResponse<Review>> {
  return call(() => apiClient.get(`/api/v1/reviews/cafe/${cafeId}`, { params }));
}

/** The reviewer edits their own review (shows an "Edited" tag after). */
export async function editReview(reviewId: string, body: { rating?: number; comment?: string }): Promise<{ review: Review }> {
  return call(() => apiClient.patch(`/api/v1/reviews/${reviewId}`, body));
}

/** Public page a customer lands on to rate the café (the QR's target). */
export function reviewLink(origin: string, cafeSlugOrId: string): string {
  return `${origin}/cafe/${cafeSlugOrId}?utm_source=qr&utm_medium=review&utm_campaign=review-${cafeSlugOrId}#write-review`;
}

/** PNG QR code that opens the café's review form. */
export function reviewQrUrl(cafeId: string): string {
  return `${getPublicEnv('NEXT_PUBLIC_API_URL', 'http://localhost:8000')}/api/v1/reviews/cafe/${cafeId}/qr.png`;
}

export async function replyToReview(reviewId: string, reply: string): Promise<{ review: Review }> {
  return call(() => apiClient.patch(`/api/v1/reviews/${reviewId}/reply`, { reply }));
}

/** Where the unkind words are in a draft, so the form can underline them. Nothing is stored. */
export async function checkKindness(text: string): Promise<{ ok: boolean; flags: { start: number; end: number }[] }> {
  return call(() => apiClient.post('/api/v1/reviews/check', { text }));
}

export interface SubjectReviews extends PaginatedResponse<Review> {
  average: number | null;
  count: number;
  cafe: { id: string; name: string; slug: string | null };
}

/** Reviews of an event (e.g. the Valorant 5v5), kept apart from the café's own. */
export async function listSubjectReviews(subject: string, params: { page?: number; limit?: number } = {}): Promise<SubjectReviews> {
  return call(() => apiClient.get(`/api/v1/reviews/subject/${encodeURIComponent(subject)}`, { params }));
}

/** The one short page to share for a café or an event. */
export function reviewPageLink(origin: string, slug: string, source = 'whatsapp'): string {
  return `${origin}/r/${slug}?utm_source=${source}&utm_medium=review&utm_campaign=review-${slug}`;
}
