import type { PresetCategory, TierSpecs } from './shared';
import type { Promotion } from './promotion';
import type { Platform } from '@/constants/platforms';
import type { TierAttributes } from './taxonomy';

/** One game's own prices on a setup: 1 hour, 30 minutes, and packages (minutes -> ₹). */
export interface GamePrice { name: string; hour: number; half?: number | null; lengths?: Record<string, number> }
export type GamePrices = Record<string, GamePrice>;

export interface HardwareTier {
  id: string;
  cafeId: string;
  name: string;
  description: string | null;
  specs: TierSpecs;
  /** This setup can run GTA 6 (PS5, PS5 Pro, Xbox Series). Computed by the backend. */
  runsGta6?: boolean;
  totalSeats: number;
  appBookableSeats: number;
  activeSeatsCount: number;
  presetCategory: PresetCategory | null;
  platform: Platform | null;
  model: string | null;
  /** Computed by backend from specs. Not stored in DB. */
  performanceRating: number | null;
  /** Populated when specs fall below preset minimums. */
  warning: string | null;
  pricePerHour: number;
  isActive: boolean;
  /** Populated when listing tiers via GET /cafes/{id}/tiers */
  activePromotion: Promotion | null;
  /** Cheapest live 1-hour co-op deal on this setup (café detail only). */
  coopPromotion?: Promotion | null;
  tierType: 'gaming' | 'activity';
  activityKind: string | null;
  /** Taxonomy activity/style key ("snooker", "pool.american"); null = unclassified. */
  taxonomyKey?: string | null;
  attributes?: TierAttributes;
  /** Whether this tier's seats are tracked as individually-numbered units
   *  (HardwareTierUnit rows) or as one pooled count. Computed by the
   *  backend, not a stored flag. */
  trackingMode?: 'individual' | 'pooled';
  /** Per-game FPS for PC setups, from the backend: the owner's own number when
   *  they set one (estimated: false), otherwise a rough estimate from the GPU. */
  expectedFps?: ExpectedFps[];
  /** Photos of this setup, shown under "Photos by setup". */
  photos?: string[];
  /** Plain facts about a console we recognise (PS5, Xbox Series S...). */
  consoleInfo?: ConsoleInfo | null;
  /** Co-op: friends share ONE unit for coopExtraPlayerPrice per extra player/hr. */
  coopEnabled?: boolean;
  coopMaxPlayers?: number;
  coopExtraPlayerPrice?: number;
  /** A cabin / private room: booked as ONE unit, priced room fee + PCs.
   *  pricePerHour = room fee + one PC; coopExtraPlayerPrice = one more PC. */
  isRoom?: boolean;
  /** Screen refresh rate in Hz (144, 240...). */
  refreshRateHz?: number | null;
  /** FPS the owner measured per game key ({ valorant: 240 }). */
  fpsOverrides?: Record<string, number>;
  /** Shortest session (VR is often 15) and the length checkout starts on. Only
   *  15, 30 or 60 are valid now — above 1 hour every setup allows 30-minute
   *  steps regardless of this value. */
  minBookingMinutes?: number;
  defaultBookingMinutes?: number | null;
  /** Optional overrides for a 15/30-min session. Null/undefined = derived
   *  from pricePerHour (hourly/4, hourly/2). Only meaningful when
   *  minBookingMinutes allows that length. */
  price15m?: number | null;
  price30m?: number | null;
  /** Owner-set package prices, minutes -> ₹ (e.g. { "120": 280, "180": 400 }). */
  lengthPrices?: Record<string, number>;
  /** Longest session customers can book; null = 8 hours. */
  maxBookingMinutes?: number | null;
  /** Owner-set 30-min co-op price for 2 players; null = derived. */
  coopPrice30m?: number | null;
  /** Games that cost different here, by game key ({ gta6: { name: 'GTA 6', hour: 250 } }). {} clears. */
  gamePrices?: GamePrices;
  createdAt: string;
  updatedAt: string;
}

export interface TierCreateRequest {
  name?: string;
  description?: string;
  specs: TierSpecs;
  totalSeats: number;
  appBookableSeats: number;
  presetCategory?: PresetCategory | null;
  pricePerHour: number;
  platform?: Platform;
  model?: string;
  /** True when `model` is owner-typed free text (the "Custom" escape hatch
   *  in the model dropdown) rather than one of PLATFORM_MODELS' presets —
   *  see backend derive_tier_display's is_custom parameter. */
  isCustomModel?: boolean;
  tierType?: 'gaming' | 'activity';
  activityKind?: string;
  taxonomyKey?: string | null;
  attributes?: TierAttributes;
  /** Create-only — see backend HardwareTierCreate.individual_units. Absent
   *  or false = pooled capacity, never sent/used again after creation. */
  individualUnits?: boolean;
  /** Co-op: friends share ONE unit for coopExtraPlayerPrice per extra player/hr. */
  coopEnabled?: boolean;
  coopMaxPlayers?: number;
  coopExtraPlayerPrice?: number;
  /** A cabin / private room: booked as ONE unit, priced room fee + PCs.
   *  pricePerHour = room fee + one PC; coopExtraPlayerPrice = one more PC. */
  isRoom?: boolean;
  /** Screen refresh rate in Hz (144, 240...). */
  refreshRateHz?: number | null;
  /** FPS the owner measured per game key ({ valorant: 240 }). */
  fpsOverrides?: Record<string, number>;
  /** Shortest session (VR is often 15) and the length checkout starts on. Only
   *  15, 30 or 60 are valid now — above 1 hour every setup allows 30-minute
   *  steps regardless of this value. */
  minBookingMinutes?: number;
  defaultBookingMinutes?: number | null;
  /** Optional overrides for a 15/30-min session. Null/undefined = derived
   *  from pricePerHour (hourly/4, hourly/2). Only meaningful when
   *  minBookingMinutes allows that length. */
  price15m?: number | null;
  price30m?: number | null;
  /** Owner-set package prices, minutes -> ₹ (e.g. { "120": 280, "180": 400 }). */
  lengthPrices?: Record<string, number>;
  /** Longest session customers can book; null = 8 hours. */
  maxBookingMinutes?: number | null;
  /** Owner-set 30-min co-op price for 2 players; null = derived. */
  coopPrice30m?: number | null;
  /** Games that cost different here, by game key ({ gta6: { name: 'GTA 6', hour: 250 } }). {} clears. */
  gamePrices?: GamePrices;
}

export interface TierUpdateRequest {
  /** The setup's photo list (send the full list; [] clears). */
  photos?: string[];
  /** Activity tiers: true = named units (Table 1, 2…), false = one pooled count. */
  individualUnits?: boolean;
  name?: string;
  description?: string;
  specs?: TierSpecs;
  totalSeats?: number;
  appBookableSeats?: number;
  presetCategory?: PresetCategory | null;
  pricePerHour?: number;
  isActive?: boolean;
  activeSeatsCount?: number;
  platform?: Platform;
  model?: string;
  isCustomModel?: boolean;
  activityKind?: string;
  taxonomyKey?: string | null;
  attributes?: TierAttributes;
  /** Co-op: friends share ONE unit for coopExtraPlayerPrice per extra player/hr. */
  coopEnabled?: boolean;
  coopMaxPlayers?: number;
  coopExtraPlayerPrice?: number;
  /** A cabin / private room: booked as ONE unit, priced room fee + PCs.
   *  pricePerHour = room fee + one PC; coopExtraPlayerPrice = one more PC. */
  isRoom?: boolean;
  /** Screen refresh rate in Hz (144, 240...). */
  refreshRateHz?: number | null;
  /** FPS the owner measured per game key ({ valorant: 240 }). */
  fpsOverrides?: Record<string, number>;
  /** Shortest session (VR is often 15) and the length checkout starts on. Only
   *  15, 30 or 60 are valid now — above 1 hour every setup allows 30-minute
   *  steps regardless of this value. */
  minBookingMinutes?: number;
  defaultBookingMinutes?: number | null;
  /** Optional overrides for a 15/30-min session. Null/undefined = derived
   *  from pricePerHour (hourly/4, hourly/2). Only meaningful when
   *  minBookingMinutes allows that length. */
  price15m?: number | null;
  price30m?: number | null;
  /** Owner-set package prices, minutes -> ₹ (e.g. { "120": 280, "180": 400 }). */
  lengthPrices?: Record<string, number>;
  /** Longest session customers can book; null = 8 hours. */
  maxBookingMinutes?: number | null;
  /** Owner-set 30-min co-op price for 2 players; null = derived. */
  coopPrice30m?: number | null;
  /** Games that cost different here, by game key ({ gta6: { name: 'GTA 6', hour: 250 } }). {} clears. */
  gamePrices?: GamePrices;
}

export interface TierConfig {
  id: string;
  platform: Platform;
  model: string;
  totalSeats: number;
  appBookableSeats: number;
  pricePerHour: number;
  tierType: 'gaming' | 'activity';
  activityKind?: string;
  taxonomyKey?: string | null;
  attributes?: TierAttributes;
  /** True when `model` is owner-typed free text (the "Custom" escape hatch
   *  in the model dropdown) rather than one of PLATFORM_MODELS' presets. */
  isCustomModel?: boolean;
  /** The estimates the backend worked out for this saved setup (placeholders in the FPS box). */
  expectedFps?: ExpectedFps[];
  /** This component's own working state for the create-time toggle — see
   *  TierCreateRequest.individualUnits above for what it maps to on submit. */
  individualUnits?: boolean;
  /** Co-op: friends share ONE unit for coopExtraPlayerPrice per extra player/hr. */
  coopEnabled?: boolean;
  coopMaxPlayers?: number;
  coopExtraPlayerPrice?: number;
  /** A cabin / private room: booked as ONE unit, priced room fee + PCs.
   *  pricePerHour = room fee + one PC; coopExtraPlayerPrice = one more PC. */
  isRoom?: boolean;
  /** Screen refresh rate in Hz (144, 240...). */
  refreshRateHz?: number | null;
  /** FPS the owner measured per game key ({ valorant: 240 }). */
  fpsOverrides?: Record<string, number>;
  /** Shortest session (VR is often 15) and the length checkout starts on. Only
   *  15, 30 or 60 are valid now — above 1 hour every setup allows 30-minute
   *  steps regardless of this value. */
  minBookingMinutes?: number;
  defaultBookingMinutes?: number | null;
  /** Optional overrides for a 15/30-min session. Null/undefined = derived
   *  from pricePerHour (hourly/4, hourly/2). Only meaningful when
   *  minBookingMinutes allows that length. */
  price15m?: number | null;
  price30m?: number | null;
  /** Owner-set package prices, minutes -> ₹ (e.g. { "120": 280, "180": 400 }). */
  lengthPrices?: Record<string, number>;
  /** Longest session customers can book; null = 8 hours. */
  maxBookingMinutes?: number | null;
  /** Owner-set 30-min co-op price for 2 players; null = derived. */
  coopPrice30m?: number | null;
  /** Games that cost different here, by game key ({ gta6: { name: 'GTA 6', hour: 250 } }). {} clears. */
  gamePrices?: GamePrices;
}

export interface ConsoleInfo {
  key: string;
  label: string;
  tflops: number | null;
  resolution: string;
  storage: string;
  blurb: string;
}

export interface ExpectedFps {
  key: string;
  game: string;
  fps: number;
  estimated: boolean;
}
