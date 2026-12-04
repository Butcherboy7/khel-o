import { apiClient, call, getApiUrl } from './client';

/** Careers: public applications with a PDF résumé, and the admin inbox. See backend app/api/v1/careers.py. */

export type Level = 'native' | 'fluent' | 'basic';
export type ApplicationStatus = 'new' | 'shortlisted' | 'interview' | 'hired' | 'rejected';

export interface ApplyBody {
  roleSlug: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  englishLevel: Level;
  hindiLevel: Level;
  knowsTelugu: boolean;
  linkedinUrl?: string;
  why: string;
  resumeName: string;
  resumeBase64: string;
  source?: string;
  visitor?: string;
  formTicket?: string;
  website?: string;
}

export interface ApplicationRow {
  id: string;
  roleSlug: string;
  roleTitle: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  englishLevel: Level;
  hindiLevel: Level;
  knowsTelugu: boolean;
  linkedinUrl: string | null;
  why: string;
  resumeName: string;
  resumeSize: number;
  fitScore: number | null;
  fitLabel: string | null;
  fitNotes: string[];
  status: ApplicationStatus;
  adminNote: string | null;
  source: string | null;
  createdAt: string;
}

export async function applyForRole(body: ApplyBody): Promise<{ received: boolean }> {
  return call(() => apiClient.post('/api/v1/careers/apply', body, { timeout: 60_000 }));
}

export async function getApplications(): Promise<{ total: number; items: ApplicationRow[] }> {
  return call(() => apiClient.get('/api/v1/admin/careers'));
}

export interface VisitorRow {
  id: string; firstSeen: string; lastSeen: string; opens: number; stage: 'opened' | 'started' | 'left' | 'applied';
  source: string; ref: string | null; referrer: string | null; campaign: string | null; device: string | null;
  tz: string | null; lang: string | null; name: string | null; email: string | null; phone: string | null; filled: string[];
}

export async function getVisitors(): Promise<{ total: number; items: VisitorRow[] }> {
  return call(() => apiClient.get('/api/v1/admin/careers/visitors'));
}

export async function updateApplication(
  id: string,
  body: { status?: ApplicationStatus; adminNote?: string },
): Promise<ApplicationRow> {
  return call(() => apiClient.patch(`/api/v1/admin/careers/${id}`, body));
}

/** The résumé needs the admin's login, so it is fetched as a file and opened from memory. */
export async function openResume(id: string): Promise<void> {
  const res = await apiClient.get(`/api/v1/admin/careers/${id}/resume`, { responseType: 'blob' });
  const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export type ApplyStage = 'opened' | 'started' | 'left' | 'details';
export interface ActivityBody {
  roleSlug: string; stage: ApplyStage; visitor: string; ref?: string; device?: 'mobile' | 'desktop';
  name?: string; email?: string; phone?: string; filled?: string[]; internal?: boolean;
  referrer?: string; campaign?: string; tz?: string; lang?: string;
}

/**
 * Tells the founder someone opened the role, started the form, or left half-way.
 * `keepalive` lets the last one finish while the tab closes. Never throws: it must not get in the way.
 */
export function reportApplyActivity(body: ActivityBody): void {
  try {
    void fetch(`${getApiUrl()}/api/v1/careers/activity`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true,
    }).catch(() => undefined);
  } catch { /* old browser */ }
}
