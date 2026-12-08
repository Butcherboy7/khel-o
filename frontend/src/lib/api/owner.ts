import axios from 'axios';
import { apiClient, call } from './client';
import type {
  OwnerDashboard,
  OwnerBookingListResponse,
  OwnerBookingParams,
  BookingDetail,
  User,
} from '@/types';

export async function getOwnerDashboard(): Promise<OwnerDashboard> {
  return call(() => apiClient.get('/api/v1/owner/dashboard'));
}

export interface AvailabilityTierSummary {
  id: string;
  name: string;
  platform: string | null;
  model: string | null;
  totalSeats: number;
  activeSeatsCount: number;
  blockedSeats: number;
  appBookableSeats: number;
  pricePerHour: number;
  /** A private cabin (a cabin is open or closed as a whole). */
  isRoom?: boolean;
  /** 'gaming' (PC/console) or 'activity' (tables etc.). */
  tierType?: string;
  /** Launch drops only: first day, last day and the rig it runs on. */
  startsOn?: string | null;
  endsOn?: string | null;
  playsOn?: string | null;
}

export interface AvailabilityTimelineSlot {
  label: string;
  startTime: string;
  endTime: string;
  available: number;
  booked: number;
  pending: number;
  blocked: number;
  total: number;
}

export interface AvailabilityNowStats {
  available: number;
  occupied: number;
  pending: number;
  blocked: number;
  total: number;
}

export interface AvailabilityBooking {
  startTime: string;
  endTime: string;
  seatsCount: number;
  status: string;
  /** Launch drops only: who reserved. */
  name?: string;
  reference?: string;
}

export interface OwnerAvailabilityTimeline {
  cafeId: string | null;
  tiers: AvailabilityTierSummary[];
  date: string | null;
  selectedTierId: string | null;
  now: AvailabilityNowStats | null;
  timeline: AvailabilityTimelineSlot[];
  bookings: AvailabilityBooking[];
}

export async function getOwnerAvailabilityTimeline(params: {
  date?: string;
  tierId?: string;
}): Promise<OwnerAvailabilityTimeline> {
  return call(() => apiClient.get('/api/v1/owner/availability-timeline', { params }));
}

export async function listOwnerBookings(params: OwnerBookingParams = {}): Promise<OwnerBookingListResponse> {
  return call(() => apiClient.get('/api/v1/owner/bookings', { params }));
}

export async function updateOwnerBookingStatus(
  bookingId: string,
  status: 'completed' | 'no_show',
): Promise<{ booking: BookingDetail }> {
  return call(() => apiClient.patch(`/api/v1/owner/bookings/${bookingId}/status`, { status }));
}

// Frees a still-PENDING_PAYMENT booking's held slot before the natural
// 15-minute TTL. See backend/app/api/v1/owner.py::_release_pending_booking
// for the race-condition-safe transition (RELEASED_BY_OWNER, never deleted).
export async function releasePendingBooking(
  bookingId: string,
  reason?: string,
): Promise<{ booking: { id: string; status: string; releasedAt: string | null; releaseReason: string | null } }> {
  return call(() => apiClient.patch(`/api/v1/owner/bookings/${bookingId}/release`, { reason }));
}

export async function checkinBooking(
  bookingId: string,
  method: 'qr_camera' | 'qr_upload' | 'manual' = 'manual',
): Promise<{ booking: BookingDetail }> {
  return call(() => apiClient.post(`/api/v1/owner/bookings/${bookingId}/checkin`, { method }));
}

export async function emergencyCloseCafe(cafeId: string, date: string): Promise<{ cancelledBookings: number }> {
  return call(() => apiClient.post(`/api/v1/owner/cafes/${cafeId}/emergency-close`, null, { params: { date } }));
}

export async function createStaff(body: {
  email: string;
  fullName: string;
  password: string;
  phoneNumber?: string;
}): Promise<{ staff: User }> {
  return call(() => apiClient.post('/api/v1/owner/staff', body));
}

export async function listStaff(): Promise<{ staff: User[] }> {
  return call(() => apiClient.get('/api/v1/owner/staff'));
}

export async function listOwnerStaff(): Promise<{ staff: User[] }> {
  return call(() => apiClient.get('/api/v1/owner/staff'));
}

export async function createOwnerStaff(body: {
  email: string;
  fullName: string;
  password: string;
  phoneNumber?: string;
}): Promise<{ staff: User }> {
  return call(() => apiClient.post('/api/v1/owner/staff', body));
}

export async function deleteOwnerStaff(staffId: string): Promise<{ message: string }> {
  return call(() => apiClient.delete(`/api/v1/owner/staff/${staffId}`));
}

export interface OwnerPayoutSummary {
  summary: { outstandingAmount: number; alreadyPaidOut: number };
  account: { accountHolderName: string | null; bankAccountNumberMasked: string | null; bankIfsc: string | null; upiVpa: string | null } | null;
  payoutOnHold: boolean;
  payoutHoldReason: string | null;
}

export async function getOwnerPayoutSummary(): Promise<OwnerPayoutSummary> {
  return call(() => apiClient.get('/api/v1/owner/payouts/summary'));
}

export async function getOnboardingDraft(): Promise<{ draft: any; cafeId: string | null }> {
  return call(() => apiClient.get('/api/v1/owner/onboarding/draft'));
}

export async function saveOnboardingDraft(step: number, draftData: any): Promise<{ saved: boolean; cafeId?: string }> {
  return call(() => apiClient.post('/api/v1/owner/onboarding/draft', { step, draftData }));
}

export async function submitOnboardingApplication(body: any): Promise<{ cafeId: string; status: string }> {
  return call(() => apiClient.post('/api/v1/owner/onboarding/submit', body));
}

export async function getOwnerStatus(): Promise<any> {
  return call(() => apiClient.get('/api/v1/owner/status'));
}

export async function getOwnerBookings(params: OwnerBookingParams = {}): Promise<OwnerBookingListResponse> {
  return call(() => apiClient.get('/api/v1/owner/bookings', { params }));
}

export async function getOwnerAnalytics(days = 30): Promise<any> {
  return call(() => apiClient.get('/api/v1/owner/analytics', { params: { days } }));
}

/** A 3-hour stretch of one weekday, e.g. Saturday 18:00-21:00. */
export interface InsightSlot {
  day: string;
  startHour: number;
  endHour: number;
  percent: number;
}

/** GET /owner/analytics -> data.insights: everything for the chosen period. */
export interface OwnerInsights {
  days: number;
  from: string;
  to: string;
  /** False until there are enough bookings for busy/quiet times to mean anything. */
  enoughData: boolean;
  earnings: {
    total: number;
    previous: number;
    bookings: number;
    previousBookings: number;
    hoursPlayed: number;
    avgPerBooking: number;
  };
  /** Daily points up to 31 days, weekly beyond. */
  trend: { date: string; revenue: number; bookings: number }[];
  week: {
    /** Hours of the day in display order, e.g. [10, 11, ..., 23, 0, 1]. */
    hours: number[];
    /** grid[weekday Mon=0][index into hours] = % of seats in use on average. */
    grid: number[][];
    busiest: InsightSlot | null;
    quietest: InsightSlot | null;
    averageFull: number;
  };
  customers: { total: number; new: number; returning: number; regulars: { name: string; visits: number }[] };
  funnel: { pageVisitors: number; startedBooking: number; paid: number };
  stations: { tierName: string; seats: number; revenue: number; bookings: number; perSeat: number; percentFull: number }[];
  reviews: { average: number | null; count: number; newInPeriod: number };
}

export interface PayoutDestination {
  upiVpa: string | null;
  paymentQrUrl?: string | null;
  bankAccountNumberMasked: string | null;
  bankIfsc: string | null;
  accountHolderName: string | null;
  version: number;
  updatedAt: string;
}

export interface PayoutDestinationUpdateRequest {
  currentPassword: string;
  upiVpa?: string | null;
  bankAccountNumber?: string | null;
  bankIfsc?: string | null;
  accountHolderName?: string | null;
  bankName?: string | null;
  accountType?: string | null;
  businessPan?: string | null;
}

/** Uploads the owner's payment QR as it is (no recompression, so it still scans) and returns its address. */
export async function uploadPaymentQr(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Use a JPEG, PNG or WebP picture of the QR.');
  if (file.size > 6 * 1024 * 1024) throw new Error('That picture is too big. Use one under 6 MB.');
  const { uploadUrl, publicUrl } = await call<{ uploadUrl: string; publicUrl: string }>(() =>
    apiClient.post('/api/v1/owner/payouts/payout-qr/presign', { contentType: file.type }),
  );
  await axios.put(uploadUrl, file, { headers: { 'Content-Type': file.type } });
  return publicUrl;
}

/** Saves (or clears, with null) the QR on the owner's payout account. */
export async function savePaymentQr(url: string | null): Promise<{ paymentQrUrl: string | null }> {
  return call(() => apiClient.put('/api/v1/owner/payouts/payout-qr', { url }));
}

export async function getPayoutDestination(): Promise<{ destination: PayoutDestination | null }> {
  return call(() => apiClient.get('/api/v1/owner/payouts/destination'));
}

export async function updatePayoutDestination(
  body: PayoutDestinationUpdateRequest,
): Promise<{ destination: PayoutDestination }> {
  return call(() => apiClient.patch('/api/v1/owner/payouts/destination', body));
}

export interface OwnerCafePayoutHistoryItem {
  id: string;
  amount: number;
  utrReference: string | null;
  paymentMethod: string | null;
  status: string;
  proofImageUrl?: string | null;
  adminNote?: string | null;
  paidAt: string | null;
  createdAt: string;
  cafeName?: string | null;
  /** Where the money was sent, snapshotted when the payout was recorded. */
  destination?: {
    type: string | null;
    upiVpa: string | null;
    bankAccountNumberMasked: string | null;
    bankIfsc: string | null;
    accountHolderName: string | null;
  } | null;
  /** The bookings this transfer settles. */
  bookings?: { bookingReference: string; sessionDate: string; amount: number }[];
}

export async function getOwnerCafePayouts(): Promise<{
  outstandingAmount: number;
  totalEarnings: number;
  pendingSettlement: number;
  availableForPayout: number;
  totalPaid: number;
  nextPayoutDate: string;
  history: OwnerCafePayoutHistoryItem[];
}> {
  return call(() => apiClient.get('/api/v1/owner/payouts/cafe-payouts'));
}

export async function getOwnerCafeId(): Promise<{ cafeId: string }> {
  const statusRes = await getOwnerStatus();
  if (!statusRes.cafe?.id) {
    throw new Error('No café found for this owner account');
  }
  return { cafeId: statusRes.cafe.id };
}

export interface ClaimListingResult {
  isLeadListing: boolean;
  bookableStations: number;
  alreadyClaimed: boolean;
}

/**
 * Turn a lead listing into a real, bookable café.
 *
 * Only succeeds once the account is off its @khel-o.com handover placeholder
 * and the café has at least one station with a seat count — the backend
 * enforces both, so a UI bug cannot open bookings on a café that has no slots
 * to sell.
 */
export async function claimLeadListing(): Promise<ClaimListingResult> {
  return call(() => apiClient.post('/api/v1/owner/cafe/claim'));
}
