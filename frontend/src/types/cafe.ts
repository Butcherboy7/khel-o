import type { VerificationStatus } from './shared';
import type { HardwareTier } from './tier';
import type { Promotion } from './promotion';
import type { Review } from './review';
import type { User } from './user';

export interface CafeListItem {
  /** Readable URL key: /cafe/<slug>. Null only for rows created before slugs existed. */
  slug?: string | null;
  id: string;
  name: string;
  /** The locality ("Kompally") when the café keeps one in its second address line. */
  addressLine2?: string | null;
  /** When the café last changed; the sitemap's lastmod. */
  updatedAt?: string | null;
  city: string;
  state: string;
  averageRating: number;
  totalReviews: number;
  startingPrice: number | null;
  tierNames: string[];
  platforms?: string[];
  activityKinds?: string[];
  /** A setup here lets friends share one console (co-op pricing). */
  hasCoop?: boolean;
  /** Some setup here runs GTA 6: the card shows a "Plays GTA 6" chip. */
  hasGta6?: boolean;
  /** Normalized activity keys ('pc-gaming', 'console', 'snooker', ...). */
  activities?: string[];
  /** Taxonomy style keys on offer ("pool.american") — for style filters. */
  styles?: string[];
  /** True only when every active tier has a confirmed real platform. */
  platformsComplete?: boolean;
  /** color: the photo's main colour ('#rrggbb'), painted behind it while it
   *  loads. Missing for photos not worked out yet. */
  photos: { url: string; category: string; color?: string; orient?: 'h' | 'v'; fit?: 'whole' | 'fill'; cover?: string }[];
  hasActivePromotion: boolean;
  /** Stations bookable on KHEL-O right now; null when closed or paused. */
  freeNow?: number | null;
  /** The one deal worth showing on the explore card. */
  bestOffer?: {
    label: string;
    when: string | null;
    slotsRemaining: number | null;
    isLiveNow: boolean;
    endsAt: string;
    /** Lowest per-hour price a lone player pays right now, offers included. */
    fromPrice?: number | null;
  } | null;
  verificationStatus: VerificationStatus;
  isActive: boolean;
  totalSeats: number | null;
  amenities?: string[];
  description?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  openingTime?: string | null;
  closingTime?: string | null;
  /** Listed by KHEL-O from research; the venue has not agreed to take
   *  bookings yet. Drives the "Booking soon" badge and blocks booking. */
  isLeadListing: boolean;
  /** Approved and its owner is on KHEL-O; only going live is left. */
  bookingOpensSoon?: boolean;
  /** True count from the API. The ">= 5" hide-below rule is applied at
   *  render, not here — the owner-facing demand figure needs the real one. */
  waitlistCount?: number;
  /** The café's own vote target (default 30); the card's progress bar uses it. */
  waitlistGoal?: number;
}

export interface Cafe {
  slug?: string | null;
  id: string;
  ownerId: string;
  name: string;
  description: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  pincode: string | null;
  phoneNumber: string | null;
  email: string | null;
  openingTime: string | null;
  closingTime: string | null;
  totalSeats: number | null;
  verificationStatus: VerificationStatus;
  isEmergencyMode?: boolean;
  bookingsPaused?: boolean;
  bookableStations?: number;
  appBookableSeats?: number;
  amenities: string[];
  supportedGames?: Record<string, string[]>;
  /** color: the photo's main colour ('#rrggbb'), painted behind it while it
   *  loads. Missing for photos not worked out yet. */
  photos: { url: string; category: string; color?: string; orient?: 'h' | 'v'; fit?: 'whole' | 'fill'; cover?: string }[];
  menuPhotos: string[];
  rejectionReason: string | null;
  businessPan?: string;
  gstin?: string;
  legalDocumentUrl?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  accountHolderName?: string;
  upiVpa?: string;
  paymentQrUrl?: string;
  payoutVerificationStatus?: 'unverified' | 'test_sent' | 'verified';
  verifiedName?: string;
  draftData?: any;
  latitude?: number | null;
  longitude?: number | null;
  /** Listed by KHEL-O from research; not bookable until the venue claims it. */
  isLeadListing?: boolean;
  /** Admin responses only: players ask for a slot here, we check with the café, then they pay. */
  askFirst?: boolean;
  /** Approved and its owner is on KHEL-O; only going live is left. */
  bookingOpensSoon?: boolean;
  /** Booking soon only: when KHEL-O phoned the café and confirmed its setups. */
  leadRigsConfirmedAt?: string | null;
  /** Booking soon only: what the café told us about games, e.g. {gta6: 'yes'}. Shown only once rigs are confirmed. */
  leadGames?: Record<string, 'yes' | 'no' | 'unknown'>;
  /** Prices the owner stated by time of day / weekday vs weekend. Shown on the page; bookings charge the hourly price. */
  timePrices?: { weekendDifferent?: boolean; slots?: { start: string; end: string }[]; types?: { key: string; name: string; base?: number | null; rows: { slot: number; weekday: number | null; weekend: number | null }[] }[] } | null;
  googleMapsUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CafeDetail extends Cafe {
  averageRating: number;
  totalReviews: number;
  tiers: HardwareTier[];
  activePromotions: Promotion[];
  recentReviews: Review[];
}

export interface AdminCafe extends CafeDetail {
  owner: User;
  /** Other approved, active cafés in the same city. 0 = nobody browsing a real
   *  city will find this café there (often an area typed as the city). */
  cityLiveCafes?: number;
}

/** One thing you can play, as offered in a city (GET /cafes/activities). */
export interface ActivityFacet {
  key: string;
  label: string;
  group: 'gaming' | 'more';
  count: number;
}

export interface CafeListParams {
  city?: string;
  query?: string;
  minPrice?: number;
  maxPrice?: number;
  amenities?: string[];
  activityKind?: string;
  /** Activity key from /cafes/activities. */
  activity?: string;
  /** Taxonomy style key ("pool.american"). */
  style?: string;
  /** true = only Booking soon cafés with no photo yet; false = leave them out; omit = all. */
  waiting?: boolean;
  page?: number;
  limit?: number;
}

export interface CafeCreateRequest {
  name: string;
  description?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pincode?: string;
  latitude?: number | null;
  longitude?: number | null;
  phoneNumber?: string;
  email?: string;
  openingTime?: string;
  closingTime?: string;
  totalSeats?: number;
  amenities?: string[];
  photos?: string[];
}

export type CafeUpdateRequest = Partial<CafeCreateRequest>;

export interface AdminCafeListParams {
  verificationStatus?: VerificationStatus;
  city?: string;
  isActive?: boolean;
  page?: number;
  limit?: number;
}

export interface AdminCafeVerifyRequest {
  status: 'verified' | 'rejected' | 'suspended' | 'changes_requested';
  reason?: string;
}
