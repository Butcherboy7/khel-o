import type { Listing, Workspace } from '@/lib/api/acquisition';
import type { CafeListItem } from '@/types';
import { isPc } from './words';

/** Build the exact object the public CafeCard renders, from the draft, so the intern sees the real card. */
export function buildPreviewCafe(ws: Workspace, eff: Listing): CafeListItem {
  const pcs = eff.setups.filter((s) => isPc(s.kind));
  const cons = eff.setups.filter((s) => !isPc(s.kind));
  const platforms = [...(pcs.length ? ['pc'] : []), ...(cons.some((c) => c.kind.startsWith('ps')) ? ['playstation'] : []), ...(cons.some((c) => c.kind.startsWith('xbox')) ? ['xbox'] : []), ...(cons.some((c) => c.kind === 'nintendo') ? ['nintendo'] : [])];
  const prices = [...eff.setups.map((s) => s.price?.amount), ...eff.activities.map((a) => a.price?.amount)].filter((n): n is number => typeof n === 'number' && n > 0);
  const photos = [...eff.photos].filter((p) => p.source !== 'permission_pending' && p.category !== 'price_menu').sort((a, b) => (b.cover ? 1 : 0) - (a.cover ? 1 : 0) || a.order - b.order);
  const card = {
    id: ws.cafe.id, slug: ws.cafe.slug, name: eff.profile.name || ws.cafe.name, addressLine2: eff.profile.area ?? ws.cafe.area, city: eff.profile.city || ws.cafe.city,
    state: eff.profile.state || '', averageRating: 0, totalReviews: 0, startingPrice: prices.length ? Math.min(...prices) : null,
    tierNames: eff.setups.map((s) => s.name), platforms, platformsComplete: eff.setups.length > 0,
    activityKinds: eff.activities.map((a) => a.customName || a.taxonomyKey.replace(/[._-]/g, ' ')),
    photos: photos.map((p) => ({ url: p.url, category: p.category })), hasActivePromotion: false, verificationStatus: 'verified', isActive: true,
    totalSeats: eff.setups.reduce((n, s) => n + (s.quantity || 0), 0) || null, amenities: eff.profile.amenities ?? [], description: eff.profile.description ?? null,
    openingTime: eff.profile.openingTime ?? null, closingTime: eff.profile.closingTime ?? null, isLeadListing: true, waitlistCount: ws.demand.votes, waitlistGoal: 30,
    hasGta6: eff.setups.some((s) => s.games.some((g) => /gta\s*6/i.test(g))),
  };
  return card as unknown as CafeListItem;
}
