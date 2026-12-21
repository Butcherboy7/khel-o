import { apiClient, call } from './client';

export interface NudgeQuestion {
  key: string;
  text: string;
  kind: 'single' | 'multi';
  options: { key: string; label: string }[];
  why: string;
}

export async function getNextNudge(bookingId: string): Promise<NudgeQuestion | null> {
  const r = await call<{ question: NudgeQuestion | null }>(() => apiClient.get('/api/v1/nudge/next', { params: { bookingId } }));
  return r.question;
}

/** answer = [] (or omitted) is a skip. */
export async function answerNudge(bookingId: string, questionKey: string, answer: string[]): Promise<void> {
  await call(() => apiClient.post('/api/v1/nudge/answer', { bookingId, questionKey, answer }));
}
