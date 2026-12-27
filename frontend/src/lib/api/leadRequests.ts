import { apiClient, call } from './client';
import type { OwnerIntroRow, PlayerFacts } from './adminBehaviour';

/** Booking soon (lead) cafés: a player asks us to check a slot, we phone the café, the answer comes back.
 *  No payment goes through KHEL-O: a yes gives a hold code and the player pays the café directly.
 *  See backend app/api/v1/lead_requests.py. */

export type LeadRequestState = 'requested' | 'available' | 'unavailable' | 'alternative' | 'not_joined' | 'expired' | 'cancelled';
export type PlatformPref = 'pc' | 'ps5' | 'xbox' | 'vr' | 'any';

export interface LeadRequest {
  id: string;
  reference: string;
  status: LeadRequestState;
  cafe: { id: string; name: string; slug: string | null; city: string; mapsUrl: string | null } | null;
  tier: { id: string; name: string; pricePerHour: number } | null;
  platformPref: PlatformPref;
  game: string | null;
  date: string;
  startTime: string;
  hours: number;
  seats: number;
  note: string | null;
  suggestion: string | null;
  holdCode: string | null;
  holdUntil: string | null;
  attended: boolean | null;
  /** Cafés they can book now, once we've said this one isn't on KHEL-O. */
  alternatives?: { id: string; name: string; area: string | null; path: string }[];
  createdAt: string;
  player?: { name: string; phone: string | null; email: string };
}

export interface LeadRequestBody {
  cafeId: string;
  hardwareTierId?: string;
  platformPref?: PlatformPref;
  game?: string;
  sessionDate: string;
  startTime: string;
  durationHours: number;
  seatsCount: number;
  phone?: string;
}

export const createLeadRequest = (body: LeadRequestBody): Promise<LeadRequest> =>
  call<{ request: LeadRequest }>(() => apiClient.post('/api/v1/lead-requests', body)).then((d) => d.request);

export const getLeadRequest = (id: string): Promise<LeadRequest> =>
  call<{ request: LeadRequest }>(() => apiClient.get(`/api/v1/lead-requests/${id}`)).then((d) => d.request);

export const listMyLeadRequests = (): Promise<LeadRequest[]> => call<LeadRequest[]>(() => apiClient.get('/api/v1/lead-requests/mine'));

export const cancelLeadRequest = (id: string): Promise<LeadRequest> =>
  call<{ request: LeadRequest }>(() => apiClient.post(`/api/v1/lead-requests/${id}/cancel`)).then((d) => d.request);

export const markPlayerTold = (id: string) => call<{ ok: boolean }>(() => apiClient.post(`/api/v1/admin/lead-desk/requests/${id}/told`));

export const markLeadAttended = (id: string, attended: boolean): Promise<LeadRequest> =>
  call<{ request: LeadRequest }>(() => apiClient.post(`/api/v1/lead-requests/${id}/attended`, { attended })).then((d) => d.request);

// ---------------------------------------------------------------- admin: the call desk
export type LeadStatus = 'new' | 'contacted' | 'interested' | 'onboarding' | 'joined' | 'declined' | 'dead';
export const LEAD_STATUSES: { value: LeadStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'interested', label: 'Interested' },
  { value: 'onboarding', label: 'Onboarding' },
  { value: 'joined', label: 'Joined' },
  { value: 'declined', label: 'Declined' },
  { value: 'dead', label: 'Dead end' },
];

export interface WaitingRequest {
  id: string;
  reference: string;
  date: string;
  startTime: string;
  hours: number;
  seats: number;
  platformPref: PlatformPref;
  game: string | null;
  tierId: string | null;
  player: string;
  playerId: string;
  email: string | null;
  facts: PlayerFacts | null;
  phone: string | null;
  /** WhatsApp to the player, message ready: not on KHEL-O yet, here is what you can book, which area are you in? */
  replyUrl: string | null;
  /** When that WhatsApp was last opened. */
  toldAt: string | null;
  createdAt: string;
}

export interface LeadCafeRow {
  id: string;
  name: string;
  slug: string | null;
  city: string;
  state: string;
  area: string | null;
  address: string;
  mapsUrl: string | null;
  phone: string | null;
  ownerName: string | null;
  ownerPhone: string | null;
  /** Owner names and numbers players gave us through "Know the owner?". */
  intros: OwnerIntroRow[];
  instagram: string | null;
  followers: number | null;
  website: string | null;
  leadStatus: LeadStatus;
  notes: string | null;
  sources: string[];
  games: Record<string, 'yes' | 'no' | 'unknown'>;
  rigsConfirmedAt: string | null;
  lastContactedAt: string | null;
  nextFollowUp: string | null;
  votes: number;
  goal: number;
  requests30: number;
  players30: number;
  attended30: number;
  waitingCount: number;
  waiting: WaitingRequest[];
  whatsappUrl: string | null;
  callUrl: string | null;
  pitch: string;
  hasPhone: boolean;
}

export interface LeadDesk {
  items: LeadCafeRow[];
  funnel: Record<LeadStatus, number>;
  cities: Record<string, number>;
  waiting: number;
}

export interface LeadProfilePatch {
  leadStatus?: LeadStatus;
  leadOwnerName?: string | null;
  leadOwnerPhone?: string | null;
  leadInstagram?: string | null;
  leadIgFollowers?: number | null;
  leadWebsite?: string | null;
  leadNotes?: string | null;
  leadNextFollowUp?: string | null;
  leadGames?: Record<string, 'yes' | 'no' | 'unknown'>;
  phoneNumber?: string | null;
  googleMapsUrl?: string | null;
  rigsConfirmed?: boolean;
}

export type LeadOutcome = 'available' | 'unavailable' | 'alternative' | 'no_answer' | 'not_joined';
export type CallKind = 'call_connected' | 'no_answer' | 'whatsapp_sent' | 'wrong_number' | 'note';

export const getLeadDesk = (p: { city?: string; leadStatus?: string; q?: string } = {}): Promise<LeadDesk> =>
  call<LeadDesk>(() => apiClient.get('/api/v1/admin/lead-desk', { params: p }));

export const getLeadWaitingCount = (): Promise<{ count: number }> => call<{ count: number }>(() => apiClient.get('/api/v1/admin/lead-desk/waiting-count'));

export const decideLeadRequest = (id: string, body: { outcome: LeadOutcome; note?: string; suggestion?: string }): Promise<LeadRequest> =>
  call<{ request: LeadRequest }>(() => apiClient.post(`/api/v1/admin/lead-desk/requests/${id}/decide`, body)).then((d) => d.request);

export const listAdminLeadRequests = (state: 'waiting' | 'answered' | 'all'): Promise<{ items: LeadRequest[] }> =>
  call<{ items: LeadRequest[] }>(() => apiClient.get('/api/v1/admin/lead-desk/requests', { params: { state } }));

export const adminMarkLeadAttended = (id: string, attended: boolean): Promise<LeadRequest> =>
  call<{ request: LeadRequest }>(() => apiClient.post(`/api/v1/admin/lead-desk/requests/${id}/attended`, { attended })).then((d) => d.request);

export const patchLeadCafe = (id: string, body: LeadProfilePatch): Promise<{ cafe: LeadCafeRow }> =>
  call<{ cafe: LeadCafeRow }>(() => apiClient.patch(`/api/v1/admin/lead-desk/cafes/${id}`, body));

export interface LeadLogEntry { id: string; kind: string; note: string | null; createdAt: string }
export const getLeadLog = (id: string): Promise<LeadLogEntry[]> => call<LeadLogEntry[]>(() => apiClient.get(`/api/v1/admin/lead-desk/cafes/${id}/log`));
export const addLeadLog = (id: string, body: { kind: CallKind; note?: string; nextFollowUp?: string }) =>
  call(() => apiClient.post(`/api/v1/admin/lead-desk/cafes/${id}/log`, body));

export const leadDeskCsvUrl = '/api/v1/admin/lead-desk/export.csv';

export type SetupKind = 'pc' | 'ps5' | 'ps4' | 'xbox' | 'vr' | 'other';
export interface LeadSetup {
  id?: string;
  name: string;
  kind: SetupKind;
  pricePerHour: number;
  seats: number;
  cpu?: string;
  gpu?: string;
  ram?: string;
  monitor?: string;
  refreshRateHz?: number | null;
}
export interface LeadSetups { setups: (LeadSetup & { id: string })[]; openingTime: string | null; closingTime: string | null }

export const getLeadSetups = (cafeId: string): Promise<LeadSetups> =>
  call<LeadSetups>(() => apiClient.get(`/api/v1/admin/lead-desk/cafes/${cafeId}/setups`));
export const saveLeadSetups = (cafeId: string, body: { setups: LeadSetup[]; openingTime?: string; closingTime?: string }): Promise<LeadSetups> =>
  call<LeadSetups>(() => apiClient.put(`/api/v1/admin/lead-desk/cafes/${cafeId}/setups`, body));
