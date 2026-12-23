// Barrel export — import everything from '@/types'

export type {
  PaginatedResponse,
  AuthTokens,
  TierSpecs,
  UserRole,
  VerificationStatus,
  BookingStatus,
  PaymentStatus,
  KycStatus,
  PresetCategory,
} from './shared';

export type { User, UserPreferences, RegisterRequest, LoginRequest } from './user';

export type {
  CafeListItem,
  Cafe,
  CafeDetail,
  AdminCafe,
  CafeListParams,
  ActivityFacet,
  CafeCreateRequest,
  CafeUpdateRequest,
  AdminCafeListParams,
  AdminCafeVerifyRequest,
} from './cafe';

export type { HardwareTier, TierCreateRequest, TierUpdateRequest, TierConfig, ExpectedFps } from './tier';
export type { GamePrice, GamePrices } from './tier';

export type {
  Booking,
  BookingDetail,
  OwnerBookingItem,
  BookingCreateRequest,
  BookingListParams,
  OwnerBookingParams,
  OwnerBookingListResponse,
  AdminBookingListParams,
} from './booking';

export type {
  PaymentOrder,
  PaymentVerifyRequest,
  PaymentVerifyResponse,
} from './payment';

export type { Promotion, PromotionDetail, PromotionCreateRequest, PromotionUpdateRequest, PromotionPlayMode } from './promotion';

export type { Review, ReviewCreateRequest } from './review';

export type {
  OwnerDashboard,
  OwnerPayoutAccount,
  PayoutSetupRequest,
  AdminAnalytics,
} from './owner';
