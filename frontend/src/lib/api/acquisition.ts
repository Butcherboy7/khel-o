import { apiClient, call } from './client';

/** Intern acquisition workspace. See backend app/api/v1/acquisition.py. */

export type Stage =
  | 'not_contacted' | 'research_done' | 'no_answer' | 'call_back' | 'contacted' | 'neutral' | 'info_pending' | 'info_collected'
  | 'awaiting_photos' | 'ready_for_review' | 'changes_requested' | 'published' | 'not_interested';

export const STAGES: { value: Stage; label: string }[] = [
  { value: 'not_contacted', label: 'Not contacted' },
  { value: 'research_done', label: 'Researched' },
  { value: 'no_answer', label: 'No answer' },
  { value: 'call_back', label: 'Call back' },
  { value: 'contacted', label: 'Spoke to them' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'info_pending', label: 'Interested' },
  { value: 'info_collected', label: 'Info collected' },
  { value: 'awaiting_photos', label: 'Waiting for photos' },
  { value: 'ready_for_review', label: 'Waiting for review' },
  { value: 'changes_requested', label: 'Fix and resubmit' },
  { value: 'published', label: 'Published' },
  { value: 'not_interested', label: 'Not interested' },
];

export type PriceUnit = 'per_setup_hour' | 'per_person_hour' | 'per_hour' | 'per_session' | 'per_game' | 'per_person_session';
export type PhotoSource = 'owner_provided' | 'owner_approved_public' | 'other_authorised' | 'permission_pending';
export type WsPhotoCategory = 'exterior' | 'interior' | 'pc' | 'playstation' | 'xbox' | 'vr' | 'racing' | 'other_activity' | 'food' | 'price_menu' | 'other';
export type GamingKind =
  | 'pc' | 'ps5' | 'ps5_slim' | 'ps5_pro' | 'ps4' | 'ps4_pro' | 'xbox_series_x' | 'xbox_series_s' | 'xbox_one' | 'nintendo' | 'other_console';
export type FieldStatus = 'owner_confirmed' | 'unverified' | 'unknown';

export interface Price { amount: number | null; unit: PriceUnit | null; sessionMinutes?: number | null; confirmed: boolean }
export interface Package { minutes: number; amount: number }

export interface SetupDraft {
  shortPrices?: Record<string, number> | null;
  key: string;
  tierId?: string | null;
  kind: GamingKind;
  name: string;
  quantity: number;
  specs: Record<string, string>;
  refreshRateHz?: number | null;
  controllers?: number | null;
  playersPerSetup?: number | null;
  screen?: string | null;
  games: string[];
  price: Price;
  packages: Package[];
  premiumZone?: boolean;
  isRoom?: boolean;
  fieldStatus: Record<string, FieldStatus>;
  notes?: string | null;
}

export interface ActivityDraft {
  shortPrices?: Record<string, number> | null;
  key: string;
  tierId?: string | null;
  taxonomyKey: string;
  customName?: string | null;
  quantity: number;
  attributes: Record<string, unknown>;
  price: Price;
  packages: Package[];
  fieldStatus: Record<string, FieldStatus>;
  notes?: string | null;
}

export interface PhotoDraft {
  url: string;
  category: WsPhotoCategory;
  source: PhotoSource | null;
  cover?: boolean;
  order: number;
  setupKey?: string | null;
  live?: boolean;
}

export interface ProfileDraft {
  name?: string; addressLine1?: string; area?: string; city?: string; state?: string; pincode?: string;
  googleMapsUrl?: string; phone?: string; altPhone?: string; whatsapp?: string; email?: string; website?: string; instagram?: string;
  openingTime?: string; closingTime?: string; open24h?: boolean; weeklyOff?: string; description?: string; amenities?: string[];
}

export interface PricingExtras {
  weekend?: string; peak?: string; offPeak?: string; memberships?: string; dayPass?: string; groupOffers?: string;
  taxesIncluded?: 'yes' | 'no' | 'unknown';
}

export interface Listing {
  profile: ProfileDraft;
  setups: SetupDraft[];
  activities: ActivityDraft[];
  photos: PhotoDraft[];
  pricingExtras: PricingExtras;
  ownerConfirmed: { at?: string; by?: string; what?: string[] };
}

export interface Draft {
  profile?: ProfileDraft;
  setups?: SetupDraft[];
  activities?: ActivityDraft[];
  photos?: PhotoDraft[];
  pricingExtras?: PricingExtras;
  ownerConfirmed?: Listing['ownerConfirmed'];
}

export interface Check { key: string; label: string; ok: boolean; fix: string; hint: string }
export interface Level { pct: number; checks: Check[]; ready: boolean }
export interface Readiness {
  levels: { basic: Level; verified: Level; full: Level };
  missing: (Check & { level: 'basic' | 'verified' | 'full' })[];
  basicReady: boolean;
  hasUsablePhotos: boolean;
}

export interface LogEntry { id: string; kind: string; note: string | null; meta: Record<string, unknown> | null; by: string; byId: string | null; createdAt: string }
export interface Task { id: string; cafeId: string; cafeName?: string | null; phone?: string | null; kind: string; dueAt: string; status: string; note: string | null; escalated: boolean }
export interface ReviewNote { id: string; field: string; message: string; by: string; at: string; resolved: boolean; ownerReply?: string }
export interface Research {
  mapsChecked?: boolean; instagramChecked?: boolean; phoneVerified?: boolean | null; hoursFound?: boolean; photosSeen?: boolean; notes?: string;
  onboarding?: { wantsBookings?: boolean; ownerEmail?: string; opsName?: string; opsPhone?: string; founderSpoke?: boolean };
  [k: string]: unknown;
}

/** Did the owner open their form link, and see your latest request? Our own visits aren't counted. `askKnown` is false for a request made before we kept count. */
export interface LinkOpens { sentAt: string | null; firstAt: string | null; lastAt: string | null; count: number; askedAt: string | null; askSeenAt: string | null; askKnown: boolean }
export interface OwnerBlock {
  source: 'intern' | 'self'; claimed: boolean; claimantEmail: string | null; claimantName: string | null; claimedAt: string | null; handedOverAt: string | null;
  contact: { name?: string | null; role?: string | null; whatsapp?: string | null; phone?: string | null }; claimantOwns: string | null;
  otherSubmitters: string[]; installedAt: string | null; alertsOnAt: string | null; fixedAt: string | null;
  installSaidAt?: string | null; mapsWebsiteAt?: string | null; submittedAt?: string | null; skipped?: string[]; opens?: LinkOpens;
}
export interface Workspace {
  cafe: { id: string; name: string; slug: string | null; city: string; area: string | null; isLeadListing: boolean; isActive: boolean; leadStatus: string };
  live: Omit<Listing, 'pricingExtras' | 'ownerConfirmed'>;
  draft: Draft;
  effective: Listing;
  internal: { ownerName: string | null; ownerPhone: string | null; instagram: string | null; followers: number | null; website: string | null; notes: string | null; lastContactedAt: string | null; nextFollowUp: string | null };
  record: {
    id: string; stage: Stage; stageLabel: string; interest: string | null; research: Research; reviewState: string; reviewNotes: ReviewNote[];
    ownerFeedback: { tag: string; text: string; at: string; by: string }[]; draftVersion: number; priority: number; assignedTo: string | null;
    assignedToName: string; submittedAt: string | null; publishedAt: string | null; rejectionReason: string | null; isPractice: boolean; updatedAt: string | null;
  };
  owner?: OwnerBlock;
  readiness: Readiness;
  demand: { votes: number; requests30: number; players30: number; attended30: number };
  history: LogEntry[];
  tasks: Task[];
  permissions: { canEdit: boolean; readOnlyReason: string | null; canSubmit: boolean; isAdmin: boolean };
}

export interface CafeRow {
  id: string; name: string; area: string | null; city: string; phone: string | null; whatsapp?: string | null; stage: Stage; stageLabel: string; priority: number;
  basicPct: number; verifiedPct: number; fullPct: number; lastContactedAt: string | null; nextFollowUp: string | null;
  assignedTo: string | null; assignedToName: string; reviewState: string; demand: number; votes: number; requests30: number;
  followers: number; instagram: string | null; isPractice: boolean; interest: string | null;
}
export interface CafeList { items: CafeRow[]; total: number; page: number; pageSize: number; stageCounts: Record<string, number>; allCount: number }

export interface NextCafe { id: string; name: string; area: string | null; city: string; stage: Stage; stageLabel: string; why: string }
export interface Today {
  stats: { calls: number; spoke: number; interested: number; infoCollected: number };
  assigned: number; notContacted: number; readyForReview: number; dueCount: number; overdueCount: number;
  next: NextCafe | null; continue: { id: string; name: string; area: string | null; stage: Stage; stageLabel: string }[];
  recent: { id: string; name: string; area: string | null; stage: Stage; stageLabel: string }[];
  practiceCafeId: string | null; stageCounts: Record<string, number>;
  /** Cafés the founder sent back, newest first, with the first few things to fix. */
  decisions?: { id: string; name: string; area: string | null; stage: Stage; stageLabel: string; result: 'published' | 'rejected'; reason: string | null; at: string }[];
  changesRequested?: { id: string; name: string; area: string | null; stage: Stage; stageLabel: string; notes: string[]; noteCount: number; alertsOn?: boolean; ownerFixed?: boolean; phone?: string | null }[];
}
export interface TaskGroups { groups: Record<'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'waitingOwner' | 'waitingFounder', Task[]>; dueCount: number; overdueCount: number }

export interface CallBody {
  kind: string; note?: string; callbackAt?: string; preferredTime?: string; interest?: 'interested' | 'maybe' | 'not_interested';
  reason?: string; retryInDays?: number; ownerName?: string; ownerPhone?: string;
  setups?: string; gta6?: 'yes' | 'no' | 'unsure'; photosBy?: string; competitor?: string; founderCall?: boolean; calledAt?: string;
}
export interface CallResult { logId: string; stage: Stage; stageLabel: string; readiness: Readiness; tasks: Task[]; interest: string | null }

const A = '/api/v1/acquisition';
const AA = '/api/v1/admin/acquisition';

export const getToday = () => call<Today>(() => apiClient.get(`${A}/today`));
export const getNext = (after?: string) => call<{ cafe: NextCafe | null }>(() => apiClient.get(`${A}/next`, { params: { after } }));
export const getCafes = ({ pageSize, ...p }: { stage?: string; q?: string; sort?: string; page?: number; pageSize?: number; assigned?: string }) =>
  // The server calls it page_size; "pageSize" was ignored and every list silently stopped at 50 cafés.
  call<CafeList>(() => apiClient.get(`${A}/cafes`, { params: { ...p, page_size: pageSize } }));
export const getAreas = (city: string) => call<{ items: { name: string; count: number }[] }>(() => apiClient.get(`${A}/areas`, { params: { city } }));
export const getWorkspace = (id: string) => call<Workspace>(() => apiClient.get(`${A}/cafes/${id}`));
export const getHistory = (id: string, before?: string) => call<{ items: LogEntry[] }>(() => apiClient.get(`${A}/cafes/${id}/history`, { params: { before } }));
export const patchDraft = (id: string, draftVersion: number, patch: Draft) =>
  call<{ draftVersion: number; draft: Draft; readiness: Readiness; stage: Stage; stageLabel: string; reviewState: string }>(() =>
    apiClient.patch(`${A}/cafes/${id}/draft`, { draftVersion, patch }));
export const patchInternal = (id: string, body: Record<string, unknown>) =>
  call<{ stage: Stage; stageLabel: string; readiness: Readiness; research: Research; ownerFeedback: Workspace['record']['ownerFeedback'] }>(() =>
    apiClient.patch(`${A}/cafes/${id}/internal`, body));
export const addCall = (id: string, body: CallBody) => call<CallResult>(() => apiClient.post(`${A}/cafes/${id}/calls`, body));
export const undoCall = (logId: string) => call<{ ok: boolean }>(() => apiClient.delete(`${A}/calls/${logId}`));
export const presignPhoto = (id: string, contentType: string) =>
  call<{ uploadUrl: string; publicUrl: string; key: string }>(() => apiClient.post(`${A}/cafes/${id}/photos/presign`, { contentType }));
export const submitCafe = (id: string) => call<{ reviewState: string; stage: Stage; readiness: Readiness }>(() => apiClient.post(`${A}/cafes/${id}/submit`));
export const withdrawCafe = (id: string) => call<{ reviewState: string; stage: Stage }>(() => apiClient.post(`${A}/cafes/${id}/withdraw`));
export const addCafe = (body: { name: string; area: string; city: string; state?: string; phone?: string; mapsUrl?: string; instagram?: string; force?: boolean }) =>
  call<{ id: string; name: string }>(() => apiClient.post(`${A}/cafes`, body));
export const getTasks = (scope: 'mine' | 'all' = 'mine') => call<TaskGroups>(() => apiClient.get(`${A}/tasks`, { params: { scope } }));
export const createTask = (body: { cafeId: string; kind?: string; dueAt: string; note?: string }) => call<Task>(() => apiClient.post(`${A}/tasks`, body));
export const patchTask = (id: string, body: { status?: 'done' | 'cancelled' | 'open'; dueAt?: string; escalate?: boolean; note?: string }) =>
  call<Task>(() => apiClient.patch(`${A}/tasks/${id}`, body));

/** Upload one staged photo straight to storage; returns the public URL to put in the draft. */
export async function uploadPhoto(cafeId: string, file: File): Promise<string> {
  const type = file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
  const { uploadUrl, publicUrl } = await presignPhoto(cafeId, type);
  const res = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': type }, body: file });
  if (!res.ok) throw new Error('The photo could not be uploaded. Try again.');
  return publicUrl;
}

// ---- admin
export interface Funnel { total: number; researched: number; attempted: number; reached: number; interested: number; infoCollected: number; submitted: number; published: number; onboarded: number }
export interface AttentionCard { id: string; name: string; area: string | null; city: string; stage: Stage; stageLabel: string; assignedToName: string; demand: number; submittedAt: string | null }
export interface Overview {
  funnel: Funnel; stageCounts: Record<string, number>; range: string;
  activity: { callsAttempted: number; connected: number; interested: number; infoCollected: number };
  attention: {
    waiting: AttentionCard[]; hot: AttentionCard[];
    /** Owners who said yes, with how far the details form got. */
    interested?: (AttentionCard & { form: 'filled' | 'opened' | 'sent' | 'not_sent'; source?: 'intern' | 'self'; claimed?: boolean; unassigned?: boolean; installed?: boolean; alertsOn?: boolean; fixCount?: number; formAt: string | null; skipped: string[]; phone: string | null })[]; escalated: { id: string; cafeId: string; cafeName: string; note: string | null }[];
    overdueByIntern: { internId: string; name: string; overdue: number }[]; wrongPhone: number; unassigned: number;
  };
  waitingCount: number;
}
export interface ReviewItem { id: string; name: string; area: string | null; city: string; intern: string; submittedAt: string | null; basicPct: number; verifiedPct: number; photoCount: number; pendingPhotos: number; changes: number; from?: 'intern' | 'sent' | 'fixed' | null }
export interface DiffLine { section: string; kind: 'add' | 'change' | 'remove' | 'note'; text: string }
export interface InternRow {
  id: string; name: string; email: string; isActive: boolean; assigned: number; callsAttempted: number; connected: number; connectRate: number;
  interested: number; interestRate: number; infoCollected: number; submitted: number; published: number; changesRequested: number;
  followUpsDue: number; followUpsOnTime: number; onboarded: number;
}
export interface ImportResult { applied: boolean; counts: { new: number; matched: number; skipped: number }; rows: { row: number; name: string; status: string; why?: string; matchedName?: string }[]; total: number }

export type Range = 'today' | 'week' | 'month' | 'all';
export const getOverview = (range: Range) => call<Overview>(() => apiClient.get(`${AA}/overview`, { params: { range } }));
export type JoinGroup = 'check' | 'fixing' | 'go_live' | 'send_form' | 'intro' | 'waiting';
/** One café on its way in: what is going on, what is missing, whether the owner can get a notification. */
export interface JoinCard {
  id: string; cafeId: string | null; kind: 'form' | 'application' | 'intro'; group: JoinGroup; name: string; area: string | null; city: string | null; text: string; since: string | null;
  must: string[]; nice: string[]; canPublish: boolean; ownerName: string | null; phone: string | null; signedIn: boolean; alertsOn: boolean; appAdded: boolean;
  /** Only when the owner sent it back after you asked: what you asked for, and every line they changed. */
  asked?: string[]; replies?: { ask: string; reply: string }[]; changes?: { what: string; before: string | null; after: string | null }[] | null;
  setups?: { total: number; lines: string[]; unsure: boolean } | null;
  opens?: LinkOpens | null;
  intern: string | null; internId: string | null; messagedAt: string | null; messagedBy: string | null; selfApplied: boolean; intro: { id: string; ownerName: string; phone: string; note: string | null } | null; href: string;
}
export const getJoining = () => call<{ cards: JoinCard[]; counts: Record<JoinGroup, number>; needYou: number; interns: InternPerson[] }>(() => apiClient.get(`${AA}/joining`));
/** Old sign-up page: moves the owner to the new form (their answers come along) and returns the WhatsApp text. */
export const sendNewForm = (cafeId: string) => call<{ message: string; url: string; phone: string | null; twin: string | null }>(() => apiClient.post(`${AA}/cafes/${cafeId}/new-form`));
export interface InternPerson { id: string; name: string; phone: string | null; alertsOn: boolean }
export const handToIntern = (cafeId: string, userId: string) => call<{ internId: string }>(() => apiClient.post(`${AA}/cafes/${cafeId}/hand-to/${userId}`));
export const saveInternPhone = (id: string, phone: string) => call<{ phone: string }>(() => apiClient.put(`${AA}/interns/${id}/phone`, { phone }));
/** An owner the intern should message, with exactly what to ask for. */
export interface OwnerRow { key: string; label: string; value: string | null; missing: string[] }
export interface OwnerJob {
  id: string; cafeId: string; group: 'check' | 'fixing' | 'send_form' | 'waiting'; name: string; area: string | null; city: string | null; since: string | null;
  state: 'sent_gaps' | 'fix' | 'press_send' | 'started' | 'opened' | 'not_opened' | 'send_form';
  /** To ask for now, already typed but not sent, and missing though nobody asked. */
  need: string[]; done: string[]; extra: string[]; rows: OwnerRow[];
  /** Needs her now: never asked, or asked over a day ago with no reply. */
  due: boolean; ownerName: string | null;
  /** The founder's High priority ask on this café: what to ask, and which answers are in. */
  priority: { why: string; ask: string[]; got: number[]; note: string } | null;
  /** Said yes and got the form, but never sent it: call and fill it for them. */
  callNow: boolean; saidYes: boolean; sentAt: string | null;
  phone: string | null; alertsOn: boolean; opens?: LinkOpens | null; messagedAt: string | null; messagedBy: string | null;
}
export const getOwnerJobs = () => call<{ items: OwnerJob[]; onHold: { id: string; name: string; why: string }[] }>(() => apiClient.get(`${A}/owner-jobs`));
export const savePriority = (id: string, body: { got: number[]; note: string; done?: boolean }) => call<{ done: boolean }>(() => apiClient.put(`${A}/cafes/${id}/priority`, body));
/** The WhatsApp text for the owner; also notes that they were messaged. */
export const messageOwner = (id: string) => call<{ message: string; url: string; phone: string | null }>(() => apiClient.post(`${A}/cafes/${id}/message-owner`));
export const askOwner = (id: string, items: string[], viaIntern = false, note = '') => call<{ message: string; url: string; phone: string | null; pushed: boolean }>(() => apiClient.post(`${AA}/cafes/${id}/ask`, { items, viaIntern, note }));
export const nudgeOwner = (id: string) => call<{ sent: boolean }>(() => apiClient.post(`${AA}/cafes/${id}/nudge`));
export const nudgeIntern = (id: string) => call<{ sent: boolean; text: string }>(() => apiClient.post(`${AA}/cafes/${id}/nudge-intern`));
/** The intern's reminder button: a notification to the owner naming what is still needed. */
export const internNudgesOwner = (id: string) => call<{ sent: boolean }>(() => apiClient.post(`${A}/cafes/${id}/nudge`));
export const getReviewQueue = () => call<{ items: ReviewItem[] }>(() => apiClient.get(`${AA}/review`));
export const getDiff = (id: string) => call<{ diff: DiffLine[]; draftVersion: number }>(() => apiClient.get(`${AA}/cafes/${id}/diff`));
export const publishCafe = (id: string, draftVersion: number, excludePhotoUrls: string[], owner: { handOver: boolean; ownerEmail?: string } = { handOver: false }) =>
  call<{ reviewState: string; slug: string | null; diff: DiffLine[]; published: { sections: string[]; photos: number } }>(() =>
    apiClient.post(`${AA}/cafes/${id}/publish`, { draftVersion, excludePhotoUrls, ...owner }));
/** The café is already published: give its dashboard to the person confirmed as the owner. */
export const giveDashboard = (id: string, ownerEmail: string) => call<{ handedOver: boolean; ownerEmail: string }>(() => apiClient.post(`${AA}/cafes/${id}/give-dashboard`, { ownerEmail }));
export const requestChanges = (id: string, notes: { field: string; message: string }[]) => call<{ reviewState: string }>(() => apiClient.post(`${AA}/cafes/${id}/request-changes`, { notes }));
export const rejectCafe = (id: string, reason: string, notInterested: boolean) => call<{ reviewState: string }>(() => apiClient.post(`${AA}/cafes/${id}/reject`, { reason, notInterested }));
export const assignCafes = (body: { cafeIds: string[]; internId: string | null; priority?: number }) => call<{ updated: number }>(() => apiClient.post(`${AA}/assign`, body));
export const getInterns = (range: Range) => call<{ items: InternRow[] }>(() => apiClient.get(`${AA}/interns`, { params: { range } }));
export const createIntern = (body: { fullName: string; email: string; password?: string }) => call<{ id: string; email: string; temporaryPassword: string | null; existingAccount?: boolean }>(() => apiClient.post(`${AA}/interns`, body));
export const setInternActive = (id: string, isActive: boolean) => call<{ id: string; isActive: boolean }>(() => apiClient.patch(`${AA}/interns/${id}`, { isActive }));
export const importCsv = (csv: string, apply: boolean, internId?: string) => call<ImportResult>(() => apiClient.post(`${AA}/import`, { csv, apply, internId }));
export const exportUrl = `${AA}/export.csv`;

export interface NewArea { name: string; city: string; count: number; cafes: string[]; suggestion: string | null }
export const getNewAreas = () => call<{ items: NewArea[] }>(() => apiClient.get('/admin/acquisition/areas/new'));
export const resolveArea = (body: { city: string; name: string; mergeInto?: string }) => call<{ updated: number }>(() => apiClient.post('/admin/acquisition/areas/resolve', body));
export interface IndexItem { url: string; title: string; type: string }
export const getIndexing = () => call<{ items: IndexItem[] }>(() => apiClient.get('/admin/acquisition/indexing'));

export interface ActivityItem { id: string; at: string; internId: string; internName: string; cafeId: string; cafeName: string; area: string | null; city: string; kind: string; note: string | null; reason: string | null; callbackAt: string | null; interest: string | null; stage: string; photos: string[];
  setups?: string | null; gta6?: string | null; photosBy?: string | null; competitor?: string | null; founderCall?: boolean; calledAt?: string | null }
export interface ActivitySub { cafeId: string; cafeName: string; area: string | null; city: string; internName: string; submittedAt: string; reviewState: string; photoCount: number; interest: string | null; reviewNotes: number }
export const getActivity = (internId: string, days: number) => call<{ items: ActivityItem[]; submissions: ActivitySub[]; interns: { id: string; name: string }[] }>(() => apiClient.get(`${AA}/activity`, { params: { internId: internId || undefined, days } }));

export const takeBackCafe = (id: string) => call<{ ok: boolean }>(() => apiClient.post(`${AA}/cafes/${id}/take-back`));
