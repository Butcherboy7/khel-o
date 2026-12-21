import { apiClient, call } from './client';

export interface ConsentState {
  /** Activity on KHEL-O is used for suggestions. Off only if they switched it off in Settings. */
  personalised: boolean;
  /** They have seen the notice (at sign-up, or on the one-time card). */
  informed: boolean;
  version: string;
}

export async function getConsent(): Promise<ConsentState> {
  return call(() => apiClient.get('/api/v1/analytics/consent'));
}

/** "Got it" on the one-time card for people who signed up before the notice existed. */
export async function acknowledgeConsent(): Promise<ConsentState> {
  return call(() => apiClient.post('/api/v1/analytics/consent', { status: 'acknowledged' }));
}

/** The activity and consent history we hold about the signed-in person (for "Download my data"). */
export async function getMyData(): Promise<unknown> {
  return call(() => apiClient.get('/api/v1/analytics/my-data'));
}

/** Settings switch. Off stops activity tracking and deletes what was stored. */
export async function setPersonalised(on: boolean): Promise<ConsentState & { deleted: number }> {
  return call(() => apiClient.put('/api/v1/analytics/consent/personalised', { on }));
}
