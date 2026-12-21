import { apiClient, call } from './client';

export interface PersonRow {
  userId: string;
  name: string;
  city: string | null;
  signedUpAt: string;
  reason: string;
  /** Masked: 98••••3210. Use revealContact for the real number (named admins only, logged). */
  phone: string | null;
  email: string | null;
  kind: 'started_booking' | 'never_searched' | 'warm';
  tries: number;
  lastActivityAt: string | null;
  lastStep: string | null;
  bookings?: number;
  lastBookingAt?: string | null;
  idleDays?: number;
  chaseNow?: boolean;
}
export interface PeopleList {
  rows: PersonRow[];
  total: number;
  canSeeContact: boolean;
  days?: number;
  note?: string | null;
  neverSearchedSince?: string | null;
  chaseAfterDays?: number;
}
export interface TimelineEvent { at: string; type: string; text: string; device: string | null; derived: boolean }
export interface TimelineBooking { reference: string; status: string; cafe: string | null; date: string; time: string; amount: number; createdAt: string }
export interface UserNoteRow { id: string; body: string; author: string; at: string }
export interface Timeline {
  user: { userId: string; name: string; city: string | null; signedUpAt: string; phone: string | null; email: string | null; source: string | null; campaign: string | null };
  events: TimelineEvent[];
  bookings: TimelineBooking[];
  notes: UserNoteRow[];
  /** What they told us after bookings (what they play, squad size, snacks, when). */
  answers: { question: string; key: string; answer: string[]; at: string }[];
  canSeeContact: boolean;
}

export async function getDropouts(days: number): Promise<PeopleList> {
  return call(() => apiClient.get('/api/v1/admin/behaviour/dropouts', { params: { days } }));
}
export async function getWarm(order: 'recent' | 'idle', chaseOnly: boolean): Promise<PeopleList> {
  return call(() => apiClient.get('/api/v1/admin/behaviour/warm', { params: { order, chaseOnly } }));
}
export async function getTimeline(userId: string): Promise<Timeline> {
  return call(() => apiClient.get(`/api/v1/admin/behaviour/users/${userId}/timeline`));
}
/** Real phone + email. Allowed admins only; every call is written to the audit log. */
export async function revealContact(userId: string): Promise<{ phone: string | null; email: string }> {
  return call(() => apiClient.post(`/api/v1/admin/behaviour/users/${userId}/contact`));
}
export async function addNote(userId: string, body: string): Promise<{ notes: UserNoteRow[] }> {
  return call(() => apiClient.post(`/api/v1/admin/behaviour/users/${userId}/notes`, { body }));
}
