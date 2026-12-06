import { apiClient, call } from './client';
import { getDeviceId } from '@/lib/communityJoin';

/** "Count me in for the next tournament". One list for every game. */

export async function amIInterested(game: string): Promise<{ in: boolean }> {
  return call(() => apiClient.get('/api/v1/tournaments/interest/me', { params: { game } }));
}

export async function countMeIn(body: { game: string; source: string; email?: string; phone?: string }): Promise<{ in: boolean }> {
  return call(() => apiClient.post('/api/v1/tournaments/interest', { ...body, deviceId: getDeviceId() }));
}

export interface InterestRow { id: string; name: string | null; email: string | null; phone: string | null; game: string; source: string | null; createdAt: string }

export async function adminInterest(game?: string): Promise<{ total: number; items: InterestRow[] }> {
  return call(() => apiClient.get('/api/v1/admin/tournament-interest', { params: game ? { game } : {} }));
}

export async function downloadInterestCsv(game?: string): Promise<void> {
  const res = await apiClient.get('/api/v1/admin/tournament-interest/export.csv', { params: game ? { game } : {}, responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'next-tournament-list.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
