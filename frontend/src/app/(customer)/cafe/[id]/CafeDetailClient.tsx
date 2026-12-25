'use client';


import { PhotoViewer } from '@/components/customer/PhotoViewer';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cafeAsksFirst, getGta6Config, gta6Asks } from '@/lib/api/gta6Requests';
import { overGoalLine } from '@/lib/voteHype';
import Link from 'next/link';
import { useParams, useRouter, usePathname } from 'next/navigation';
import {
  MapPin,
  Clock,
  Star,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Share2,
  Navigation,
  Gamepad2,
  Users,
  CheckCircle2,
  Images,
  Tag,
  X,
  ArrowRight,
  MessageCircle,
} from 'lucide-react';
import { getCafe, cafePath, getCafeLive } from '@/lib/api/cafes';
import { listCafeReviews, createReview, getReviewSettings, editReview, reviewPageLink } from '@/lib/api/reviews';
import { getAmenityDisplay } from '@/lib/amenities';
import { listBookings } from '@/lib/api/bookings';
import { getWaitlistStatus, joinWaitlist, leaveWaitlist, type UnlockedBadge } from '@/lib/api/waitlist';
import { HelperEmblem, HELPER_BADGE_COPY } from '@/components/customer/HelperEmblem';
import { NotifyMeSheet, type NotifyStep } from '@/components/customer/NotifyMeSheet';
import { LeadSlotSheet } from '@/components/customer/LeadSlotSheet';
import { OwnerIntroForm } from '@/components/customer/OwnerIntroForm';
import { queryKeys } from '@/hooks/queries/keys';
import { BottomSheet, Button, Skeleton, ErrorState } from '@/components/ui';
import { PLATFORMS } from '@/constants/platforms';
import { PlatformIcon } from '@/components/icons/PlatformIcons';
import dynamic from 'next/dynamic';

const GoogleLocationDisplay = dynamic(
  () => import('@/components/maps/GoogleLocationDisplay').then((m) => m.GoogleLocationDisplay),
  {
    ssr: false,
    loading: () => (
      <div className="h-44 w-full rounded-2xl bg-surface border border-border flex items-center justify-center text-caption text-text-secondary animate-pulse">
        Loading interactive map...
      </div>
    ),
  }
);
import { ShareModal } from '@/components/customer/ShareModal';
import { createShare } from '@/lib/share';
import { LoginRequiredDialog } from '@/components/auth/LoginRequiredDialog';
import { ActivitiesSection } from '@/components/customer/ActivitiesSection';
import { SetupPhotosSection } from '@/components/customer/SetupPhotosSection';
import { PhotoCarousel, Dots } from '@/components/customer/PhotoCarousel';
import { SetupExtras, SetupSpecGrid, pcSpecItems } from '@/components/customer/SetupSpecs';
import { GamePoster } from '@/components/customer/GamePoster';
import { ScrollRow } from '@/components/ui/ScrollRow';
import { Gta6Sticker } from '@/components/gta6/Gta6Sticker';
import { PcCompare, ConsoleCompare } from '@/components/customer/TierCompare';
import { OfferChip, OfferLine } from '@/components/customer/OfferChip';
import { useCampaign } from '@/hooks/useCampaign';
import { optimizedImg, fallBackToOriginal } from '@/lib/imageUrl';
import { offerUrgency, offerLabelWithMode, hourlyOffer } from '@/lib/offers';

import { useAuthStore } from '@/store/authStore';
import { ReviewPhotos } from '@/components/reviews/ReviewPhotos';
import { AdminContextBar } from '@/components/admin/AdminContextBar';
import { CafeDropBanner } from '@/components/customer/CafeDropBanner';
import { HostedHere } from '@/components/challenge/HostedHere';
import { useLocationStore } from '@/store/locationStore';
import { calculateDistance, formatDistance, isCafeOpenNow, isOpen24h, hoursText, formatTime, titleCaseCity, noBreakHyphens, customerPrice } from '@/lib/format';
import { firstBookingOfferLive } from '@/lib/pricing';
import { fireAnalyticsEvent, trackAction } from '@/lib/api/analyticsEvents';
import { InfoTip } from '@/components/shared/InfoTip';
import { DemandNote } from '@/components/customer/DemandNote';
import { CafeSectionNav, type SectionLink } from '@/components/customer/CafeSectionNav';
import { CUSTOMER_INFO } from '@/lib/customerGuideCopy';
import type { CafeDetail } from '@/types';

interface CafeDetailClientProps {
  /** Fetched server-side so the first paint (and search-engine crawlers) see
      real café content instead of a loading skeleton. Undefined when the
      server-side fetch failed — the client query below still tries again. */
  initialCafe?: CafeDetail;
  /** Server-rendered waitlist count for a "Booking soon" café, so the number
      is in the page crawlers and link previews read. */
  initialWaitlist?: { count: number; goal: number };
}

export function CafeDetailClient({ initialCafe, initialWaitlist }: CafeDetailClientProps) {
  const params = useParams();
  const router = useRouter();
  const pathname = usePathname();
  // The URL segment may be a slug; every API call below (reviews, waitlist,
  // analytics) needs the real id, which the server-fetched café carries.
  const cafeId = initialCafe?.id ?? (params.id as string);

  useEffect(() => {
    // Where they came from: the list or a search (set when a card is tapped), else a direct link.
    let source = 'direct';
    try {
      source = sessionStorage.getItem('khelo-cafe-source') || 'direct';
      sessionStorage.removeItem('khelo-cafe-source');
    } catch {}
    fireAnalyticsEvent('venue_viewed', { cafeId, metadata: { source } });
    // Fires exactly once per mount of a given café's detail page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cafeId]);

  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { userLat, userLng } = useLocationStore();
  const heroRef = useRef<HTMLDivElement>(null);

  const campaign = useCampaign(initialCafe?.id);
  const promoSuffix = campaign.code ? `&promoCode=${encodeURIComponent(campaign.code)}` : '';
  const [photoTierId, setPhotoTierId] = useState<string | null>(null);
  const [showFullDescription, setShowFullDescription] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [isShareOpen, setIsShareOpen] = useState(false);
  // Tapping a Photos/Menu thumbnail opens this in place, over whatever the
  // user was scrolled to — it previously called jumpToPhoto's
  // heroRef.scrollIntoView, which yanked the page up to the hero every time,
  // regardless of how far down the user had scrolled to find that thumbnail.
  const [lightbox, setLightbox] = useState<{ open: boolean; images: string[]; index: number }>({
    open: false,
    images: [],
    index: 0,
  });

  const [newRating, setNewRating] = useState(5);
  const [newComment, setNewComment] = useState('');
  const [editingReview, setEditingReview] = useState(false);
  const [editRating, setEditRating] = useState(5);
  const [editComment, setEditComment] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [submittedReview, setSubmittedReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [showLoginPrompt, setShowLoginPrompt] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.cafes.detail(cafeId),
    queryFn: () => getCafe(cafeId).then((res) => res.cafe),
    enabled: Boolean(cafeId),
    staleTime: 60_000,
    initialData: initialCafe,
  });

  // Stations free to book right now, per tier — the strongest "go now"
  // signal on the page. Lead listings take no bookings, so no query.
  const { data: liveData } = useQuery({
    queryKey: ['cafes', 'live', cafeId],
    queryFn: () => getCafeLive(cafeId),
    enabled: Boolean(cafeId) && initialCafe?.isLeadListing !== true,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const { data: serverReviewsData, refetch: refetchReviews } = useQuery({
    queryKey: ['cafe-reviews', cafeId],
    queryFn: () => listCafeReviews(cafeId, { limit: 50 }),
    enabled: Boolean(cafeId),
  });

  const isLead = data?.isLeadListing === true;
  // Approved, owner on board, bookings not switched on yet: nothing to vote for, only a day to wait for.
  const opensSoon = isLead && data?.bookingOpensSoon === true;
  // What a customer pays: KHEL-O's ₹1 off a round price (₹150 -> ₹149). A lead
  // café isn't bookable on KHEL-O yet, so it shows its own price.
  const shownPrice = (n: number) => (isLead ? n : customerPrice(n));

  const { data: gta6Cfg } = useQuery({ queryKey: ['gta6-config'], queryFn: getGta6Config, staleTime: 60_000, retry: false });
  const { data: waitlist, refetch: refetchWaitlist } = useQuery({
    queryKey: ['waitlist', cafeId],
    queryFn: () => getWaitlistStatus(cafeId),
    enabled: Boolean(cafeId) && isLead,
    staleTime: 30_000,
    // Placeholder, not initialData: the server copy can't know whether this
    // visitor already joined, so it must not count as fresh.
    placeholderData: initialWaitlist ? { ...initialWaitlist, joined: false } : undefined,
  });
  const joined = waitlist?.joined ?? false;
  const waitingCount = waitlist?.count ?? 0;
  const waitlistGoal = waitlist?.goal ?? 30;
  const [isJoining, setIsJoining] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  // Booking soon café: "Check a slot for me" (we phone the café). tier = the setup the player tapped, if any.
  const [slotOpen, setSlotOpen] = useState(false);
  const [slotTier, setSlotTier] = useState<{ id: string; name: string; pricePerHour: number } | null>(null);
  const [notifyStep, setNotifyStep] = useState<NotifyStep>('signin');
  const [shareCopied, setShareCopied] = useState(false);
  const [ownerIntroOpen, setOwnerIntroOpen] = useState(false);
  const [unlockedBadge, setUnlockedBadge] = useState<UnlockedBadge | null>(null);
  const queryClient = useQueryClient();
  const votesLeft = Math.max(waitlistGoal - waitingCount, 0);

  // A friend landing on a shared vote link gets asked once, right away —
  // that's the whole reason the link was sent. Once per café per session,
  // and never to someone who already voted.
  const waitlistLoaded = waitlist !== undefined;
  useEffect(() => {
    if (!isLead || !waitlistLoaded || joined) return;
    const params = new URLSearchParams(window.location.search);
    // The Vote button on /vote: the person already chose, so open the vote straight away, every time.
    if (params.get('vote') === '1') {
      setNotifyStep('signin');
      setNotifyOpen(true);
      return;
    }
    if (params.get('utm_source') !== 'share') return;
    const key = `khelo-vote-invite-${cafeId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch {
      // No sessionStorage: may ask again on refresh, which is harmless.
    }
    setNotifyStep('invite');
    setNotifyOpen(true);
  }, [isLead, waitlistLoaded, joined, cafeId]);

  const handleShareWaitlist = async () => {
    const shareText = `Bro help me out, vote to get ${data?.name ?? 'this café'} on KHEL-O so we can book it online. Hit the goal and everyone who voted gets an exclusive launch deal. Takes 2 secs 🫶`;
    const shareUrl = createShare(
      { path: cafePath(data ?? { id: cafeId }), context: 'waitlist', cafeId, campaign: data?.slug ?? cafeId },
      'native'
    );
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: `Vote for ${data?.name ?? 'this café'} on KHEL-O`, text: shareText, url: shareUrl });
        return;
      } catch {
        // User cancelled the native share sheet — fall through to clipboard copy.
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(`${shareText} ${shareUrl}`);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    }
  };

  // Sign-in is required to vote (a vote earns a badge and XP). Signed-out
  // visitors get the sheet: one-tap Google votes in the same tap, or they
  // sign in by email and come back. Signed-in visitors vote on the spot.
  const castVote = useCallback(
    async (method: string) => {
      const result = await joinWaitlist(cafeId);
      setUnlockedBadge(result.badgeUnlocked ?? null);
      fireAnalyticsEvent('notify_me', { cafeId, metadata: { method } });
      await refetchWaitlist();
      // The new badge and XP should be on the achievements page and profile straight away.
      void queryClient.invalidateQueries({ queryKey: ['rewards'] });
    },
    [cafeId, refetchWaitlist, queryClient],
  );

  const joinFromSheet = useCallback(() => castVote('google'), [castVote]);

  // Asking for a slot needs an account (we message them the answer). Signed-out players sign in and come straight back.
  const openSlotSheet = (tier: { id: string; name: string; pricePerHour: number } | null = null) => {
    if (!isAuthenticated) {
      router.push(`/login?redirect=${encodeURIComponent(pathname)}`);
      return;
    }
    fireAnalyticsEvent('lead_slot_open', { cafeId, metadata: { tier: tier?.name ?? null } });
    setSlotTier(tier);
    setSlotOpen(true);
  };

  const handleNotifyMe = async () => {
    if (isJoining) return;
    if (!isAuthenticated && !joined) {
      setNotifyStep('signin');
      setNotifyOpen(true);
      return;
    }
    setIsJoining(true);
    try {
      if (joined) {
        await leaveWaitlist(cafeId);
        await refetchWaitlist();
      } else {
        await castVote('signed_in');
        setNotifyStep('done');
        setNotifyOpen(true);
      }
    } finally {
      setIsJoining(false);
    }
  };

  const { data: userBookingsData } = useQuery({
    queryKey: ['user-cafe-bookings', cafeId, user?.id],
    queryFn: () => listBookings({ limit: 20 }),
    enabled: Boolean(user?.id && cafeId),
  });

  // Temporary admin toggle (PlatformSetting.reviews_require_booking) — when
  // off, anyone can post a review without an eligible completed booking.
  const { data: reviewSettings } = useQuery({
    queryKey: ['review-settings'],
    queryFn: getReviewSettings,
    staleTime: 5 * 60 * 1000,
  });
  const reviewsRequireBooking = reviewSettings?.requireBooking ?? true;

  // A link ending in #write-review (the review QR, the Tekken rate link) can't
  // rely on the browser's own anchor jump: the card only exists once the café
  // has loaded. Scroll to it when it appears, and once more when the reviews
  // list has loaded above it and pushed it down.
  const reviewsLoaded = serverReviewsData !== undefined;
  useEffect(() => {
    if (isLoading || !data || window.location.hash !== '#write-review') return;
    const t = window.setTimeout(() => {
      document.getElementById('write-review')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 350);
    return () => window.clearTimeout(t);
  }, [isLoading, data, reviewsLoaded]);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6 max-w-6xl mx-auto py-4">
        <Skeleton className="h-80 w-full rounded-3xl" />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-8 w-2/3 rounded-xl" />
          <Skeleton className="h-4 w-1/3 rounded-lg" />
          <Skeleton className="h-32 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <ErrorState
        title="Café not found"
        message={(error as Error)?.message || 'Could not fetch café details.'}
        onRetry={() => refetch()}
      />
    );
  }

  const cafe = data;
  const distanceLabel =
    userLat != null && userLng != null && cafe.latitude != null && cafe.longitude != null
      ? formatDistance(calculateDistance(userLat, userLng, cafe.latitude, cafe.longitude))
      : null;
  // Real photos only — a café with none gets the branded gradient fallback
  // below, never a stock photo of an unrelated venue standing in as "its" photo.
  const photosList = cafe.photos && cafe.photos.length > 0 ? cafe.photos.map((p) => p.url) : [];
  const currentPhoto = photosList[photoIndex % photosList.length];
  // Each photo's main colour, painted behind it while it loads.
  const photoBg = (i: number) => {
    const color = cafe.photos?.[i % Math.max(photosList.length, 1)]?.color;
    return color ? { backgroundColor: color } : undefined;
  };
  const minPrice = cafe.tiers && cafe.tiers.length > 0 ? Math.min(...cafe.tiers.map((t) => t.pricePerHour)) : 100;
  const gamingTiers = (cafe.tiers ?? []).filter((t) => t.tierType !== 'activity');
  const activityTiers = (cafe.tiers ?? []).filter((t) => t.tierType === 'activity');
  // RAM/Monitor rows in the comparison table are PC-only specs — showing
  // that table for a console-only café (e.g. PS5-only) is just dashes,
  // so only offer it when at least one tier actually has PC specs.
  // Picking the tier here (instead of only on the booking page) removes an
  // entire duplicate step — the booking page shows the exact same tier
  // cards, so a user reads specs once here rather than twice. Defaults to
  // the cheapest GAMING tier so "Book now" opens on the same card the
  // visible "Hardware tiers" section shows as selected — defaulting to the
  // cheapest tier overall let an Activity priced below every gaming tier
  // win silently, sending a visitor into an Activity booking they never
  // picked while nothing above looked selected. Falls back to the cheapest
  // Activity only when the café has no gaming tiers at all, so a
  // Snooker-only café still gets a sensible "Book now" default.
  const defaultTierPool = gamingTiers.length > 0 ? gamingTiers : activityTiers;
  const cheapestTier =
    defaultTierPool.length > 0
      ? [...defaultTierPool].sort((a, b) => a.pricePerHour - b.pricePerHour)[0]
      : null;
  const activeTier = cheapestTier;
  // Hourly price after the setup's live offer, by the same rule as its card; null = none.
  const barPrice = activeTier ? hourlyOffer(activeTier.pricePerHour, activeTier.activePromotion)?.price ?? null : null;

  // isCafeOpenNow treats missing hours as open; with no hours on file we
  // say nothing rather than claim a real business is open.
  const hoursKnown = Boolean(cafe.openingTime && cafe.closingTime);
  const isOpenNow = hoursKnown && isCafeOpenNow(cafe.openingTime, cafe.closingTime);
  const openStatusLabel = !hoursKnown
    ? null
    : isOpen24h(cafe.openingTime, cafe.closingTime)
      ? 'Open 24 hours'
      : isOpenNow
      ? `Open till ${formatTime(cafe.closingTime!)}`
      : `Opens ${formatTime(cafe.openingTime!)}`;
  // "DG Gaming Cafe, Bowenpally" -> "Bowenpally": the café's own name
  // repeated in its address adds nothing next to the title.
  // Where "Directions" and the address open: the café's own Maps link, else its pin, else a search for its address.
  const mapsHref =
    cafe.googleMapsUrl ||
    (cafe.latitude != null && cafe.longitude != null
      ? `https://www.google.com/maps/search/?api=1&query=${cafe.latitude},${cafe.longitude}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([cafe.name, cafe.addressLine1, cafe.city].filter(Boolean).join(', '))}`);
  const gta6NoteTierId = gamingTiers.find((t) => t.runsGta6)?.id;
  // The wider area people know ("Gachibowli"), not the building: the last readable part of the address,
  // after dropping door numbers, building words, the city, the state and the pincode.
  const area =
    (cafe.addressLine1 || '')
      .split(',')
      .map((part) => part.trim())
      .filter(
        (part) =>
          part &&
          part.toLowerCase() !== cafe.name.toLowerCase() &&
          part.toLowerCase() !== (cafe.city || '').toLowerCase() &&
          !/^(telangana|karnataka|maharashtra|india)$/i.test(part) &&
          !/\d/.test(part) &&
          !/\b(house|flat|floor|plot|shop|door|building|apartments?|near|opp|opposite|beside|behind|platinum|towers?|complex|plaza|mall)\b/i.test(part),
      )
      .slice(-1)[0] || titleCaseCity(cafe.city);
  const freeNowByTier = new Map((liveData?.tiers ?? []).map((t) => [t.tierId, t.freeNow]));

  const amenityBadges = (cafe.amenities ?? []).slice(0, 3).map((a) => getAmenityDisplay(a));

  const fetchedReviews = serverReviewsData?.items ?? [];
  // The signed-in visitor's own review of this café, if any: shown with an
  // Edit button, and it replaces the "leave a review" form.
  const myReview = user ? fetchedReviews.find((r) => r.gamerId === user.id) : undefined;
  const reviewDate = (iso: string) =>
    new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const ratingCounts = [5, 4, 3, 2, 1].map((star) => ({
    star,
    count: fetchedReviews.filter((r) => Math.round(r.rating) === star).length,
  }));
  const maxRatingCount = Math.max(1, ...ratingCounts.map((r) => r.count));

  const nextPhoto = () => setPhotoIndex((prev) => (prev + 1) % photosList.length);
  const prevPhoto = () => setPhotoIndex((prev) => (prev - 1 + photosList.length) % photosList.length);
  const jumpToPhoto = (idx: number) => {
    setPhotoIndex(idx);
    heroRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openLightbox = (images: string[], index: number) => setLightbox({ open: true, images, index });
  const closeLightbox = () => setLightbox((prev) => ({ ...prev, open: false }));

  const sectionLinks: SectionLink[] = [
    ...(gamingTiers.length > 0 || activityTiers.length > 0 ? [{ id: 'setups', label: 'Setups' }] : []),
    ...(gamingTiers.length > 0 && Boolean(cafe.supportedGames && Object.values(cafe.supportedGames).some((g) => g.length > 0)) ? [{ id: 'games', label: 'Games' }] : []),
    ...(photosList.length > 0 ? [{ id: 'photos', label: 'Photos' }] : []),
    { id: 'location', label: 'Location' },
    ...(!isLead ? [{ id: 'reviews', label: 'Reviews' }] : []),
  ];

  return (
    // CustomerShell's <main> already reserves pb-24/md:pb-12 for the mobile
    // bottom nav. This page also has its own fixed "Book now" bar stacked
    // above that nav, so it needs clearance beyond the shell's default. The
    // bar is variable-height (the isLead branch below can add a contact-input
    // row and a waiting-count line), so this padding is sized generously for
    // the tallest variant rather than pixel-matched to the shortest one —
    // pb-20/md:pb-12 was tuned to the single-row case and the bar clipped
    // into the Reviews section whenever it grew taller (or even at its
    // shortest, on some viewports — this was reported as unreadable overlap
    // on ordinary bookable cafés too, not just the lead-listing variant).
    <div className="grid grid-cols-1 gap-6 max-w-6xl mx-auto pb-40 md:pb-20 lg:grid-cols-2 lg:gap-x-10">
      <div className="lg:col-span-2 [&:empty]:hidden"><AdminContextBar cafeId={cafe.id} label={cafe.name} count={cafe.totalReviews} /></div>
      {/* Hero Header Image with Gallery Arrows */}
      <div ref={heroRef} className="relative h-40 sm:h-64 md:h-96 lg:col-span-2 lg:h-[26rem] w-full overflow-hidden rounded-3xl bg-secondary shadow-float group scroll-mt-4" style={photoBg(photoIndex)}>
        {photosList.length > 0 ? (
          <PhotoCarousel
            photos={(cafe.photos ?? []).map((p) => ({ url: p.url, color: p.color }))}
            alt={cafe.name}
            index={photoIndex}
            onIndexChange={setPhotoIndex}
            onOpen={(i) => openLightbox(photosList, i)}
            sizes="(min-width: 896px) 896px, 100vw"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-secondary via-secondary/90 to-primary/40 flex items-center justify-center p-6 text-center">
            <span className="font-heading text-h1 text-white opacity-80">{cafe.name}</span>
          </div>
        )}

        {/* Scrim for the buttons. It must never catch taps: it used to sit over the photo and swallow the click that opens it. */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-secondary/60 via-transparent to-black/30" />

        {/* GTA 6 is out and this café has a console that runs it: same pill as on the café card. */}
        {!isLead && (cafe.tiers ?? []).some((t) => t.runsGta6) && <Gta6Sticker size="lg" />}

        {/* Top Controls */}
        <div className="absolute top-4 left-4 right-4 flex items-center justify-between z-10">
          <Link href="/">
            <button aria-label="Back to search" className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-secondary shadow-card hover:bg-surface transition-colors">
              <ChevronLeft className="h-5 w-5" />
            </button>
          </Link>

          <button
            onClick={() => setIsShareOpen(true)}
            aria-label="Share this café"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-secondary shadow-card hover:bg-surface transition-colors"
          >
            <Share2 className="h-4 w-4" />
          </button>
        </div>

        {photosList.length > 1 && (
          <span className="pointer-events-none absolute right-3 top-16 z-10 rounded-full bg-black/50 px-2.5 py-1 text-[11px] font-bold text-white tabular-nums backdrop-blur-sm">
            {(photoIndex % photosList.length) + 1} / {photosList.length}
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-6">
      {/* Title and the facts that decide "can I go?" on one line each —
          hours, area, directions — so the setups and prices below make the
          first screen instead of a grid of badges. */}
      <CafeDropBanner cafeId={cafe.id} />
      <div className="flex flex-col gap-1.5 -mt-2">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="font-heading text-h1 text-text-primary">{cafe.name}</h1>
          {/* A café that isn't on KHEL-O can't be reviewed here, so "New" would only look like a rating. */}
          {!isLead && <span className="flex flex-shrink-0 items-center gap-1 text-caption text-text-secondary">
            <Star className="h-3.5 w-3.5 fill-warning text-warning" />
            <span className="font-bold text-text-primary">
              {cafe.averageRating && cafe.averageRating > 0 ? cafe.averageRating.toFixed(1) : 'New'}
            </span>
            {cafe.totalReviews > 0 && <span>({cafe.totalReviews})</span>}
          </span>}
        </div>

        <div className="flex items-center justify-between gap-3 text-caption text-text-secondary">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          {/* Researched hours on a Booking-soon café are a guide, not a promise
              that a business we don't work with yet is open right now. */}
          {isLead && hoursKnown && (
            <span className="flex items-center gap-1 font-semibold">
              <Clock className="h-3.5 w-3.5" aria-hidden />
              Usually {hoursText(cafe.openingTime!, cafe.closingTime!)}
            </span>
          )}
          {!isLead && openStatusLabel && (
            <span className={`flex items-center gap-1.5 font-bold ${isOpenNow ? 'text-success' : 'text-text-secondary'}`}>
              <span className={`h-2 w-2 rounded-full ${isOpenNow ? 'bg-success' : 'bg-text-secondary/60'}`} />
              {openStatusLabel}
            </span>
          )}
          {distanceLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span>{distanceLabel} away</span>
            </>
          )}
          </div>
          {/* One compact button: the wider area (Gachibowli) with a map pin. Tapping opens Google Maps. */}
          <a
            href={mapsHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackAction('directions_click', { from: 'area_button' }, cafe.id)}
            aria-label={`${isLead && cafe.addressLine2 ? cafe.addressLine2 : area}: directions to ${cafe.name} in Google Maps`}
            className="inline-flex min-h-[36px] flex-none items-center gap-1.5 rounded-full border border-border bg-card px-3 text-caption font-bold text-text-primary shadow-card transition-colors hover:bg-surface"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#1a73e8" d="M12 2C7.86 2 4.5 5.36 4.5 9.5c0 5.25 6.44 11.34 7 11.86.28.26.72.26 1 0 .56-.52 7-6.61 7-11.86C19.5 5.36 16.14 2 12 2z" />
              <circle cx="12" cy="9.5" r="3.2" fill="#fff" />
            </svg>
            {isLead && cafe.addressLine2 ? cafe.addressLine2 : area}
          </a>
        </div>


        {amenityBadges.length > 0 && (
          <div className="grid gap-2 text-center text-[12px] font-semibold leading-tight text-text-secondary" style={{ gridTemplateColumns: `repeat(${amenityBadges.length}, minmax(0, 1fr))` }}>
            {amenityBadges.map(({ icon: AmenityIcon, label }) => (
              <span key={label} className="flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl border border-border bg-card px-1.5 py-2">
                <AmenityIcon className="h-4 w-4 text-primary" />
                {noBreakHyphens(label)}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* A KHEL-O event was played here: real photos, who won, and the way into the next one. */}
      {!isLead && <HostedHere cafeSlug={cafe.slug} />}

      {/* Lead café: say plainly why there's no booking, and give the two
          ways a player can help — vote (the sticky bar) or, better, a warm
          intro to the owner. */}
      {opensSoon && (
        <section className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-4" data-testid="opens-soon">
          <h2 className="font-heading text-h3 text-text-primary">Booking opens soon</h2>
          <p className="text-caption text-text-secondary">{cafe.name} has joined KHEL-O. Tap Notify me and we&rsquo;ll tell you the day you can book.</p>
        </section>
      )}
      {isLead && !opensSoon && (
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-heading text-h3 text-text-primary">Help get {cafe.name} on KHEL-O</h2>
            <p className="text-caption text-text-secondary">
              {votesLeft > 0
                ? `Every vote shows the owner that gamers want online booking here. ${votesLeft} more ${votesLeft === 1 ? 'vote' : 'votes'} and we go knock on their door 🚪`
                : `Goal hit 🎉 Next stop: the owner's door. Every extra vote makes the pitch stronger.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOwnerIntroOpen(true)}
            className="flex min-h-[52px] items-center justify-between gap-3 rounded-xl bg-surface px-3.5 py-2.5 text-left transition-colors hover:bg-border/60"
          >
            <span className="flex min-w-0 flex-col">
              <span className="text-body font-semibold text-text-primary">Know the owner? Introduce us 👀</span>
              <span className="text-caption text-text-secondary">A friendly intro gets it listed way faster</span>
            </span>
            <ChevronRight className="h-4 w-4 flex-shrink-0 text-text-secondary" aria-hidden />
          </button>
        </section>
      )}

      {/* Hardware Tiers Section — selectable here so "Book now" already
          knows which tier the user wants, instead of asking again on the
          booking page with an identical set of cards. Rows, not a grid of
          cards: a list scans in one pass regardless of how many tiers a
          café lists, where a 3-up grid starts wrapping awkwardly past three. */}
      {isLead && gamingTiers.length === 0 && activityTiers.length === 0 && (
        <section className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-4">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-heading text-h3 text-text-primary">Want to play here?</h2>
            <p className="text-caption text-text-secondary">
              We haven&apos;t confirmed {cafe.name}&apos;s setups yet. Tell us what you want to play and when, and we&apos;ll ask them.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openSlotSheet(null)}
            className="btn-depth inline-flex min-h-[48px] items-center justify-center rounded-2xl bg-primary px-6 py-3 font-heading text-btn font-semibold text-white"
          >
            Check a slot for me
          </button>
        </section>
      )}

      {(gamingTiers.length > 0 || activityTiers.length > 0) && (
      <section id="setups" className="flex flex-col gap-2.5 scroll-mt-16">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-heading text-h3 text-text-primary">
            {isLead ? 'What they’ve got' : gamingTiers.length > 0 ? 'Choose your setup' : 'Choose an activity'}
          </h2>
          <p className="text-caption text-text-secondary">
            {isLead
              ? cafe.leadRigsConfirmedAt
                ? `Confirmed with the café on ${new Date(cafe.leadRigsConfirmedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}. Tap one and we'll check if it's free.`
                : 'Approx prices from our research. Tap one and we’ll ask the café if it’s free.'
              : 'Price per hour. Tap one to pick your time.'}
          </p>
        </div>

        <>
            <div className="flex flex-col gap-2.5">
              {gamingTiers.map((tier) => {
                const isSelected = activeTier?.id === tier.id;
                const isPc = Boolean(tier.specs?.gpu);
                // Owner-created offers (Owner → Promotional Offers) apply
                // automatically at checkout — surfaced here so gamers see
                // the discount before they even open the booking wizard,
                // not just once they're on the price summary there.
                const promo = tier.activePromotion;
                const promoLive = promo?.isLiveNow !== false;
                // The struck-through hourly price is only honest for a percentage
                // offer that is open right now; any other offer shows as a chip.
                const hourly = hourlyOffer(tier.pricePerHour, promo);
                const discount = hourly?.pct ?? 0;
                const discountedPrice = hourly?.price ?? tier.pricePerHour;
                const coopRate = tier.coopEnabled ? tier.pricePerHour + Number(tier.coopExtraPlayerPrice ?? 0) : 0;
                const coopDeal = hourlyOffer(coopRate, tier.coopPromotion);
                const modelLabel = String(tier.specs?.console || tier.specs?.other || tier.model || 'Gaming Station');
                const modelRepeatsName = modelLabel.trim().toLowerCase() === (tier.name ?? '').trim().toLowerCase();
                return (
                  // Stretched-button card: one full-size select button sits
                  // under the content so the co-op ⓘ can be its own button
                  // (a button can't live inside another button).
                  <div
                    key={tier.id}
                    className={`relative flex items-center gap-3 p-3 rounded-2xl text-left border-2 bg-card ${
                      isLead ? 'border-border' : isSelected ? 'border-primary shadow-card transition-all active:scale-[0.99]' : 'border-border hover:bg-surface transition-all active:scale-[0.99]'
                    }`}
                  >
                    {/* A lead café takes no bookings: tapping a setup asks us to check that slot with the café. */}
                    {isLead && <button
                      type="button"
                      onClick={() => openSlotSheet({ id: tier.id, name: tier.name, pricePerHour: tier.pricePerHour })}
                      aria-label={`Check a slot on ${tier.name}`}
                      className="absolute inset-0 rounded-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />}
                    {!isLead && <button
                      type="button"
                      onClick={() => router.push(`/bookings/new?cafeId=${cafe.id}&tierId=${tier.id}${promoSuffix}`)}
                      aria-label={`Book ${tier.name}, ₹${shownPrice(discountedPrice)} per hour${tier.coopEnabled ? ', co-op available' : ''}`}
                      className="absolute inset-0 rounded-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />}
                    <div
                      className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl ${
                        isSelected && !isLead ? 'bg-accent/15 text-accent' : 'bg-surface text-text-secondary'
                      }`}
                    >
                      <PlatformIcon platform={isPc ? 'pc' : tier.platform} className="h-5 w-5" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <h3 className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-heading text-body-emphasis font-bold text-text-primary">
                        {tier.name}
                        {((!isLead && tier.runsGta6) || (isLead && cafe.leadRigsConfirmedAt && cafe.leadGames?.gta6 === 'yes' && tier.runsGta6)) && (
                          <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-extrabold leading-4 text-white">Plays GTA 6</span>
                        )}
                        {!isLead && !tier.runsGta6 && cafeAsksFirst(gta6Cfg, cafe.id) && (
                          <DemandNote label="How booking works here" text="Pick a time and we check it with the café. You pay only after they say yes." />
                        )}
                        {!isLead && (gta6Asks(gta6Cfg, cafe.id) || cafeAsksFirst(gta6Cfg, cafe.id)) && tier.runsGta6 && (
                          <DemandNote
                            key={`${tier.id}-${tier.id === gta6NoteTierId ? 'a' : 'b'}`}
                            autoOpen={tier.id === gta6NoteTierId}
                            label="Why this PS5 may be busy"
                            text="GTA 6 is in high demand, so this PS5 can be busy. Pick a time and we ask the café first. You pay only after they say yes."
                          />
                        )}
                        {isLead && cafe.leadRigsConfirmedAt && (
                          <span className="rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-bold leading-4 text-[#0b7a57]">Confirmed by phone</span>
                        )}
                      </h3>
                      {isPc ? (
                        <SetupSpecGrid items={pcSpecItems(tier)} />
                      ) : (
                        !modelRepeatsName &&
                        modelLabel !== 'Gaming Station' && (
                          <p className="text-caption font-semibold text-text-primary">{modelLabel}</p>
                        )
                      )}
                      {campaign.active && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {campaign.offers
                            // No setup on the offer = it works on any setup (challenge prizes).
                            .filter((o) => !o.applicableTierId || o.applicableTierId === tier.id)
                            .map((o) => (
                              <OfferChip key={o.id} label={offerLabelWithMode(o.label || 'Offer', o.playMode)} tone="soft" />
                            ))}
                        </div>
                      )}
                      {/* The offer as one quiet line, in the server's words: what it is,
                          who it's for, and when it runs. No pill, no repeated title. */}
                      {promo && (
                        <OfferLine
                          className="mt-0.5"
                          label={promo.label || 'Offer'}
                          playMode={promo.playMode}
                          when={promo.when}
                          live={promoLive}
                          urgency={offerUrgency({ slotsRemaining: promo.slotsRemaining, validUntil: promo.validUntil })}
                        />
                      )}
                      <SetupExtras
                        fps={tier.expectedFps ?? []}
                        photoCount={tier.photos?.length ?? 0}
                        onPhotos={() => {
                          setPhotoTierId(tier.id);
                          document.getElementById('setup-photos')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                      />
                      {/* Co-op on every co-op setup, so PS4 and PS5 read the same. */}
                      {tier.coopEnabled && tier.isRoom && (
                        // A private cabin: say what the price is made of, in the owner's two numbers.
                        <p className="mt-0.5 flex items-center gap-1 text-caption text-text-secondary">
                          <Users className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
                          <span>
                            Private cabin, up to {tier.coopMaxPlayers} PCs:{' '}
                            <span className="font-data font-semibold text-text-primary">
                              <span className="rupee-symbol">₹</span>{Math.max(0, shownPrice(tier.pricePerHour) - shownPrice(Number(tier.coopExtraPlayerPrice ?? 0)))}
                            </span>{' '}
                            cabin +{' '}
                            <span className="font-data font-semibold text-text-primary">
                              <span className="rupee-symbol">₹</span>{shownPrice(Number(tier.coopExtraPlayerPrice ?? 0))}
                            </span>{' '}
                            per PC, per hour
                          </span>
                        </p>
                      )}
                      {tier.coopEnabled && !tier.isRoom && (
                        <p className="mt-0.5 flex items-center gap-1 whitespace-nowrap text-caption text-text-secondary">
                          <Users className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
                          Co-op for {(tier.coopMaxPlayers ?? 2) > 2 ? `2–${tier.coopMaxPlayers}` : '2'}
                          <span className="font-data font-semibold text-text-primary">
                            <span className="rupee-symbol">₹</span>{shownPrice(coopDeal?.price ?? coopRate)}/hr
                          </span>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-shrink-0 flex-col items-end gap-0.5 self-start text-right">
                      {tier.isRoom && <span className="text-[11px] leading-none text-text-secondary">from</span>}
                      <div className={`whitespace-nowrap font-data text-body-emphasis font-bold ${discount > 0 ? 'text-accent' : 'text-text-primary'}`}>
                        <span className="rupee-symbol">₹</span>{shownPrice(discountedPrice)}
                        <span className="text-caption font-normal text-text-secondary">/hr</span>
                      </div>
                      {discount > 0 && (
                        <span className="text-caption leading-none text-text-tertiary line-through">
                          <span className="rupee-symbol">₹</span>{shownPrice(tier.pricePerHour)}
                        </span>
                      )}
                      {Object.entries(tier.gamePrices ?? {}).map(([k, g]) => (
                        <span key={k} className="whitespace-nowrap text-[11px] font-semibold text-text-primary">{g.name} <span className="rupee-symbol">₹</span>{shownPrice(g.hour)}/hr</span>
                      ))}
                      {isLead && <span className="whitespace-nowrap text-[11px] text-text-secondary">{cafe.leadRigsConfirmedAt ? 'café’s price' : '(approx)'}</span>}
                      {/* Only live news earns a line here: how many are free right now. */}
                      {liveData?.openNow && freeNowByTier.has(tier.id) && tier.totalSeats > 0 && (
                        <span className={`whitespace-nowrap text-[11px] font-semibold ${(freeNowByTier.get(tier.id) ?? 0) > 0 ? 'text-success' : 'text-warning'}`}>
                          {(freeNowByTier.get(tier.id) ?? 0) > 0 ? `${freeNowByTier.get(tier.id)} free now` : 'All in use now'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <ActivitiesSection embedded readOnly={isLead} showHeading={gamingTiers.length > 0} cafeId={cafe.id} activities={activityTiers} promoCode={campaign.code} campaignOffers={campaign.offers} />

            {!isLead && (
              <p className="flex items-center gap-1.5 text-caption text-text-secondary">
                <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0 text-success" />
                {cafeAsksFirst(gta6Cfg, cafe.id) ? 'We check with the café, then you pay' : 'Instant confirmation'} · Full refund if you cancel 2+ hrs before
              </p>
            )}

            <PcCompare tiers={gamingTiers} price={(t) => `₹${shownPrice(t.pricePerHour)}/hr${isLead ? ' (approx)' : ''}`} />
            <ConsoleCompare tiers={gamingTiers} price={(t) => `₹${shownPrice(t.pricePerHour)}/hr${isLead ? ' (approx)' : ''}`} />
          </>
      </section>
      )}
      </div>

      <div className="flex min-w-0 flex-col gap-6">
      {/* Prices by time of day, as the café states them (the booking itself uses the hourly price) */}
      {cafe.timePrices?.slots?.length && cafe.timePrices.types?.length ? (
        <section className="flex flex-col gap-2" aria-label="Prices by time of day">
          <h2 className="font-heading text-h2 text-text-primary">Prices by time</h2>
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full text-left text-body">
              <thead><tr className="border-b border-border text-caption text-text-secondary">
                <th className="p-3 font-semibold">&nbsp;</th>
                {cafe.timePrices.slots.map((sl, n) => <th key={n} className="whitespace-nowrap p-3 font-semibold">{formatTime(sl.start)}–{formatTime(sl.end)}</th>)}
              </tr></thead>
              <tbody>
                {cafe.timePrices.types.map((t) => (
                  <tr key={t.key} className="border-b border-border last:border-0">
                    <th className="p-3 font-semibold text-text-primary">{t.name}</th>
                    {cafe.timePrices!.slots!.map((_, n) => {
                      const r = t.rows.find((x) => x.slot === n);
                      return <td key={n} className="whitespace-nowrap p-3 font-data text-text-primary">{r?.weekday ? `₹${r.weekday}` : '—'}{cafe.timePrices!.weekendDifferent && r?.weekend ? <span className="block text-caption text-text-secondary">Sat–Sun ₹{r.weekend}</span> : null}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-caption text-text-secondary">As told by the café. Your booking shows the exact price before you pay.</p>
        </section>
      ) : null}

      {/* About */}
      {cafe.description && (
        <section className="flex flex-col gap-2">
          <h2 className="font-heading text-h2 text-text-primary">About this café</h2>
          <p className={`text-body text-text-secondary ${showFullDescription ? '' : 'line-clamp-3'}`}>
            {cafe.description}
          </p>
          {cafe.description.length > 160 && (
            <button
              type="button"
              onClick={() => setShowFullDescription((v) => !v)}
              className="self-start text-caption font-semibold text-primary-dark hover:underline"
            >
              {showFullDescription ? 'Read less' : 'Read more'}
            </button>
          )}
        </section>
      )}

      {/* Amenities: the first three already sit under the café name, so this list only
          appears when there are more to show (no repeated chips, no "nothing listed" filler). */}
      {(cafe.amenities?.length ?? 0) > amenityBadges.length && (
      <section className="flex flex-col gap-4">
        <h2 className="font-heading text-h2 text-text-primary">Amenities</h2>
        {cafe.amenities && (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {cafe.amenities.map((item) => {
              const { icon: AmenityIcon, label } = getAmenityDisplay(item);
              return (
                <div
                  key={item}
                  className="p-3.5 rounded-2xl bg-card border border-border/80 text-body font-medium text-text-primary flex items-center gap-2"
                >
                  <AmenityIcon className="h-4 w-4 text-primary flex-shrink-0" />
                  <span>{noBreakHyphens(label)}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* Games */}
      {gamingTiers.length > 0 && Boolean(cafe.supportedGames && Object.values(cafe.supportedGames).some((g) => g.length > 0)) && (
      <section id="games" className="flex flex-col gap-4 scroll-mt-16">
        <h2 className="font-heading text-h2 text-text-primary">Games available</h2>
        {cafe.supportedGames && Object.keys(cafe.supportedGames).length > 0 ? (
          <div className="flex flex-col gap-4">
            {Object.entries(cafe.supportedGames)
              .filter(([, games]) => games.length > 0)
              .map(([platform, games]) => (
                <div key={platform} className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-1.5 text-caption font-semibold text-text-secondary uppercase tracking-wide">
                    <PlatformIcon platform={platform} className="h-3.5 w-3.5 text-primary" />
                    {PLATFORMS.find((p) => p.value === platform)?.label || platform}
                  </h3>
                  <ScrollRow as="ul" label={`${PLATFORMS.find((p) => p.value === platform)?.label || platform} games`}>
                    {games.map((game) => (
                      <GamePoster key={game} game={game} platform={platform} />
                    ))}
                  </ScrollRow>
                </div>
              ))}
          </div>
        ) : (
          <p className="text-body text-text-secondary italic">No supported games listed by this café yet.</p>
        )}
      </section>
      )}

      {/* Menu */}
      {cafe.menuPhotos && cafe.menuPhotos.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="font-heading text-h2 text-text-primary">Menu</h2>
          <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
            {cafe.menuPhotos.map((photo, idx) => (
              <button
                key={photo + idx}
                type="button"
                onClick={() => openLightbox(cafe.menuPhotos!, idx)}
                className="relative flex-shrink-0 w-40 aspect-[3/4] overflow-hidden rounded-xl border border-border/80"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  {...optimizedImg(photo, '160px', { maxWidth: 384 })}
                  onError={fallBackToOriginal(photo)}
                  alt={`${cafe.name} menu ${idx + 1}`}
                  className="h-full w-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Photos */}
      {photosList.length > 0 && (
        <section id="photos" className="flex flex-col gap-4 scroll-mt-16">
          <h2 className="font-heading text-h2 text-text-primary">Photos</h2>
          <div className="grid grid-cols-4 gap-2">
            {photosList.slice(0, 3).map((photo, idx) => (
              <button
                key={photo + idx}
                type="button"
                onClick={() => openLightbox(photosList, idx)}
                className="relative aspect-square overflow-hidden rounded-xl bg-surface"
                style={photoBg(idx)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img {...optimizedImg(photo, '(min-width: 896px) 224px, 25vw', { maxWidth: 640 })} onError={fallBackToOriginal(photo)} alt={`${cafe.name} photo ${idx + 1}`} className="h-full w-full object-cover" loading="lazy" decoding="async" />
              </button>
            ))}
            {photosList.length > 3 && (
              <button
                type="button"
                onClick={() => openLightbox(photosList, 3)}
                className="relative aspect-square overflow-hidden rounded-xl bg-secondary/90 flex flex-col items-center justify-center gap-1 text-white"
              >
                <Images className="h-5 w-5" />
                <span className="text-caption font-bold">+{photosList.length - 3} More</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Photos by setup: what each kind of machine looks like, one tab per setup. */}
      <SetupPhotosSection tiers={cafe.tiers ?? []} selectedTierId={photoTierId} onOpen={openLightbox} />

      {/* Opening Hours & Interactive Google Map Row */}
      <section id="location" className={`scroll-mt-16 grid grid-cols-1 gap-4 ${isLead && !hoursKnown ? '' : 'md:grid-cols-2'}`}>
        {!(isLead && !hoursKnown) && (
        <div className="p-5 rounded-3xl bg-card border border-border/80 flex flex-col gap-2">
          <div className="flex items-center gap-2 font-heading text-h3 text-text-primary">
            <Clock className="h-5 w-5 text-accent" />
            <span>{isLead ? 'Usual hours' : 'Opening hours'}</span>
          </div>
          <p className="text-body text-text-secondary mt-1">
            {cafe.openingTime && cafe.closingTime
              ? `${isOpen24h(cafe.openingTime, cafe.closingTime) ? 'Open 24 hours, every day' : `Daily: ${hoursText(cafe.openingTime, cafe.closingTime, ' - ')}`}${isLead ? ' (approx)' : ''}`
              : 'Hours not listed by this café yet.'}
          </p>
        </div>
        )}

        <div className="p-5 rounded-3xl bg-card border border-border/80 flex flex-col justify-between gap-4">
          <div className="flex items-center gap-2 font-heading text-h3 text-text-primary">
            <Navigation className="h-5 w-5 text-primary" />
            <span>Location</span>
          </div>

          <GoogleLocationDisplay
            addressLine1={cafe.addressLine1}
            city={cafe.city}
            googleMapsUrl={mapsHref}
          />
        </div>
      </section>
      </div>

      {/* Reviews — id+scroll-mt so a QR code / direct link can jump straight
          here (#reviews), same pattern as heroRef's scroll-mt-4 above. */}
      {/* A café that isn't bookable yet has had no sessions, so nothing to review. */}
      {!isLead && (
      <section id="reviews" className="flex flex-col gap-4 scroll-mt-16 lg:col-span-2">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-heading text-h2 text-text-primary">Reviews</h2>
          {cafe.totalReviews > 0 && (
            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="font-heading text-h3 font-bold text-text-primary flex items-center gap-1">
                <Star className="h-4 w-4 fill-warning text-warning" />
                {cafe.averageRating.toFixed(1)}
              </span>
              <span className="text-caption text-text-secondary">({cafe.totalReviews} reviews)</span>
            </div>
          )}
        </div>

        {fetchedReviews.length > 0 && (
          <div className="flex flex-col gap-1.5 p-4 rounded-2xl bg-card border border-border/80">
            {ratingCounts.map(({ star, count }) => (
              <div key={star} className="flex items-center gap-2">
                <span className="w-3 text-caption font-semibold text-text-secondary">{star}</span>
                <Star className="h-3 w-3 fill-warning text-warning flex-shrink-0" />
                <div className="flex-1 h-1.5 rounded-full bg-surface overflow-hidden">
                  <div
                    className="h-full rounded-full bg-warning"
                    style={{ width: `${(count / maxRatingCount) * 100}%` }}
                  />
                </div>
                <span className="w-6 text-right text-caption text-text-secondary">{count}</span>
              </div>
            ))}
          </div>
        )}

        {/* List Reviews */}
        {fetchedReviews.length > 0 ? (
          fetchedReviews.map((rev) => {
            const isMine = rev.id === myReview?.id;
            if (isMine && editingReview) {
              return (
                <div key={rev.id} id="write-review" className="p-4 rounded-2xl bg-card border-2 border-primary flex flex-col gap-3 scroll-mt-4">
                  <span className="font-heading text-body font-bold text-text-primary">Edit your review</span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setEditRating(star)}
                        aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                        aria-pressed={star <= editRating}
                        className="p-1"
                      >
                        <Star className={`h-6 w-6 ${star <= editRating ? 'fill-warning text-warning' : 'text-text-secondary/40'}`} />
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={editComment}
                    onChange={(e) => setEditComment(e.target.value)}
                    className="w-full rounded-xl bg-surface border border-border p-3 text-body text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/40 min-h-[80px]"
                  />
                  {reviewError && <p className="text-caption text-error">{reviewError}</p>}
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => { setEditingReview(false); setReviewError(null); }}>
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={isSavingEdit}
                      onClick={async () => {
                        setIsSavingEdit(true);
                        setReviewError(null);
                        try {
                          await editReview(rev.id, { rating: editRating, comment: editComment });
                          setEditingReview(false);
                          refetchReviews();
                          refetch();
                        } catch (err: unknown) {
                          setReviewError((err as Error)?.message || "Couldn't save your changes.");
                        } finally {
                          setIsSavingEdit(false);
                        }
                      }}
                    >
                      Save changes
                    </Button>
                  </div>
                </div>
              );
            }
            return (
              <div key={rev.id} id={isMine ? 'write-review' : undefined} className="p-4 rounded-2xl bg-card border border-border/80 flex flex-col gap-1.5 scroll-mt-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-col">
                    <span className="font-heading text-body font-bold text-text-primary">
                      {isMine ? 'You' : rev.gamerName || 'A gamer'}
                    </span>
                    <span className="text-[11px] text-text-secondary">
                      {reviewDate(rev.createdAt)}
                      {rev.editedAt && (
                        <span title={`Edited ${reviewDate(rev.editedAt)}`} className="ml-1.5 rounded-full bg-surface px-1.5 py-0.5 font-semibold">
                          Edited
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center text-warning flex-shrink-0">
                    <Star className="h-4 w-4 fill-warning" />
                    <span className="text-caption font-bold ml-1">{rev.rating}.0</span>
                  </div>
                </div>
                {rev.comment && <p className="text-caption text-text-secondary">{rev.comment}</p>}
                {rev.photos && rev.photos.length > 0 && <ReviewPhotos photos={rev.photos} alt={`${cafe.name}, photo from ${rev.gamerName || 'a gamer'}`} />}
                {rev.ownerReply && (
                  <div className="mt-1 rounded-xl bg-surface px-3 py-2">
                    <span className="text-[11px] font-bold text-text-primary">Reply from {cafe.name}</span>
                    <p className="text-caption text-text-secondary">{rev.ownerReply}</p>
                  </div>
                )}
                {isMine && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditRating(rev.rating);
                      setEditComment(rev.comment ?? '');
                      setReviewError(null);
                      setEditingReview(true);
                    }}
                    className="self-start min-h-[36px] text-caption font-semibold text-primary-dark hover:underline"
                  >
                    Edit your review
                  </button>
                )}
              </div>
            );
          })
        ) : null}

        {/* Submit Review Card (after the reviews: proof first, then the ask) — #write-review is where the café's review QR
            code lands. Hidden once this visitor has reviewed (they edit
            their review in the list instead). */}
        {!myReview && (
        <div id="write-review" className="p-5 rounded-2xl bg-card border border-border/80 flex flex-col gap-3 scroll-mt-4">
          <div>
            <h3 className="font-heading text-body font-bold text-text-primary">
              {fetchedReviews.length > 0 ? 'Played here? Rate it' : `Be the first to review ${cafe.name}`}
            </h3>
            {fetchedReviews.length === 0 && (
              <p className="mt-0.5 text-caption text-text-secondary">No reviews yet. If you have played here, tap the stars.</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => setNewRating(star)}
                aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                aria-pressed={star <= newRating}
                className="p-1 text-warning transition-transform hover:scale-110"
              >
                <Star className={`h-6 w-6 ${star <= newRating ? 'fill-warning text-warning' : 'text-text-secondary/40'}`} />
              </button>
            ))}
          </div>

          {reviewError && (
            <p className="text-caption text-rose-500 font-medium">{reviewError}</p>
          )}

          <textarea
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            placeholder="Share your experience (ping, seats, setup cleanliness, food)..."
            className="w-full rounded-xl bg-surface border border-border p-3 text-body text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/40 min-h-[80px]"
          />
          <Button
            variant="primary"
            size="md"
            className="self-end"
            disabled={isSubmittingReview}
              onClick={async () => {
                if (!newComment.trim()) return;
                setReviewError(null);

                if (!isAuthenticated) {
                  setShowLoginPrompt(true);
                  return;
                }

                const completedBooking = userBookingsData?.items?.find(
                  (b) => b.cafeId === cafeId && (b.status === 'completed' || b.status === 'checked_in' || b.status === 'confirmed')
                );

                if (!completedBooking && reviewsRequireBooking) {
                  setReviewError('You can review this café after you play here through KHEL-O.');
                  return;
                }

                setIsSubmittingReview(true);
                try {
                  await createReview(
                    completedBooking
                      ? { bookingId: completedBooking.id, rating: newRating, comment: newComment }
                      : { cafeId, rating: newRating, comment: newComment }
                  );
                  setNewComment('');
                  setSubmittedReview(true);
                  refetchReviews();
                  refetch();
                } catch (err: any) {
                  setReviewError(err?.message || 'Failed to submit review.');
                } finally {
                  setIsSubmittingReview(false);
                }
              }}
          >
            {isSubmittingReview ? 'Submitting...' : submittedReview ? 'Review Posted ✓' : 'Submit Review'}
          </Button>
        </div>
        )}

        {/* Share the café's review page: one tap puts the link into a WhatsApp chat or group. */}
        <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
          <p className="font-heading text-body-emphasis font-bold text-text-primary">Been here? Get your friends&apos; feedback too</p>
          <p className="text-caption text-text-secondary">Share this link and they can rate {cafe.name} in a few taps.</p>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`How was ${cafe.name}? Rate it in a few taps: ${reviewPageLink(typeof window !== 'undefined' ? window.location.origin : 'https://khel-o.com', cafe.slug || cafe.id)}`)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackAction('review_share_tap', { from: 'cafe_page' }, cafe.id)}
            className="btn-depth inline-flex min-h-[48px] items-center justify-center gap-2 self-start rounded-xl bg-[#25D366] px-5 font-bold text-[#06210F]"
          >
            <MessageCircle className="h-5 w-5" aria-hidden /> Share on WhatsApp
          </a>
        </div>
      </section>
      )}

      <CafeSectionNav sections={sectionLinks} />

      {isLead && (
        <NotifyMeSheet
          isOpen={notifyOpen}
          step={notifyStep}
          onStepChange={setNotifyStep}
          onClose={() => setNotifyOpen(false)}
          cafeId={cafeId}
          cafeName={cafe.name}
          isAuthenticated={isAuthenticated}
          unlocked={unlockedBadge}
          votes={waitingCount}
          goal={waitlistGoal}
          opensSoon={opensSoon}
          onJoin={joinFromSheet}
          onShare={handleShareWaitlist}
          shareCopied={shareCopied}
          onKnowOwner={() => {
            setNotifyOpen(false);
            setOwnerIntroOpen(true);
          }}
        />
      )}
      {isLead && (
        <LeadSlotSheet
          isOpen={slotOpen}
          onClose={() => setSlotOpen(false)}
          cafeId={cafeId}
          cafeName={cafe.name}
          tier={slotTier}
          opensAt={cafe.openingTime}
          closesAt={cafe.closingTime}
          defaultPhone={user?.phoneNumber ?? null}
          games={
            cafe.leadRigsConfirmedAt && cafe.leadGames
              ? [
                  ...(cafe.leadGames.valorant === 'yes' ? ['Valorant'] : []),
                  ...(cafe.leadGames.gta6 === 'yes' ? ['GTA 6'] : []),
                  ...(cafe.leadGames.gta5 === 'yes' ? ['GTA 5'] : []),
                ]
              : []
          }
        />
      )}
      {isLead && (
        <BottomSheet isOpen={ownerIntroOpen} onClose={() => setOwnerIntroOpen(false)}>
          <OwnerIntroForm cafeId={cafeId} cafeName={cafe.name} onDone={() => setOwnerIntroOpen(false)} />
        </BottomSheet>
      )}

      {/* Sticky Bottom Action Bar — offset must include the safe-area inset too,
          not just the nav bar's base height, or the home-indicator padding on
          notched iPhones still overlaps this bar's bottom edge. */}
      <div className="action-bar-fixed fixed bottom-[calc(var(--bottom-nav-height)_+_env(safe-area-inset-bottom))] md:bottom-0 left-0 right-0 z-overlay bg-card border-t border-border p-4 shadow-overlay">
        {isLead ? (
          /* Lead listing: KHEL-O listed this café from research and the venue
             has not agreed to take bookings yet, so there is no price to show
             and nothing to book. Deliberately no directions or call button —
             those route the visitor straight past KHEL-O to the venue. */
          <div className="max-w-6xl mx-auto flex flex-col gap-2">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <span className="text-overline text-text-secondary">{opensSoon ? 'Booking opens soon' : joined ? 'You voted 🫶' : 'Not on KHEL-O yet'}</span>
                <p className="text-caption text-text-secondary">
                  {joined && !opensSoon ? 'Now get the squad to vote too' : 'We call the café and tell you if there’s a seat'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openSlotSheet(null)}
                className="btn-depth inline-flex min-h-[48px] flex-shrink-0 items-center justify-center rounded-2xl bg-primary px-5 py-3.5 font-heading text-btn font-semibold text-white shadow-float"
              >
                Check a slot
              </button>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-caption font-semibold text-text-primary">{opensSoon ? (joined ? 'We’ll tell you the day it opens' : 'Know the day booking opens') : joined ? 'Voted for ' + cafe.name : 'Or just vote to get it listed'}</span>
              <button
                onClick={handleNotifyMe}
                disabled={isJoining}
                aria-label={opensSoon ? (joined ? 'Notify me is on. Tap to turn it off' : `Notify me when ${cafe.name} opens for booking`) : joined ? 'Voted. Tap to remove your vote' : `Vote for ${cafe.name}`}
                className="btn-depth-soft inline-flex min-h-[44px] flex-shrink-0 items-center justify-center rounded-2xl border border-border bg-surface px-5 py-2.5 font-heading text-btn font-semibold text-text-primary transition-colors disabled:opacity-60"
              >
                {opensSoon ? (joined ? 'On ✓' : 'Notify me') : joined ? 'Voted ✓' : 'Vote'}
              </button>
            </div>

            {!joined && !opensSoon && (
              <div className="flex items-center gap-2.5 rounded-xl bg-surface px-2.5 py-1.5">
                <HelperEmblem badge="day_one" size={26} />
                <span className="text-caption font-semibold text-text-primary">Vote and unlock Early Voter</span>
                <span className="ml-auto font-data text-caption font-bold text-primary-dark">+{HELPER_BADGE_COPY.day_one.xp} XP</span>
              </div>
            )}

            {!opensSoon && <div className="flex flex-col gap-1.5 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-caption font-semibold text-text-primary">
                  {waitingCount > 0 ? (
                    <>
                      {votesLeft > 0 ? `${waitingCount}/${waitlistGoal} votes` : `${waitingCount} votes`}
                      <span className="font-normal text-text-secondary">
                        {votesLeft > 0 ? ` · ${votesLeft} more to go` : ` · goal of ${waitlistGoal} smashed 🎉`}
                      </span>
                    </>
                  ) : (
                    <span className="font-normal text-text-secondary">Be the first to vote 👑</span>
                  )}
                </span>
                {joined && (
                  <button
                    onClick={handleShareWaitlist}
                    className="min-h-[32px] flex-shrink-0 text-caption font-semibold text-primary-dark hover:underline"
                  >
                    {shareCopied ? 'Link copied ✓' : 'Rally the squad'}
                  </button>
                )}
              </div>
              {overGoalLine(waitingCount, waitlistGoal) && (
                <p className="text-caption font-semibold text-primary-dark">{overGoalLine(waitingCount, waitlistGoal)}</p>
              )}
              <div className="h-1.5 w-full rounded-full bg-surface overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.round((waitingCount / waitlistGoal) * 100))}%` }}
                />
              </div>
            </div>}
          </div>
        ) : (
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <div className="min-w-0">

            <div className="font-data text-price-lg font-bold text-text-primary">
              {/* Same rule as the setup card above, so the bar never contradicts the card the visitor tapped. */}
              {barPrice != null && activeTier && barPrice < activeTier.pricePerHour && (
                <span className="mr-1.5 text-caption font-normal text-text-secondary line-through">₹{shownPrice(activeTier.pricePerHour)}</span>
              )}
              <span className="rupee-symbol">₹</span>{shownPrice(barPrice ?? activeTier?.pricePerHour ?? minPrice)}<span className="text-caption font-normal text-text-secondary">/hr</span>
            </div>
            {/* Flag the fee before checkout so the total never surprises
                anyone, but as an amount-at-checkout, not a percentage — "4%"
                reads as money lost; the exact rupee figure is on checkout. */}
            <span className="block truncate text-caption text-text-secondary">
              {firstBookingOfferLive() && !isLead
                ? 'No fee on your first booking'
                : `${activeTier ? activeTier.name : 'Starting from'} · + platform fee`}
            </span>
          </div>

          {/* A <button> nested inside this Link (the previous markup) is
              interactive-content-in-interactive-content — invalid HTML that
              iOS Safari resolves by requiring a second tap to actually
              navigate, even though Chrome/Android tolerate it fine. Styling
              the Link itself as the button avoids the nesting entirely. */}
          <Link
            href={`/bookings/new?cafeId=${cafe.id}${activeTier ? `&tierId=${activeTier.id}` : ''}${promoSuffix}`}
            className="btn-depth inline-flex flex-shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-primary px-6 py-3.5 font-heading text-btn font-semibold text-white shadow-float hover:bg-primary-dark transition-colors"
          >
            Pick a time
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        )}
      </div>

      <ShareModal
        isOpen={isShareOpen}
        onClose={() => setIsShareOpen(false)}
        heading="Share this café"
        message={`Check out ${cafe.name} on KHEL-O. Book a seat online:`}
        path={cafePath(cafe)}
        context="cafe"
        cafeId={cafe.id}
        campaign={cafe.slug ?? cafe.id}
      />

      <LoginRequiredDialog
        isOpen={showLoginPrompt}
        onCancel={() => setShowLoginPrompt(false)}
        onLogin={() => {
          router.push(`/login?redirect=${encodeURIComponent(pathname)}`);
        }}
        title="Login required"
        description="Please log in to leave a review for this café."
      />

      {lightbox.open && (
        <PhotoViewer
          images={lightbox.images}
          index={lightbox.index}
          onIndex={(i) => setLightbox((prev) => ({ ...prev, index: i }))}
          onClose={closeLightbox}
          label={cafe.name}
        />
      )}
    </div>
  );
}
