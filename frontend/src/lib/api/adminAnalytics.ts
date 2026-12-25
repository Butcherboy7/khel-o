import { apiClient, call } from './client';

export interface ExecutiveDashboard {
  totalUsers: number;
  totalCafes: number;
  activeCafes: number;
  newUsersThisPeriod: number;
  newCafesThisPeriod: number;
  bookingsThisPeriod: number;
  gmv: number;
  khelRevenue: number;
  avgBookingValue: number;
  cancellationRate: number;
  repeatBookingRate: number;
  periodDays: number;
}

export async function getExecutiveDashboard(periodDays = 30): Promise<ExecutiveDashboard> {
  return call(() => apiClient.get('/api/v1/admin/analytics/executive', { params: { periodDays } }));
}

export interface CafePerformanceItem {
  cafeId: string;
  cafeName: string;
  city: string;
  bookings: number;
  gmv: number;
  cancellations: number;
  repeatCustomers: number;
  avgBookingValue: number;
  topGame: string | null;
}

export async function getCafePerformance(): Promise<CafePerformanceItem[]> {
  return call(() => apiClient.get('/api/v1/admin/analytics/cafes'));
}

export interface SetupPerformanceItem {
  platform: string;
  bookings: number;
  gmv: number;
  totalSeats: number;
  utilizationHours: number;
}

export async function getSetupPerformance(): Promise<SetupPerformanceItem[]> {
  return call(() => apiClient.get('/api/v1/admin/analytics/setups'));
}

export interface CityGeographyItem {
  city: string;
  cafeCount: number;
  bookings: number;
  gmv: number;
}

export async function getGeography(): Promise<CityGeographyItem[]> {
  return call(() => apiClient.get('/api/v1/admin/analytics/geography'));
}

export interface RevenueBreakdown {
  gmv: number;
  khelRevenue: number;
  ownerSettlements: number;
  revenueByCity: Record<string, number>;
  revenueByPlatform: Record<string, number>;
  /** Bookings that used a campaign offer. listPrice - discount = cafeShare; cafeShare + kheloFee = customerPaid. */
  campaigns?: {
    campaign: string;
    bookings: number;
    listPrice: number;
    discount: number;
    customerPaid: number;
    kheloFee: number;
    cafeShare: number;
  }[];
}

export async function getRevenueBreakdown(): Promise<RevenueBreakdown> {
  return call(() => apiClient.get('/api/v1/admin/analytics/revenue'));
}

export interface MarketplaceHealth {
  totalBookings: number;
  completedCount: number;
  cancelledCount: number;
  noShowCount: number;
  failedCount: number;
  totalSearches: number;
  searchesWithNoResults: number;
}

export async function getMarketplaceHealth(): Promise<MarketplaceHealth> {
  return call(() => apiClient.get('/api/v1/admin/analytics/marketplace-health'));
}

export interface AttributionItem {
  source: string;
  users: number;
  bookings: number;
  gmv: number;
}

export async function getMarketingAttribution(): Promise<AttributionItem[]> {
  return call(() => apiClient.get('/api/v1/admin/analytics/attribution'));
}

export interface FunnelData {
  searches: number;
  venueViews: number;
  bookingsStarted: number;
  bookingsConfirmedOrCompleted: number;
}

export async function getFunnel(): Promise<FunnelData> {
  return call(() => apiClient.get('/api/v1/admin/analytics/funnels'));
}

export type TrafficGranularity = 'day' | 'week' | 'month';

export interface TrafficTotals {
  visitors: number;
  pageViews: number;
  activeUsers: number;
  signups: number;
  bookings: number;
}

export interface TrafficData {
  granularity: TrafficGranularity;
  start: string;
  end: string;
  totals: TrafficTotals;
  previousTotals: TrafficTotals;
  series: (TrafficTotals & { bucket: string })[];
  topPages: { path: string; views: number }[];
}

export async function getTraffic(granularity: TrafficGranularity, periods: number): Promise<TrafficData> {
  return call(() => apiClient.get('/api/v1/admin/analytics/traffic', { params: { granularity, periods } }));
}

export interface CampaignItem {
  id: string;
  name: string;
  source: string;
  medium: string;
  landingPage: string;
}

export async function getCampaigns(): Promise<CampaignItem[]> {
  return call(() => apiClient.get('/api/v1/admin/analytics/campaigns'));
}

export interface CampaignStats {
  campaignId: string;
  visits: number;
  uniqueVisitors: number;
  returningVisitors: number;
  ctaClicks: number;
  instagramClicks: number;
  signups: number;
  bookings: number;
  revenue: number;
}

export async function getCampaignStats(campaignId: string): Promise<CampaignStats> {
  return call(() => apiClient.get(`/api/v1/admin/analytics/campaigns/${campaignId}`));
}

export interface ShareTotals {
  shares: number;
  opens: number;
  signups: number;
  bookings: number;
}

export interface ShareReport {
  start: string;
  end: string;
  totals: ShareTotals;
  byChannel: (ShareTotals & { channel: string })[];
  byCafe: (ShareTotals & { cafeId: string; cafeName: string })[];
}

export async function getShareReport(start: string, end: string): Promise<ShareReport> {
  return call(() => apiClient.get('/api/v1/admin/analytics/shares', { params: { start, end } }));
}

// ---- Ad campaign funnel & area report (growth_report_service) ----

export interface AdCampaignOption {
  source: string;
  campaign: string | null;
  sessions: number;
  first: string;
  last: string;
}

export interface NamedCount {
  name: string;
  sessions: number;
}

export type AdviceTone = 'fix' | 'watch' | 'good' | 'info';

/** Plain-language next steps worked out on the server from the report's own numbers. */
export interface CampaignAdvice {
  verdict: 'empty' | 'early' | 'leaking' | 'working';
  headline: string;
  biggestLeak: { key: string; label: string; lost: number; of: number; where: string | null } | null;
  steps: { key: string; tone: AdviceTone; title: string; detail: string; todo: string }[];
}

export interface AdCampaignReport {
  advice?: CampaignAdvice;
  source: string;
  campaign: string | null;
  from: string;
  to: string;
  funnel: { key: string; label: string; sessions: number; ofLanded: number; ofPrevious: number | null }[];
  totals: {
    visitors: number;
    searched: number;
    viewedCafe: number;
    notifyMe: number;
    bookingStarted: number;
    signedIn: number;
    newAccounts: number;
    booked: number;
    bookings: number;
    gmv: number;
    cameBack: number;
    sharedLocation: number;
    googleSigninFailed: number;
  };
  checkout: {
    bookingStarted: number;
    loginShown: number;
    paymentOpened: number;
    paymentFailed: number;
    paymentDismissed: number;
    completed: number;
  };
  /** Test-device and staff/owner visitors left out of this report. */
  internalExcluded: number;
  byAd: { ad: string; sessions: number; viewedCafe: number; acted: number; booked: number }[];
  /** Taps counted once per visitor, keyed by action name. */
  actions?: Record<string, number>;
  engagement?: { measured: number; stayed10s: number; bounced: number; medianSecs: number; medianScroll: number };
  devices: NamedCount[];
  inAppBrowser: NamedCount[];
  visitorType: NamedCount[];
  areas: NamedCount[];
  cities: NamedCount[];
  daily: { date: string; sessions: number }[];
  cafes: {
    cafeId: string;
    name: string;
    area: string;
    isLeadListing: boolean;
    views: number;
    notifyMe: number;
    bookingStarts: number;
    bookings: number;
  }[];
}

export async function listAdCampaigns(): Promise<{ campaigns: AdCampaignOption[] }> {
  return call(() => apiClient.get('/api/v1/admin/analytics/ad-campaigns'));
}

export async function getAdCampaignReport(params: {
  source: string;
  campaign?: string | null;
  from: string;
  to: string;
  includeInternal?: boolean;
}): Promise<AdCampaignReport> {
  return call(() =>
    apiClient.get('/api/v1/admin/analytics/ad-campaigns/report', {
      params: {
        source: params.source,
        campaign: params.campaign || undefined,
        from: params.from,
        to: params.to,
        includeInternal: params.includeInternal || undefined,
      },
    })
  );
}

export interface AreaRow {
  area: string;
  playersNearby: number;
  cafeViewers: number;
  notifyMe: number;
  cafes: { live: number; comingSoon: number };
  bookings: number;
  gmv: number;
  uniqueBookers: number;
  avgBookingValue: number | null;
  avgHours: number | null;
  avgPerHour: number | null;
  peakHour: number | null;
  peakDay: string | null;
  lowData: boolean;
}

export interface AreaReport {
  city: string;
  days: number;
  totals: {
    visitors: number;
    sharedLocation: number;
    cafeViewers?: number;
    notifyMe?: number;
    bookings: number;
    gmv: number;
    avgBookingValue: number | null;
  };
  areas: AreaRow[];
  flows: { from: string; to: string; sessions: number }[];
  cities: { city: string; sessions: number }[];
}

export async function getAreaReport(city: string, days: number): Promise<AreaReport> {
  return call(() => apiClient.get('/api/v1/admin/analytics/areas', { params: { city, days } }));
}

export interface BotBlocks {
  days: number;
  blocked: number;
  allowed: number;
  byKind: Record<string, number>;
  byReason: Record<string, number>;
  daily: { date: string; blocked: number }[];
}

/** Sign-up / login / reset attempts the invisible bot checks stopped. */
export async function getBotBlocks(days = 14): Promise<BotBlocks> {
  return call(() => apiClient.get('/api/v1/admin/analytics/bot-blocks', { params: { days } }));
}

// ---- Conversion: why people don't book ----
export interface FunnelStep {
  key: string;
  label: string;
  sessions: number;
  fromPrevious: number | null;
  lost: number;
  fromDatabase?: boolean;
}
export interface ConversionPageRow {
  path: string;
  views: number;
  avgSecs: number | null;
  medianSecs: number | null;
  avgScroll: number | null;
  exits: number;
  exitRate: number | null;
}
export interface ConversionReport {
  days: number;
  sessions: number;
  instantBounces: number;
  loginAsked: number;
  paymentProblems: number;
  leaks: { title: string; detail: string; area: string }[];
  bookingFunnel: FunnelStep[];
  dropFunnel: FunnelStep[];
  channels: { channel: string; sessions: number; cafe: number; start: number; pay: number; bounced: number; bounceRate: number | null; startRate: number | null }[];
  pages: ConversionPageRow[];
  sections: ConversionPageRow[];
  landings: { path: string; sessions: number; bounced: number; start: number; bounceRate: number | null; startRate: number | null }[];
  searches: {
    total: number;
    typed: number;
    top: { query: string; times: number }[];
    zeroResults: { query: string; times: number; cities: string[] }[];
  };
  devices: { device: string; sessions: number; start: number; pay: number }[];
  actions: { action: string; sessions: number; times: number }[];
  invitedVisits: number;
  unpaid: { reference: string; bookingStatus: string; amount: number; reason: string | null; at: string | null; cafe: string }[];
}

export async function getConversion(days: number): Promise<ConversionReport> {
  return call(() => apiClient.get('/api/v1/admin/analytics/conversion', { params: { days } }));
}

// ---- Behaviour: the people funnel ----
export interface BehaviourStep {
  key: string;
  label: string;
  people: number;
  /** Which step the percentage is measured against (search and café are both against visitors). */
  of: string | null;
  fromPrevious: number | null;
  /** True when this step is bigger than the one above it, so a percentage would be misleading. */
  notComparable?: boolean;
  lost: number;
  fromDatabase?: boolean;
}
export interface BehaviourReport {
  from: string;
  to: string;
  days: number;
  headline: { visitors: number; signups: number; paid: number; showedUp: number; instantBounces: number };
  funnel: BehaviourStep[];
  cafes: { cafeId: string; name: string; city: string; viewed: number; started: number; booked: number; showedUp: number; skipped: number; viewToBook: number | null }[];
  hours: { hour: number; sessions: number; booked: number }[];
  areas: { city: string; sessions: number; started: number; startRate: number | null }[];
  searches: { top: { query: string; times: number }[]; zeroResults: { query: string; times: number; cities: string[] }[] };
  filters: { filter: string; people: number }[];
  quickAnswers?: { key: string; question: string; people: number; answers: { answer: string; people: number; share: number | null }[] }[];
}

export async function getBehaviour(from: string, to: string): Promise<BehaviourReport> {
  return call(() => apiClient.get('/api/v1/admin/analytics/behaviour', { params: { from, to } }));
}

export type MoneyRange = '7d' | '30d' | '90d' | 'all' | 'custom';

export interface MoneyTotals {
  bookings: number; customerPaid: number; bookingFees: number; priceDrops: number; razorpay: number; rewards: number;
  cafeShare: number; pocket: number; waivedFees: number; tournamentEntries: number; tournamentRazorpay: number; tournamentNet: number; tournamentPayments: number; revenue: number; pocketPerBooking: number; avgBooking: number; payingPlayers: number; repeatRate: number;
}
export interface MoneyBucket { bucket: string; label: string; bookings: number; customerPaid: number; pocket: number; newPlayers: number }
export interface MoneyOverview {
  range: { key: string; start: string; end: string; days: number; granularity: 'day' | 'week' | 'month'; firstDay: string };
  razorpayRatePct: number;
  razorpayFeesFrom: string;
  allTime: { bookingsPocket: number; tournamentEntries: number; tournamentRazorpay: number; revenue: number; razorpayCharged: number; playersPaid: number; bookings: number; tournamentPayments: number; firstDay: string };
  totals: MoneyTotals;
  previous: { bookings: number; customerPaid: number; pocket: number } | null;
  series: MoneyBucket[];
  topCafes: { cafe: string; city: string; bookings: number; customerPaid: number; pocket: number }[];
  players: { total: number; newInRange: number; cancelledInRange: number };
  cash: { inBankNow: number; waitingOnRazorpay: number; fronted: number; handedToCafes: number; payoutsNotLogged: number; loggedPayouts: number; pocketAllTime: number };
}

export async function getMoneyOverview(p: { range: MoneyRange; start?: string; end?: string; razorpayRate: number }): Promise<MoneyOverview> {
  return call(() => apiClient.get('/api/v1/admin/analytics/money', { params: { range: p.range, start: p.start, end: p.end, razorpayRate: p.razorpayRate } }));
}
