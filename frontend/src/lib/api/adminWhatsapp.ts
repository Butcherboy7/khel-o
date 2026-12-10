import { apiClient, call } from './client';

export interface WaSegment { key: string; label: string; description: string; total: number; withoutPhone: number; sent: number }

export interface WaPerson {
  key: string;
  userId: string | null;
  name: string;
  phone: string | null;
  hasAccount: boolean;
  status: 'new' | 'sent';
  sentAt: string | null;
  detail: string;
  tournament: string;
  cafe?: string;
  /** "Didn't finish paying" list: when they wanted to play, the amount, and the café page to send them back to. */
  when?: string;
  amount?: string;
  link?: string;
}

export interface WaOffer {
  live: boolean;
  code: string;
  percent: number;
  days: number;
  covered: number;
  needed: number;
  endsAt: string | null;
  endsText?: string;
  expired: boolean;
}

export interface WaPeople {
  items: WaPerson[];
  withoutPhone: number;
  message: string;
  noAccountMessage: string | null;
  link: string;
  offer?: WaOffer;
}

export async function waSegments(): Promise<{ items: WaSegment[] }> {
  return call(() => apiClient.get('/api/v1/admin/whatsapp/segments'));
}

export async function waPeople(segment: string): Promise<WaPeople> {
  return call(() => apiClient.get('/api/v1/admin/whatsapp/people', { params: { segment } }));
}

export async function waMarkSent(body: { segment: string; phone: string; userId?: string | null }): Promise<void> {
  await call(() => apiClient.post('/api/v1/admin/whatsapp/sent', body));
}

export async function waUnmarkSent(segment: string, phone: string): Promise<void> {
  await call(() => apiClient.delete('/api/v1/admin/whatsapp/sent', { params: { segment, phone } }));
}

export async function waTurnOnOffer(): Promise<WaOffer> {
  return call(() => apiClient.post('/api/v1/admin/whatsapp/tournament-offer'));
}
