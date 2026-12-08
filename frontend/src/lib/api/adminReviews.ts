import { apiClient, call } from './client';

export type Sentiment = 'positive' | 'neutral' | 'negative';

export interface ReviewInsights {
  cafe: { id: string; name: string; slug: string | null };
  subject: string | null;
  shareSlug: string;
  counts: Record<Sentiment, number>;
  unlabelled: number;
  average: number | null;
  blockedAttempts: number;
  items: { id: string; name: string; rating: number; comment: string | null; sentiment: Sentiment | null; isVisible: boolean; photos: string[]; createdAt: string }[];
}

export interface AskRow { userId: string | null; name: string; phone: string | null; status: 'new' | 'asked' | 'reviewed'; askedAt: string | null; lastVisit: string | null; replyNote?: string | null }
export interface AskList { cafe: { id: string; name: string; slug: string | null }; subject: string | null; items: AskRow[]; withoutPhone: number }

type Target = { cafeId?: string; subject?: string };

export async function reviewInsights(t: Target, sentiment?: Sentiment): Promise<ReviewInsights> {
  return call(() => apiClient.get('/api/v1/admin/review-insights', { params: { ...t, ...(sentiment ? { sentiment } : {}) } }));
}

export async function reviewAsks(t: Target): Promise<AskList> {
  return call(() => apiClient.get('/api/v1/admin/review-asks', { params: t }));
}

export async function markAsked(t: Target & { userId?: string | null; phone: string }): Promise<void> {
  await call(() => apiClient.post('/api/v1/admin/review-asks', t));
}

export interface AskAllRow extends AskRow { cafeId: string; cafeName: string; cafeSlug: string }
export async function reviewAsksAll(): Promise<{ items: AskAllRow[]; withoutPhone: number }> {
  return call(() => apiClient.get('/api/v1/admin/review-asks/all'));
}

/** WhatsApp replies never reach the app: paste what they wrote back and it is kept beside their name. */
export async function saveReviewReply(t: Target & { phone: string; note: string }): Promise<void> {
  await call(() => apiClient.patch('/api/v1/admin/review-asks/reply', t));
}
