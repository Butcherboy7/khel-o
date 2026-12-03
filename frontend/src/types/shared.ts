// ── Shared Primitive Types ───────────────────────────────────────────────────

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface TierSpecs {
  gpu?: string;
  cpu?: string;
  ram?: string;
  storage?: string;
  monitor?: string;
  peripherals?: string;
  [key: string]: string | undefined;
}

// ── Enum Types ───────────────────────────────────────────────────────────────

export type UserRole = 'gamer' | 'cafe_owner' | 'staff' | 'admin' | 'intern';

export type VerificationStatus = 'pending' | 'verified' | 'rejected' | 'suspended' | 'changes_requested';

export type BookingStatus =
  | 'pending_payment'
  | 'confirmed'
  | 'checked_in'
  | 'active'
  | 'cancelled'
  | 'completed'
  | 'no_show'
  | 'failed'
  | 'released_by_owner';

export type PaymentStatus = 'created' | 'captured' | 'failed' | 'refunded';

export type KycStatus = 'pending' | 'submitted' | 'activated' | 'suspended' | 'rejected';

export type PresetCategory = 'esports_starter' | 'pro_gaming' | 'ultra_streamer';
