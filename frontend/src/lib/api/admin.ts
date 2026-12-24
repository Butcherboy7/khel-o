import axios from 'axios';
import { apiClient, call } from './client';
import { putToPresignedUrl } from './settings';
import type {
  AdminCafe,
  AdminAnalytics,
  PaginatedResponse,
  User,
  CafeDetail,
  BookingDetail,
  Promotion,
  Review,
  AdminCafeListParams,
  AdminBookingListParams,
  AdminCafeVerifyRequest,
  UserRole,
} from '@/types';

export async function getAdminAnalytics(): Promise<AdminAnalytics> {
  return call(() => apiClient.get('/api/v1/admin/analytics'));
}

export interface AdminActionItems {
  pendingCafeVerifications: number;
  failedRouteTransfers: number;
  failedRefunds: number;
  stuckPendingPayments: number;
  openSupportTickets: number;
  ownersKycPending: number;
}

export async function getAdminActionItems(): Promise<AdminActionItems> {
  return call(() => apiClient.get('/api/v1/admin/action-items'));
}

export async function listAdminCafes(params: AdminCafeListParams = {}): Promise<PaginatedResponse<AdminCafe>> {
  return call(() => apiClient.get('/api/v1/admin/cafes', { params }));
}

export async function listPendingCafes(params: { page?: number; limit?: number } = {}): Promise<PaginatedResponse<AdminCafe>> {
  return call(() => apiClient.get('/api/v1/admin/cafes/pending', { params }));
}

export async function getAdminCafe(cafeId: string): Promise<{ cafe: CafeDetail; owner: User }> {
  return call(() => apiClient.get(`/api/v1/admin/cafes/${cafeId}`));
}

export async function verifyCafe(cafeId: string, body: AdminCafeVerifyRequest): Promise<{ cafe: CafeDetail }> {
  return call(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/verify`, body));
}

export async function listAdminUsers(
  params: { role?: string; isActive?: boolean; email?: string; search?: string; page?: number; limit?: number } = {},
): Promise<PaginatedResponse<User>> {
  return call(() => apiClient.get('/api/v1/admin/users', { params }));
}

export async function deactivateUser(userId: string): Promise<{ user: User }> {
  return call(() => apiClient.patch(`/api/v1/admin/users/${userId}/deactivate`));
}

export async function activateUser(userId: string): Promise<{ user: User }> {
  return call(() => apiClient.patch(`/api/v1/admin/users/${userId}/activate`));
}

export async function changeUserRole(userId: string, role: UserRole): Promise<{ user: User }> {
  return call(() => apiClient.patch(`/api/v1/admin/users/${userId}/role`, { role }));
}

export async function resetUserPassword(userId: string, reason: string): Promise<{ user: User; temporaryPassword: string }> {
  return call(() => apiClient.post(`/api/v1/admin/users/${userId}/reset-password`, { reason }));
}

export async function listAdminBookings(params: AdminBookingListParams = {}): Promise<PaginatedResponse<BookingDetail>> {
  return call(() => apiClient.get('/api/v1/admin/bookings', { params }));
}

/** Remember that WhatsApp was opened with this booking's note. */
export async function markBookingWhatsapp(bookingId: string, kind: 'before' | 'during' | 'after'): Promise<{ ok: boolean }> {
  return call(() => apiClient.post(`/api/v1/admin/bookings/${bookingId}/whatsapp-sent`, { kind }));
}

export async function deactivatePromotion(promotionId: string): Promise<{ promotion: Promotion }> {
  return call(() => apiClient.patch(`/api/v1/admin/promotions/${promotionId}/deactivate`));
}

export async function listAdminPromotions(
  params: { cafeId?: string; isActive?: boolean; page?: number; limit?: number } = {},
): Promise<PaginatedResponse<Promotion>> {
  return call(() => apiClient.get('/api/v1/admin/promotions', { params }));
}

export async function setReviewVisibility(reviewId: string, isVisible: boolean): Promise<{ review: Review }> {
  return call(() => apiClient.patch(`/api/v1/admin/reviews/${reviewId}/visibility`, { isVisible }));
}

export async function listAdminReviews(
  params: { cafeId?: string; page?: number; limit?: number } = {},
): Promise<{ items: Review[]; total: number }> {
  return call(() => apiClient.get('/api/v1/admin/reviews', { params }));
}

// ── Café Suspension / Activation ────────────────────────────────────────────

export async function suspendCafe(cafeId: string, reason: string): Promise<{ id: string; name: string; verificationStatus: string; isActive: boolean }> {
  return call(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/suspend`, { reason }));
}

export async function reactivateCafe(cafeId: string): Promise<{ id: string; name: string; verificationStatus: string; isActive: boolean }> {
  return call(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/reactivate`));
}

// Permanently deletes a café with zero bookings on record (test/duplicate
// cleanup). Refused server-side if the café has any booking, or if
// confirmName doesn't match the café's actual name.
export async function deleteCafe(cafeId: string, confirmName: string): Promise<{ id: string; name: string; deleted: boolean }> {
  return call(() => apiClient.delete(`/api/v1/admin/cafes/${cafeId}`, { data: { confirm_name: confirmName } }));
}

// Flips an approved "Booking Soon" café (isLeadListing) to fully bookable.
export async function goLiveCafe(cafeId: string): Promise<{ isLeadListing: boolean; bookableStations: number; alreadyLive: boolean }> {
  return call(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/go-live`));
}

export async function updateCafeLocationAdmin(
  cafeId: string,
  body: { city: string; area?: string },
): Promise<{ city: string; state: string; addressLine2: string | null }> {
  return call(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/location`, body));
}

export async function updateCafeDescriptionAdmin(cafeId: string, description: string): Promise<{ id: string; name: string; description: string }> {
  return call(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/description`, { description }));
}

/** Researched prices/hours on a "Booking soon" café (shown as approx). */
export async function updateApproxListing(
  cafeId: string,
  body: { tiers: { tierId: string; pricePerHour: number }[]; openingTime?: string; closingTime?: string },
): Promise<{ tiers: { id: string; name: string; pricePerHour: number }[]; openingTime: string | null; closingTime: string | null }> {
  return call(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/approx-listing`, body));
}

export async function pauseCafeBookings(cafeId: string, paused: boolean): Promise<{ id: string; name: string; bookingsPaused: boolean }> {
  return call(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/pause-bookings`, { paused }));
}

// ── Payment Oversight ────────────────────────────────────────────────────────

export interface AdminPayment {
  id: string;
  bookingId: string;
  bookingReference: string;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  amount: number;
  currency: string;
  status: 'created' | 'captured' | 'failed' | 'refunded';
  failureReason: string | null;
  refundId: string | null;
  refundedAt: string | null;
  createdAt: string;
  cafeId: string;
  cafeName: string;
  gamerEmail: string;
  gamerName: string;
}

export async function listAdminPayments(
  params: { status?: string; cafeId?: string; page?: number; limit?: number } = {},
): Promise<{ items: AdminPayment[]; total: number; page: number; pageSize: number; totalPages: number }> {
  return call(() => apiClient.get('/api/v1/admin/payments', { params }));
}

// ── Staff Oversight ───────────────────────────────────────────────────────────

export interface AdminStaffMember {
  userId: string;
  fullName: string;
  email: string;
  phoneNumber: string | null;
  isActive: boolean;
  cafeId: string | null;
  cafeName: string | null;
  joinedAt: string | null;
  status: 'active';
}

export interface AdminPendingInvitation {
  id: string;
  email: string;
  fullName: string;
  cafeId: string;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export async function listAdminStaff(
  params: { cafeId?: string; page?: number; limit?: number } = {},
): Promise<{ items: AdminStaffMember[]; pendingInvitations: AdminPendingInvitation[]; total: number }> {
  return call(() => apiClient.get('/api/v1/admin/staff', { params }));
}

export async function revokeStaffAccess(userId: string, cafeId: string): Promise<{ userId: string; cafeId: string; revoked: boolean }> {
  return call(() => apiClient.delete(`/api/v1/admin/staff/${userId}/revoke`, { data: { cafeId } }));
}

// ── Audit Log ────────────────────────────────────────────────────────────────

export interface AdminAuditEntry {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  entityName: string | null;
  reason: string | null;
  createdAt: string;
}

export async function listAuditLog(
  params: { entityType?: string; action?: string; page?: number; limit?: number } = {},
): Promise<{ items: AdminAuditEntry[]; total: number; page: number; pageSize: number; totalPages: number }> {
  return call(() => apiClient.get('/api/v1/admin/audit-log', { params }));
}

// ── Booking Oversight (force-cancel + refund) ────────────────────────────────

export async function forceCancelBooking(bookingId: string, reason: string): Promise<{ id: string; bookingReference: string; status: string }> {
  return call(() => apiClient.patch(`/api/v1/admin/bookings/${bookingId}/force-cancel`, { reason }));
}

export async function refundBooking(bookingId: string, reason: string): Promise<{ refundId: string | null; status: string; amount: number }> {
  return call(() => apiClient.post(`/api/v1/admin/bookings/${bookingId}/refund`, { reason }));
}

// ── Support Tickets ───────────────────────────────────────────────────────────

export interface SupportTicket {
  id: string;
  userId: string;
  subject: string;
  description: string;
  category: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority: 'low' | 'normal' | 'high';
  bookingId: string | null;
  cafeId: string | null;
  adminNotes: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function listSupportTickets(
  params: { status?: string; category?: string; page?: number; limit?: number } = {},
): Promise<{ items: SupportTicket[]; total: number; page: number; pageSize: number }> {
  return call(() => apiClient.get('/api/v1/admin/support/tickets', { params }));
}

export async function getSupportTicket(ticketId: string): Promise<{ ticket: SupportTicket }> {
  return call(() => apiClient.get(`/api/v1/admin/support/tickets/${ticketId}`));
}

export async function updateSupportTicket(
  ticketId: string,
  payload: { status?: string; priority?: string; adminNotes?: string },
): Promise<{ ticket: SupportTicket }> {
  return call(() => apiClient.patch(`/api/v1/admin/support/tickets/${ticketId}`, payload));
}

// ── Platform Settings ─────────────────────────────────────────────────────────

export interface PlatformSettings {
  commissionPercentage: number;
  platformFeePercentage: number;
  supportEmail: string;
  maintenanceMode: boolean;
  maintenanceMessage: string | null;
  reviewsRequireBooking: boolean;
  updatedAt: string;
}

export async function getPlatformSettings(): Promise<{ settings: PlatformSettings }> {
  return call(() => apiClient.get('/api/v1/admin/settings'));
}

export async function updatePlatformSettings(payload: Partial<PlatformSettings>): Promise<{ settings: PlatformSettings }> {
  return call(() => apiClient.patch('/api/v1/admin/settings', payload));
}

// ── Café Payouts (Manual Payouts) ────────────────────────────────────────────

export interface AdminOutstandingCafePayout {
  cafeId: string;
  cafeName: string;
  outstandingAmount: number;
  pendingSettlementAmount: number;
  payoutDestinationSubmitted: boolean;
  upiVpa: string | null;
  hasBank: boolean;
  payoutOnHold: boolean;
  payoutHoldReason: string | null;
}

export interface CafePayoutBookingBreakdownItem {
  type: 'booking';
  bookingId: string;
  bookingReference: string;
  sessionDate: string;
  grossAmount: number;
  ownerSettlementAmount: number;
}

export interface CafePayoutAdjustmentBreakdownItem {
  type: 'adjustment';
  adjustmentId: string;
  amount: number;
  reason: string;
  bookingId: string;
  createdAt: string;
}

export type CafePayoutBreakdownItem = CafePayoutBookingBreakdownItem | CafePayoutAdjustmentBreakdownItem;

export interface CafePayoutDestinationSummary {
  upiVpa: string | null;
  bankAccountNumberMasked: string | null;
  bankIfsc: string | null;
  accountHolderName: string | null;
  payoutAccountId: string;
  payoutAccountVersion: number;
  updatedAt: string;
}

export interface RevealedCafePayoutDestination {
  upiVpa: string | null;
  paymentQrUrl?: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  accountHolderName: string | null;
  payoutAccountId: string;
  payoutAccountVersion: number;
}

export interface CafePayout {
  id: string;
  cafeId: string;
  amount: number;
  utrReference: string | null;
  paymentMethod: string | null;
  status: string;
  notes: string | null;
  proofImageUrl: string | null;
  paidAt: string | null;
  createdAt: string;
}

/** One paid booking made with a KHEL-O-funded challenge reward. */
export interface AddBackBooking {
  bookingId: string;
  bookingReference: string;
  sessionDate: string;
  startTime: string;
  status: string;
  /** The discount the café gave, which KHEL-O funds. */
  discount: number;
  cafeId: string;
  cafe: string;
  campaignId: string;
  kind: string | null;
  label: string;
  /** The reward was replaced after a corrected result (the booking stands). */
  superseded: boolean;
  /** Set on a KHEL-O-funded replacement for a reward that had already been used. */
  financialReviewNote: string | null;
  challengeId: string;
  challenge: string;
  cafeShare: number | null;
  /** The café's own share of this booking is in a recorded payout. Says nothing about the discount. */
  cafeShareInPayout: boolean;
}

export interface KheloFundedAddBack {
  /** Always false: KHEL-O doesn't record these reimbursements anywhere. */
  recorded: false;
  label: string;
  note: string;
  estimateTotal: number;
  bookingCount: number;
  needsReviewCount: number;
  cafes: { cafeId: string; cafe: string; total: number; bookings: AddBackBooking[] }[];
}

export async function getKheloFundedAddBack(): Promise<KheloFundedAddBack> {
  return call(() => apiClient.get('/api/v1/admin/cafe-payouts/add-back'));
}

export interface StatementLine {
  date: string;
  time: string;
  reference: string;
  player: string;
  setup: string;
  hours: number;
  value: number;
  offerDiscount: number;
  challengeDiscount: number;
  earnings: number;
  addedBack: number;
  offer: string;
  /** Whether KHEL-O has paid this booking's earnings: from the payout it is in. */
  payment: 'paid' | 'processing' | 'pending' | string;
  paidOn: string | null;
  utr: string;
}

export interface CafeStatement {
  cafeId: string;
  cafe: string;
  number: string;
  weekStart: string;
  weekEnd: string;
  totals: { bookings: number; value: number; offerDiscounts: number; challengeDiscounts: number; earnings: number; addedBack: number; totalDue: number; paidOut: number; balance: number };
  lines: StatementLine[];
}

export interface WeeklyStatements {
  weekStart: string;
  weekEnd: string;
  totalDue: number;
  bookings: number;
  cafes: CafeStatement[];
}

export async function getWeeklyStatements(weekStart?: string): Promise<WeeklyStatements> {
  return call(() => apiClient.get('/api/v1/admin/cafe-payouts/statements', { params: weekStart ? { weekStart } : {} }));
}

/** Saves a statement PDF (one café) or a zip of every live café's. Goes through apiClient so the bearer token is attached. */
export async function downloadStatement(weekStart: string, cafeId?: string): Promise<void> {
  const url = cafeId
    ? `/api/v1/admin/cafe-payouts/${cafeId}/statement.pdf`
    : '/api/v1/admin/cafe-payouts/statements.zip';
  const res = await apiClient.get(url, { params: { weekStart }, responseType: 'blob', timeout: 60_000 });
  const disposition = String(res.headers['content-disposition'] ?? '');
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? (cafeId ? 'khelo-statement.pdf' : 'khelo-statements.zip');
  const href = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}

export async function listOutstandingCafePayouts(): Promise<{ cafes: AdminOutstandingCafePayout[] }> {
  return call(() => apiClient.get('/api/v1/admin/cafe-payouts/outstanding'));
}

export async function getCafePayoutBreakdown(
  cafeId: string,
): Promise<{ bookings: CafePayoutBreakdownItem[]; destination: CafePayoutDestinationSummary | null }> {
  return call(() => apiClient.get(`/api/v1/admin/cafe-payouts/${cafeId}/breakdown`));
}

export async function revealCafePayoutDestination(cafeId: string): Promise<RevealedCafePayoutDestination> {
  return call(() => apiClient.post(`/api/v1/admin/cafe-payouts/${cafeId}/reveal-destination`));
}

export async function createCafePayout(
  cafeId: string,
  body: {
    utrReference: string;
    paymentMethod: string;
    destinationType: 'upi' | 'bank';
    expectedPayoutAccountVersion: number;
    confirmedPaymentMade: true;
    notes?: string;
    proofImageUrl?: string;
    adminNote?: string;
    paidAt?: string;
  },
): Promise<{ payout: CafePayout }> {
  return call(() => apiClient.post(`/api/v1/admin/cafe-payouts/${cafeId}`, body));
}

export async function reconcileSettlementsNow(): Promise<{ date: string; matched?: number; unmatched?: number; error?: string }> {
  return call(() => apiClient.post('/api/v1/admin/cafe-payouts/reconcile-settlements'));
}

export async function runWeeklyPayoutAllocation(): Promise<{
  cafes: Array<{ cafeId: string; payoutId?: string; amount?: number; skipped?: string }>;
}> {
  return call(() => apiClient.post('/api/v1/admin/cafe-payouts/run-weekly'));
}

export async function presignPayoutProofUpload(
  cafeId: string,
  contentType: string,
): Promise<{ uploadUrl: string; publicUrl: string }> {
  return call(() => apiClient.post(`/api/v1/admin/cafe-payouts/${cafeId}/proof-upload-url`, { contentType }));
}

// Uploads a file directly to S3 via a presigned URL, returning the public URL.
export async function uploadPayoutProof(cafeId: string, file: File): Promise<string> {
  const { uploadUrl, publicUrl } = await presignPayoutProofUpload(cafeId, file.type);
  await axios.put(uploadUrl, file, { headers: { 'Content-Type': file.type } });
  return publicUrl;
}

export async function setCafePayoutHold(
  cafeId: string,
  onHold: boolean,
  reason?: string,
): Promise<{ cafeId: string; payoutOnHold: boolean; payoutHoldReason: string | null }> {
  return call(() => apiClient.patch(`/api/v1/admin/cafe-payouts/${cafeId}/hold`, { onHold, reason }));
}

export async function listCafePayoutHistory(
  params: { cafeId?: string; status?: string; page?: number; limit?: number } = {},
): Promise<{ items: CafePayout[]; total: number; page: number; pageSize: number }> {
  return call(() => apiClient.get('/api/v1/admin/cafe-payouts', { params }));
}

export interface CafeDemandLead {
  cafeId: string;
  cafeName: string;
  city: string;
  isLeadListing: boolean;
  waitlistGoal: number;
  count: number;
  firstRequestedAt: string;
  lastRequestedAt: string;
  contacts: string[];
  noContactCount: number;
  /** Subscribed, de-duplicated inboxes a broadcast would reach. */
  emailableCount: number;
  slug: string | null;
  /** One row per voter: those who left a number first. */
  people: WaitlistPerson[];
  phoneCount: number;
}

export interface WaitlistPerson {
  name: string | null;
  phone: string | null;
  email: string | null;
  contactMethod: 'whatsapp' | 'call' | 'email' | null;
  playTime: string | null;
  joinedAt: string;
}

export async function listCafeDemand(minCount = 1): Promise<{ leads: CafeDemandLead[] }> {
  return call(() => apiClient.get('/api/v1/admin/leads/demand', { params: { minCount } }));
}

export async function updateCafeWaitlistGoal(cafeId: string, waitlistGoal: number): Promise<{ cafeId: string; waitlistGoal: number }> {
  return call(() => apiClient.patch(`/api/v1/admin/cafes/${cafeId}/waitlist-goal`, { waitlistGoal }));
}

/** Downloads the waitlist as a CSV (one café, or every café when no id).
 *  Goes through apiClient so the admin's bearer token is attached. */
export async function downloadWaitlistCsv(cafeId?: string): Promise<void> {
  const url = cafeId ? `/api/v1/admin/leads/${cafeId}/export.csv` : '/api/v1/admin/leads/export.csv';
  const res = await apiClient.get(url, { responseType: 'blob' });
  const disposition = String(res.headers['content-disposition'] ?? '');
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'khelo-waitlist.csv';
  const href = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}

export async function broadcastToWaitlist(
  cafeId: string,
  body: { subject: string; message: string; test: boolean }
): Promise<{ sent: number; test: boolean; to?: string }> {
  return call(() => apiClient.post(`/api/v1/admin/leads/${cafeId}/broadcast`, body));
}

// ── Booking soon (lead listings) ────────────────────────────────────────────

export interface BookingSoonCafe {
  id: string;
  name: string;
  slug: string | null;
  area: string | null;
  city: string;
  phone: string;
  googleMapsUrl: string | null;
  photos: { url: string; category: string }[];
  ownerEmail: string;
  /** The owner's own email is on the account: it's theirs, no admin login. */
  ownerHandedOver: boolean;
  waitlistCount: number;
  /** Hardware setups an admin has typed in for this café. */
  setupCount: number;
  rigsConfirmed: boolean;
  createdAt: string | null;
}

export async function listBookingSoonCafes(q?: string): Promise<BookingSoonCafe[]> {
  return call(() => apiClient.get('/api/v1/admin/booking-soon', { params: q ? { q } : {} }));
}

// Presign, PUT straight to storage, then attach to the café.
export async function addBookingSoonPhoto(
  cafeId: string,
  file: File,
  category: string
): Promise<{ photos: BookingSoonCafe['photos'] }> {
  const { uploadUrl, publicUrl } = await call<{ uploadUrl: string; publicUrl: string }>(() =>
    apiClient.post(`/api/v1/admin/booking-soon/${cafeId}/photos/presign`, { contentType: file.type, category })
  );
  await putToPresignedUrl(uploadUrl, file);
  return call(() => apiClient.post(`/api/v1/admin/booking-soon/${cafeId}/photos`, { url: publicUrl, category }));
}

export async function removeBookingSoonPhoto(cafeId: string, url: string): Promise<{ photos: BookingSoonCafe['photos'] }> {
  return call(() => apiClient.delete(`/api/v1/admin/booking-soon/${cafeId}/photos`, { data: { url } }));
}

export async function issueOwnerLogin(cafeId: string, reason: string, login?: { email?: string; password?: string }): Promise<{ email: string; temporaryPassword: string }> {
  return call(() => apiClient.post(`/api/v1/admin/booking-soon/${cafeId}/owner-login`, { reason, ...login }));
}

/** Go live (takes bookings) or back to Booking soon. */
export async function setCafeLive(cafeId: string, live: boolean): Promise<{ live: boolean }> {
  return call(() => apiClient.post(`/api/v1/admin/booking-soon/${cafeId}/live`, { live }));
}

// ------------------------------------------------------------ community email

export interface CommunityEmailPreview {
  subject: string;
  recipients: number;
  accounts?: number;
  leads?: number;
  testedRecently: boolean;
  html: string;
}

export async function getCommunityEmail(): Promise<CommunityEmailPreview> {
  return call(() => apiClient.get('/api/v1/admin/community/email'));
}

export async function sendCommunityEmail(body: { test: boolean; confirmCount?: number }): Promise<{ sent: number | boolean; test: boolean; delivered?: boolean; to?: string }> {
  return call(() => apiClient.post('/api/v1/admin/community/email', body));
}


export interface EmailCampaign {
  id: string;
  variant: string;
  subject: string;
  status: 'scheduled' | 'sending' | 'sent' | 'paused' | 'cancelled' | 'missed';
  scheduledFor: string;
  testedAt: string | null;
  sentCount: number;
  failedCount: number;
  audience: number;
  startedAt: string | null;
  finishedAt: string | null;
}

export async function getEmailSchedule(): Promise<EmailCampaign[]> {
  return call(() => apiClient.get('/api/v1/admin/community/email-schedule'));
}

export async function getEmailSchedulePreview(variant: string): Promise<{ subject: string; preheader: string; html: string; text: string }> {
  return call(() => apiClient.get(`/api/v1/admin/community/email-schedule/${variant}/preview`));
}

export async function testScheduledEmail(variant: string): Promise<{ sent: boolean; delivered: boolean; to: string }> {
  return call(() => apiClient.post(`/api/v1/admin/community/email-schedule/${variant}/test`));
}

export async function updateScheduledEmail(variant: string, body: { action?: 'pause' | 'resume' | 'cancel'; scheduledFor?: string }): Promise<EmailCampaign> {
  return call(() => apiClient.patch(`/api/v1/admin/community/email-schedule/${variant}`, body));
}


// ------------------------------------------------------------ community + drops (admin)

export interface CommunityFunnelRow {
  source: string;
  inApp: number;
  community_landed: number;
  community_join_tap: number;
  community_poll_vote: number;
  community_contribution: number;
  community_lead: number;
}

export interface CommunityOverview {
  members: number;
  joinedThisWeek: number;
  contributionsNew: number;
  leads: number;
  promoOk: number;
  funnel: CommunityFunnelRow[];
  post: { headline: string; line: string | null; createdAt: string } | null;
  postIsStale: boolean;
  groupSize: { size: number; at: string } | null;
  poll: { id: string; question: string; closesAt: string | null; membersCode: string | null; membersCodeNote: string | null; options: { label: string; votes: number }[]; total: number } | null;
  recent: { name: string | null; email: string | null; phone: string | null; joinedAt: string; source: string | null; inApp: boolean }[];
}

export interface CommunityPerson {
  kind: 'account' | 'lead';
  name: string | null;
  email: string | null;
  phone: string | null;
  source: string | null;
  promoOk: boolean;
  at: string;
}

export async function getCommunityPeople(): Promise<CommunityPerson[]> {
  return call(() => apiClient.get('/api/v1/admin/community/people'));
}

export async function downloadCommunityPeopleCsv(): Promise<void> {
  const res = await apiClient.get('/api/v1/admin/community/people.csv', { responseType: 'blob' });
  const href = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = 'community-people.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}

export async function publishCommunityPost(body: { headline: string; line?: string; imageUrl?: string; buttonLabel?: string; buttonUrl?: string }): Promise<{ ok: boolean }> {
  return call(() => apiClient.post('/api/v1/admin/community/post', body));
}

export async function setCommunityGroupSize(size: number): Promise<{ ok: boolean }> {
  return call(() => apiClient.post('/api/v1/admin/community/group-size', { size }));
}

export interface CommunityContributionRow {
  id: string;
  kind: 'cafe' | 'photos';
  title: string;
  detail: string | null;
  showName: boolean;
  status: 'new' | 'approved' | 'declined';
  createdAt: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  contact: string | null;
}

export async function getCommunityOverview(): Promise<CommunityOverview> {
  return call(() => apiClient.get('/api/v1/admin/community/overview'));
}

export async function getCommunityContributions(): Promise<CommunityContributionRow[]> {
  return call(() => apiClient.get('/api/v1/admin/community/contributions'));
}

export async function setContributionStatus(id: string, status: 'new' | 'approved' | 'declined'): Promise<{ ok: boolean }> {
  return call(() => apiClient.patch(`/api/v1/admin/community/contributions/${id}`, { status }));
}

export async function startCommunityPoll(body: { question: string; options: string[]; closesAt?: string; membersCode?: string; membersCodeNote?: string }): Promise<{ ok: boolean }> {
  return call(() => apiClient.put('/api/v1/admin/community/poll', body));
}

export async function editCommunityPoll(body: { question?: string; options?: string[]; closesAt?: string; clearClose?: boolean; membersCode?: string; membersCodeNote?: string }): Promise<{ ok: boolean }> {
  return call(() => apiClient.patch('/api/v1/admin/community/poll', body));
}

export async function closeCommunityPoll(): Promise<{ ok: boolean }> {
  return call(() => apiClient.post('/api/v1/admin/community/poll/close'));
}

export interface AdminDropRow {
  id: string;
  slug: string;
  title: string;
  game: string;
  cafe: string;
  status: string;
  startsOn: string | null;
  endsOn: string | null;
  reservations: number;
  seats: number;
  feesTaken: number;
  refunded: number;
  waitlist: number;
}

export async function getAdminDrops(): Promise<AdminDropRow[]> {
  return call(() => apiClient.get('/api/v1/admin/drops'));
}

// ------------------------------------------------------------ community page control (admin)

export interface AdminCommunityPost {
  id: string;
  headline: string;
  line: string | null;
  imageUrl: string | null;
  buttonLabel: string | null;
  buttonUrl: string | null;
  createdAt: string;
  pinned: boolean;
  hidden: boolean;
  state: 'live' | 'hidden' | 'scheduled' | 'ended';
  showFrom: string | null;
  showUntil: string | null;
}

export interface CommunityPostBody {
  headline: string;
  line?: string;
  imageUrl?: string;
  buttonLabel?: string;
  buttonUrl?: string;
  pinned?: boolean;
  hidden?: boolean;
  showFrom?: string | null;
  showUntil?: string | null;
}

export async function getCommunityPosts(): Promise<{ posts: AdminCommunityPost[]; onTopId: string | null }> {
  return call(() => apiClient.get('/api/v1/admin/community/posts'));
}

export async function createCommunityPost(body: CommunityPostBody): Promise<{ ok: boolean; id: string }> {
  return call(() => apiClient.post('/api/v1/admin/community/post', body));
}

export async function updateCommunityPost(id: string, body: CommunityPostBody): Promise<AdminCommunityPost> {
  return call(() => apiClient.patch(`/api/v1/admin/community/posts/${id}`, body));
}

export async function deleteCommunityPost(id: string): Promise<{ ok: boolean }> {
  return call(() => apiClient.delete(`/api/v1/admin/community/posts/${id}`));
}

export interface CommunityPhotoRow {
  id: string;
  url: string;
  caption: string | null;
  position: number;
  isHero: boolean;
  hidden: boolean;
  createdAt: string;
}

export async function getCommunityPhotos(): Promise<CommunityPhotoRow[]> {
  return call(() => apiClient.get('/api/v1/admin/community/photos'));
}

/** Uploads an image to our storage and returns its link (not added to the wall). */
export async function uploadCommunityImage(file: File): Promise<string> {
  const { uploadUrl, publicUrl } = await call<{ uploadUrl: string; publicUrl: string }>(() =>
    apiClient.post('/api/v1/admin/community/photos/presign', { contentType: file.type }),
  );
  await putToPresignedUrl(uploadUrl, file);
  return publicUrl;
}

/** Uploads a photo, then adds it to the end of the wall. */
export async function uploadCommunityPhoto(file: File, caption?: string): Promise<CommunityPhotoRow> {
  return addCommunityPhoto(await uploadCommunityImage(file), caption);
}

export async function addCommunityPhoto(url: string, caption?: string): Promise<CommunityPhotoRow> {
  return call(() => apiClient.post('/api/v1/admin/community/photos', { url, caption }));
}

export async function editCommunityPhoto(id: string, body: { caption?: string; hidden?: boolean; isHero?: boolean }): Promise<CommunityPhotoRow> {
  return call(() => apiClient.patch(`/api/v1/admin/community/photos/${id}`, body));
}

export async function orderCommunityPhotos(ids: string[]): Promise<{ ok: boolean }> {
  return call(() => apiClient.put('/api/v1/admin/community/photos/order', { ids }));
}

export async function deleteCommunityPhoto(id: string): Promise<{ ok: boolean }> {
  return call(() => apiClient.delete(`/api/v1/admin/community/photos/${id}`));
}

export type CommunityTabKey = 'week' | 'vote' | 'next' | 'photos';

export interface CommunityPageSettings {
  kicker: string;
  headline: string;
  line: string;
  joinLabel: string;
  tabs: CommunityTabKey[];
  showMembersCode: boolean;
  showHappeningNow: boolean;
  showRecap: boolean;
  showMemberCount: boolean;
}

export async function getCommunitySettings(): Promise<CommunityPageSettings & { defaults: CommunityPageSettings }> {
  return call(() => apiClient.get('/api/v1/admin/community/settings'));
}

export async function saveCommunitySettings(body: Partial<CommunityPageSettings>): Promise<CommunityPageSettings> {
  return call(() => apiClient.put('/api/v1/admin/community/settings', body));
}

export async function resetCommunitySettings(): Promise<CommunityPageSettings> {
  return call(() => apiClient.post('/api/v1/admin/community/settings/reset'));
}

export interface CommunityPollHistoryRow {
  id: string;
  question: string;
  status: 'active' | 'closed';
  total: number;
  winner: string | null;
  options: { label: string; votes: number }[];
  createdAt: string;
  closesAt: string | null;
}

export async function getCommunityPolls(): Promise<CommunityPollHistoryRow[]> {
  return call(() => apiClient.get('/api/v1/admin/community/polls'));
}

export async function deleteCommunityPoll(id: string): Promise<{ ok: boolean }> {
  return call(() => apiClient.delete(`/api/v1/admin/community/polls/${id}`));
}

export async function deleteContribution(id: string): Promise<{ ok: boolean }> {
  return call(() => apiClient.delete(`/api/v1/admin/community/contributions/${id}`));
}

export interface CommunityAnalytics {
  days: number;
  totals: {
    visits: number;
    inApp: number;
    joined: number;
    voted: number;
    suggested: number;
    leftContact: number;
    askedToSignIn: number;
    removedVote: number;
    nextStepTaps: number;
  };
  joinRate: number;
  tabs: Record<string, number>;
  joinWhere: Record<string, number>;
  series: { day: string; visits: number; joins: number; votes: number }[];
  sources: CommunityFunnelRow[];
}

export async function getCommunityAnalytics(days: number): Promise<CommunityAnalytics> {
  return call(() => apiClient.get('/api/v1/admin/community/analytics', { params: { days } }));
}

// ---- Admin global search ----
export interface AdminSearchItem {
  kind: 'user' | 'contact' | 'cafe' | 'booking' | 'drop_seat' | 'payment' | 'drop' | 'challenge' | 'offer' | 'link';
  id: string;
  title: string;
  subtitle?: string | null;
  phone?: string | null;
  badge?: string | null;
  meta?: string | null;
  href: string;
  external?: string | null;
  date?: string | null;
  active?: boolean;
}
export interface AdminSearchGroup {
  key: string;
  label: string;
  items: AdminSearchItem[];
  more: boolean;
  seeAll: string | null;
}
export interface AdminSearchResult {
  query: string;
  kind: 'short' | 'phone' | 'payment' | 'email' | 'text';
  digits?: string | null;
  groups: AdminSearchGroup[];
}
export interface AdminPerson {
  digits: string | null;
  name?: string | null;
  groups: AdminSearchGroup[];
}

export async function adminSearch(q: string, signal?: AbortSignal): Promise<AdminSearchResult> {
  return call(() => apiClient.get('/api/v1/admin/search', { params: { q }, signal }));
}

export async function adminPerson(phone: string): Promise<AdminPerson> {
  return call(() => apiClient.get('/api/v1/admin/search/person', { params: { phone } }));
}


export interface ContactMessageRow {
  id: string;
  name: string;
  email: string;
  category: string;
  message: string;
  status: 'new' | 'handled';
  createdAt: string;
}

export async function listContactMessages(): Promise<{ total: number; items: ContactMessageRow[] }> {
  return call(() => apiClient.get('/api/v1/admin/contact-messages'));
}

export async function setContactMessageStatus(id: string, status: 'new' | 'handled'): Promise<ContactMessageRow> {
  return call(() => apiClient.patch(`/api/v1/admin/contact-messages/${id}`, { status }));
}

export interface PriorityItem { key: string; level: 'now' | 'today' | 'week'; title: string; why: string; count: number; href: string; rows: { label: string; detail: string; phone: string }[] }
export async function getAdminPriorities(): Promise<{ items: PriorityItem[] }> {
  return call(() => apiClient.get('/api/v1/admin/priorities'));
}
