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
  priorExperience?: boolean;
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
  priorExperience: boolean | null;
  geo: string | null;
  emailVerified: boolean | null;
  fitScore: number | null;
  fitLabel: string | null;
  fitNotes: string[];
  status: ApplicationStatus;
  adminNote: string | null;
  source: string | null;
  createdAt: string;
  assignmentSentAt: string | null;
  videoUrl: string | null;
  videoAt: string | null;
  videoReview: Partial<Record<VideoKey, number>> | null;
  videoScore: number | null;
  whatsappAt: string | null;
}

export type VideoKey = 'clarity' | 'confidence' | 'benefit' | 'natural' | 'language';
export const VIDEO_ITEMS: { key: VideoKey; label: string }[] = [
  { key: 'clarity', label: 'Clear: said what KHEL-O is' },
  { key: 'confidence', label: 'Confident voice' },
  { key: 'benefit', label: 'Showed what the café gains' },
  { key: 'natural', label: 'Natural, not read out' },
  { key: 'language', label: 'Language fits the job' },
];

export async function applyForRole(body: ApplyBody): Promise<{ received: boolean }> {
  return call(() => apiClient.post('/api/v1/careers/apply', body, { timeout: 60_000 }));
}

/** Optional "Continue with Google" on the form: Google confirms the name and email. It does not log anyone in. */
export async function googleDetails(body: { idToken: string; roleSlug: string; visitor: string }): Promise<{ name: string; email: string }> {
  return call(() => apiClient.post('/api/v1/careers/google', body));
}

export async function getApplications(): Promise<{ total: number; items: ApplicationRow[] }> {
  return call(() => apiClient.get('/api/v1/admin/careers'));
}

export interface VisitorRow {
  id: string; firstSeen: string; lastSeen: string; opens: number; stage: 'opened' | 'started' | 'lead' | 'left' | 'applied';
  source: string; ref: string | null; referrer: string | null; campaign: string | null; device: string | null;
  tz: string | null; lang: string | null; name: string | null; email: string | null; phone: string | null; filled: string[];
  city: string | null; geo: string | null; googleVerified: boolean | null; linkedin: string | null; priorExperience: boolean | null; english: Level | null; hindi: Level | null; telugu: boolean | null; earlyScore: number | null;
}

export async function getVisitors(): Promise<{ total: number; items: VisitorRow[] }> {
  return call(() => apiClient.get('/api/v1/admin/careers/visitors'));
}

export async function updateApplication(
  id: string,
  body: { status?: ApplicationStatus; adminNote?: string; videoReview?: Partial<Record<VideoKey, number>>; whatsappSent?: boolean },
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

export type ApplyStage = 'opened' | 'started' | 'left' | 'details' | 'lead';
export interface ActivityBody {
  roleSlug: string; stage: ApplyStage; visitor: string; ref?: string; device?: 'mobile' | 'desktop';
  name?: string; email?: string; phone?: string; filled?: string[]; internal?: boolean;
  referrer?: string; campaign?: string; tz?: string; lang?: string;
  city?: string; linkedin?: string; priorExperience?: boolean; english?: Level; hindi?: Level; telugu?: boolean;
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

export async function getLetter(id: string): Promise<{ to: string; subject: string; text: string; videoPage: string }> {
  return call(() => apiClient.get(`/api/v1/admin/careers/${id}/letter`));
}

export async function resendAssignment(id: string): Promise<{ sent: boolean }> {
  return call(() => apiClient.post(`/api/v1/admin/careers/${id}/assignment`, {}));
}

/** The page in the applicant's email: who it is for, and whether a link is already saved. */
export async function getVideoPage(token: string): Promise<{ name: string; role: string; submitted: boolean; url: string | null }> {
  return call(() => apiClient.get(`/api/v1/careers/video/${encodeURIComponent(token)}`));
}

export async function submitVideo(token: string, url: string): Promise<{ received: boolean }> {
  return call(() => apiClient.post('/api/v1/careers/video', { token, url }));
}
