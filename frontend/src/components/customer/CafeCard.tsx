'use client';

import { restOffScreen } from '@/lib/offScreen';
import { venueArea } from '@/lib/venueKind';
import { Gta6Sticker } from '@/components/gta6/Gta6Sticker';
import Link from 'next/link';
import { useState } from 'react';
import { optimizedImg } from '@/lib/imageUrl';
import { MapPin, Star, Zap, ArrowRight, Users, Clock, ThumbsUp } from 'lucide-react';
import { Card, CardImage, PriceDisplay } from '@/components/ui';
import { useLocationStore } from '@/store/locationStore';
import { usePageLoaded } from '@/hooks/usePageLoaded';
import { calculateDistance, formatDistance, isCafeOpenNow, isOpen24h, formatTime, titleCaseCity, customerPrice } from '@/lib/format';
import { hasConsoleTier, hasPcTier } from '@/lib/platformTags';
import { PlatformIcon } from '@/components/icons/PlatformIcons';
import type { Platform } from '@/constants/platforms';
import type { CafeListItem } from '@/types';
import { cafePath } from '@/lib/api/cafes';
import { OfferChip } from '@/components/customer/OfferChip';
import { offerUrgency } from '@/lib/offers';

// Short labels for the card's one-line platform summary. 'other' is
// deliberately excluded — it isn't a specific claim worth surfacing here.
const PLATFORM_SHORT_LABELS: Partial<Record<Platform, string>> = {
  pc: 'PC',
  playstation: 'PS5',
  xbox: 'Xbox',
  nintendo: 'Switch',
};

// Fixed order so a café offering PS5 + PC always renders PC first — a
// stable badge order reads as "the café's lineup", not a shuffled list.
const PLATFORM_ORDER: Platform[] = ['pc', 'playstation', 'xbox', 'nintendo'];

function getConfirmedPlatforms(cafe: CafeListItem): Platform[] {
  if (!cafe.platforms || cafe.platforms.length === 0) return [];
  const present = new Set(cafe.platforms as Platform[]);
  return PLATFORM_ORDER.filter((p) => present.has(p));
}

function getPlatformSummary(cafe: CafeListItem): string | null {
  const confirmed = getConfirmedPlatforms(cafe);
  if (confirmed.length > 0) {
    const labels = confirmed.map((p) => PLATFORM_SHORT_LABELS[p]).filter((l): l is string => Boolean(l));
    if (labels.length > 0) return [...labels, ...(cafe.activityKinds ?? [])].join(' · ');
  }
  const parts: string[] = [];
  // Not yet migrated to confirmed per-tier platforms — fall back to the
  // tier-name heuristic, but only when there ARE tiers: with none, the
  // heuristic's "assume PC" default labelled a billiards hall "PC".
  if (cafe.tierNames.length > 0) {
    if (hasPcTier(cafe.tierNames, cafe.platforms, cafe.platformsComplete)) parts.push('PC');
    if (hasConsoleTier(cafe.tierNames, cafe.platforms, cafe.platformsComplete)) parts.push('Console');
  }
  (cafe.activityKinds ?? []).forEach((k) => parts.push(k));
  return parts.length > 0 ? parts.join(' · ') : null;
}

interface CafeCardProps {
  cafe: CafeListItem;
  isFeatured?: boolean;
  /** The first card on the page: its photo is the page's largest paint, so
   *  the browser should fetch it before anything else. */
  priority?: boolean;
}

export function CafeCard({ cafe, isFeatured = false, priority = false }: CafeCardProps) {
  const { userLat, userLng } = useLocationStore();
  const pageLoaded = usePageLoaded();
  const distanceLabel =
    userLat != null && userLng != null && cafe.latitude != null && cafe.longitude != null
      ? formatDistance(calculateDistance(userLat, userLng, cafe.latitude, cafe.longitude))
      : null;

  // Real photos only — a café with none gets the branded gradient fallback
  // below, never a stock photo of an unrelated venue standing in as "its" photo.
  // The owner picks which one shows here by ordering their photos in
  // Café Settings — that first photo is the cover, and only it ever
  // renders. No rotation, no swipe: the card shows one deliberate photo,
  // not whichever one a timer landed on.
  const coverPhoto = cafe.photos && cafe.photos.length > 0 ? cafe.photos[0] : null;
  // A tall photo in a wide card used to be cropped to a zoomed sliver. Unless the owner chose "fill", a tall cover
  // (known from the server, or found out when it loads) is shown whole over a soft blur of itself.
  const [loadedTall, setLoadedTall] = useState(false);
  const showWhole = coverPhoto?.fit === 'whole' || (coverPhoto?.fit !== 'fill' && (coverPhoto?.orient === 'v' || loadedTall));

  const isLead = cafe.isLeadListing === true;
  // The one real, non-fabricated signal that makes a café "the launch café":
  // it is actually bookable on KHEL-O today, not just researched/listed.
  // `isFeatured` stays as a manual override for later (e.g. promoting a
  // second launch city) but the default is earned by real bookability.
  const isLive = isFeatured || !isLead;
  const waitingCount = cafe.waitlistCount ?? 0;
  const waitlistGoal = cafe.waitlistGoal && cafe.waitlistGoal > 0 ? cafe.waitlistGoal : 30;
  // "5 waiting" is worth showing; "1 waiting" does the opposite of what the
  // count is for, so it stays hidden below the threshold.
  const showWaiting = waitingCount >= 5;

  // Hours we never confirmed. isCafeOpenNow returns true when either end is
  // missing, so without this guard a café with no hours on file asserts
  // "Open now" — a claim about a real business's trading hours that nothing
  // backs. Most researched cafés are in exactly this state, and it outlives
  // the lead-listing phase: once claimed, isLead goes false while hours can
  // still be unset. No badge is the honest answer.
  const hoursKnown = Boolean(cafe.openingTime && cafe.closingTime);

  const isOpenNow = !isLead && hoursKnown && isCafeOpenNow(cafe.openingTime, cafe.closingTime);
  // A lead listing says nothing about the venue being open — these are real
  // businesses already trading, and we only know our own onboarding state.
  // What is coming soon is booking on KHEL-O, not the café.
  const statusLabel = isLead
    ? (cafe.bookingOpensSoon ? 'Booking opens soon' : 'Booking soon')
    : !hoursKnown
      ? null
      : isOpenNow
        ? (isOpen24h(cafe.openingTime, cafe.closingTime) ? 'Open 24 hours' : 'Open now')
        : cafe.openingTime
          ? `Opens ${formatTime(cafe.openingTime)}`
          : 'Closed';
  const showFreeNow = isLive && !isLead && cafe.freeNow != null && cafe.freeNow > 0;
  // The neighbourhood people choose by ("Bowenpally, Hyderabad"); the state
  // only when no locality is on file.
  const locality = venueArea(cafe.addressLine2);
  const area = locality ? `${locality}, ${titleCaseCity(cafe.city)}` : `${titleCaseCity(cafe.city)}, ${cafe.state}`;
  const platformSummary = getPlatformSummary(cafe);
  const confirmedPlatforms = getConfirmedPlatforms(cafe);

  const handleOpenMap = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const query = encodeURIComponent(`${cafe.name}, ${cafe.city}, ${cafe.state}`);
    window.open(`https://www.google.com/maps/search/?api=1&query=${query}`, '_blank');
  };

  return (
    <div ref={restOffScreen} className="relative h-full">
      {/* Live sweep — a slow conic-gradient rotation peeking out from behind
          the card's rounded edge, not a glow layered on top of the content.
          Kept off the box-shadow/ring entirely so it never dims text
          contrast inside the card. prefers-reduced-motion freezes the
          rotation globally (globals.css), it doesn't need its own guard. */}
      {/* The spinning layer is much bigger than the card and is clipped to
          the card's outline. Rotating a card-sized box directly made it poke
          past the screen edge mid-turn (a tall card turned sideways is wider
          than a phone), so the page kept widening and iOS kept re-zooming. */}
      {isLive && (
        <div
          aria-hidden="true"
          className="absolute -inset-[3px] overflow-hidden rounded-3xl pointer-events-none"
        >
          <div
            className="absolute -inset-full opacity-80 blur-[4px] animate-live-sweep"
            style={{
              background:
                'conic-gradient(from 0deg, #E54D4200 0%, #E54D4299 20%, #E54D4200 40%)',
            }}
          />
        </div>
      )}

      <Link href={cafePath(cafe)} prefetch={pageLoaded ? undefined : false} className="press relative block h-full group">
      <Card
        interactive
        elevation="resting"
        className={`h-full flex flex-col overflow-hidden border ${
          isLive
            ? 'border-primary/40 ring-2 ring-primary/30 shadow-card bg-gradient-to-b from-card via-card to-primary/5'
            : 'border-border/80 bg-card'
        }`}
      >
        {/* Photo Header — kept compact on purpose: it identifies the café at
            a glance, it does not carry the decision. But not so short that
            object-cover has to crop real photos down to a sliver — a 3:1
            banner ratio on a normal landscape photo pushes the actual
            subject to one edge and leaves bare background filling the rest
            of the frame, which is what "wrapped around the pic" looked like.
            16:9 gives cover enough room to keep the subject centered; max-h
            trims it further for density but deliberately stops short of
            drifting back toward that same ~3:1 crop on a full-width mobile
            card (~358px wide, so max-h-32's 128px still keeps it under 2.8:1).
            flex-shrink-0 works around a WebKit bug where a flex child sizing
            itself via aspect-ratio plus a max-height cap can render a few px
            short of its box at certain widths (seen on iPhone Pro Max's
            screen width; Chrome/Android unaffected). w-full is load-bearing
            for the same reason at a larger scale: without an explicit width,
            mobile Safari solves the aspect-ratio from the clamped max-height
            instead of stretching to the flex parent's width, leaving a wide
            blank strip beside the photo in production. */}
        <CardImage
          aspectClass="aspect-[5/2] sm:aspect-[16/9]"
          className="relative w-full flex-shrink-0"
          // The photo's own main colour while it loads (from the API), so
          // the card is coloured from the first frame instead of grey.
          style={coverPhoto?.color ? { backgroundColor: coverPhoto.color } : undefined}
        >
          {coverPhoto ? (
            // The other photos wait until the page has loaded: Chrome fetches
            // lazy images up to ~1250px below the screen, so cards 2–7 still
            // downloaded alongside the first photo. The card shows the photo's
            // own colour until then.
            (priority || pageLoaded) && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <>
              {showWhole && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  {...optimizedImg(coverPhoto.url, '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw', { maxWidth: 256 })}
                  alt=""
                  aria-hidden
                  className="absolute inset-0 block h-full w-full scale-125 object-cover opacity-70 blur-2xl"
                  loading="lazy"
                  decoding="async"
                />
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                {...optimizedImg(coverPhoto.url, '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw', { maxWidth: 828 })}
                alt={cafe.name}
                onLoad={(e) => {
                  const im = e.currentTarget;
                  if (im.naturalHeight > im.naturalWidth * 1.1) setLoadedTall(true);
                }}
                className={`relative block h-full w-full ${showWhole ? 'object-contain' : 'object-cover'} object-center transition-transform duration-700 [@media(hover:hover)]:group-hover:scale-105`}
                loading={priority ? 'eager' : 'lazy'}
                fetchPriority={priority ? 'high' : undefined}
                decoding="async"
                onError={(e) => {
                  // Optimizer unavailable: retry the original once before
                  // giving up and showing the name placeholder.
                  const img = e.currentTarget;
                  if (img.src.includes('/_next/image') && coverPhoto) {
                    img.srcset = '';
                    img.src = coverPhoto.url;
                    return;
                  }
                  img.style.display = 'none';
                }}
              />
              </>
            )
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-secondary via-secondary/90 to-primary/40 flex items-center justify-center p-3 text-center">
              <span className="font-heading text-caption font-bold text-white opacity-80 line-clamp-2">{cafe.name}</span>
            </div>
          )}


          {/* The lowest hourly price, on the photo itself: it is the first thing people compare. Same number as the
              price line below (a live offer lowers it); a "Booking soon" listing shows the café's own price. */}
          {cafe.startingPrice ? (
            <span className={`pointer-events-none absolute bottom-0 z-10 inline-flex items-baseline gap-1 bg-black/75 py-1 text-white ${cafe.hasGta6 && !isLead ? "right-0 rounded-tl-xl pl-3 pr-2.5" : "left-0 rounded-tr-xl pl-2.5 pr-3"}`}>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-white/80">Starts at</span>
              <span className="font-data text-body font-extrabold tabular-nums">
                <span className="rupee-symbol">₹</span>
                {isLead
                  ? cafe.startingPrice
                  : customerPrice(cafe.bestOffer?.fromPrice != null && cafe.bestOffer.fromPrice < cafe.startingPrice ? cafe.bestOffer.fromPrice : cafe.startingPrice)}
              </span>
              <span className="text-[11px] font-semibold text-white/80">/hr</span>
            </span>
          ) : null}

          {/* Overlay Badges — small status pills, not a full-width bar: the
              image identifies the café, it shouldn't carry a headline. */}
          <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between pointer-events-none z-10">
            {/* A real count from the same source as the café page's "3 free
                now", not a generic LIVE badge. Nothing when closed or full. */}
            {showFreeNow ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-secondary/95 px-2 py-0.5 text-[11px] font-bold text-white shadow-card tabular-nums">
                <span className="h-1.5 w-1.5 rounded-full bg-success animate-live-dot" />
                {cafe.freeNow} free now
              </span>
            ) : (
              <span />
            )}

            {statusLabel && !(showFreeNow && isOpenNow) && (
              /* Booking-soon sits top-left in a quiet dark pill: red on this
                 card is kept for the Vote action, as it is for Book Now.
                 Tinted, not blurred glass: a blur on every card in a
                 scrolling list costs budget phones frames for a difference
                 nobody sees at this size. (The closed pill used to be the
                 blur alone: its old bg-text-tertiary class is not a theme
                 colour, so it drew nothing.) */
              <span
                className={`inline-flex items-center gap-1 rounded-full text-white ${
                  isLead
                    ? 'order-first bg-secondary/90 pl-1.5 pr-2 py-0.5 text-[11px] font-bold tracking-wide'
                    : `px-2 py-0.5 text-[11px] font-bold ${isOpenNow ? 'bg-secondary/90' : 'bg-black/55'}`
                }`}
              >
                {isLead && <Clock className="h-3 w-3" aria-hidden="true" />}
                {statusLabel}
              </span>
            )}
          </div>

          {/* GTA 6 is out: this café has a setup that runs it. A ribbon around the bottom-left corner, clear of the status pills. */}
          {cafe.hasGta6 && !isLead && <Gta6Sticker />}
        </CardImage>

        {/* Card Body — one scan-line per fact, so two cards can be compared
            at a glance without opening either one. Location and price share
            a row (was two) since neither needs its own line to read — that's
            where the compaction comes from, not from dropping the platform
            tag or shrinking the photo further. */}
        <div className="flex flex-1 flex-col justify-center gap-1 px-3 py-2.5">
          <h3 className="font-heading text-h3 text-text-primary group-hover:text-primary transition-colors line-clamp-2 leading-tight">
            {cafe.name}
          </h3>

          {isLead ? (
            /* A lead listing has no reviews, usually no tiers and no agreed
               price, so the rating and price rows below would be three lines
               of nothing. What it does have is a location and — once enough
               people ask — a real count of them. */
            <>
              {/* The neighbourhood is what people choose by; every lead card
                  saying "Hyderabad, Telangana" told them nothing. */}
              <div className="flex items-center gap-1 text-caption text-text-secondary min-w-0">
                <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-primary" />
                <span className="truncate">
                  {area}
                </span>
              </div>

              {/* Only what our research actually found; no row when we have nothing.
                  Prices here come from research, so they always say approx. */}
              {(platformSummary || cafe.startingPrice) && (
                <div className="flex items-center gap-1.5 text-caption text-text-secondary min-w-0">
                  {confirmedPlatforms.length > 0 && (
                    <span className="flex items-center gap-1 flex-shrink-0" aria-hidden="true">
                      {confirmedPlatforms.map((p) => (
                        <PlatformIcon key={p} platform={p} className="h-3 w-3 text-text-secondary" />
                      ))}
                    </span>
                  )}
                  {platformSummary && <span className="truncate">{platformSummary}</span>}
                  {platformSummary && cafe.startingPrice ? <span className="text-text-secondary/50">·</span> : null}
                  {cafe.startingPrice ? (
                    <span className="flex-shrink-0 whitespace-nowrap">
                      from <span className="font-semibold text-text-primary">~<span className="rupee-symbol">₹</span>{cafe.startingPrice}</span>/hr{' '}
                      <span className="text-[11px] text-text-tertiary">approx</span>
                    </span>
                  ) : null}
                </div>
              )}

              {/* The vote is this card's one action. Below 5 votes a tiny count
                  works against the café, so it asks for early votes instead. */}
              <div className="mt-auto flex items-center gap-3 border-t border-border pt-2.5">
                {cafe.bookingOpensSoon ? (
                  <p className="min-w-0 flex-1 text-[12.5px] leading-snug text-text-secondary">This café has joined KHEL-O. We&rsquo;ll tell you when you can book.</p>
                ) : showWaiting ? (
                  <div className="min-w-0 flex-1">
                    <div
                      className="h-1.5 overflow-hidden rounded-full bg-border"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={waitlistGoal}
                      aria-valuenow={Math.min(waitingCount, waitlistGoal)}
                      aria-label="Votes towards online booking"
                    >
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (waitingCount / waitlistGoal) * 100)}%` }} />
                    </div>
                    <p className="mt-1 text-[12px] leading-tight text-text-secondary tabular-nums">
                      {waitingCount >= waitlistGoal ? (
                        <><span className="font-bold text-text-primary">{waitingCount}</span> votes · goal reached</>
                      ) : (
                        <><span className="font-bold text-text-primary">{waitingCount}</span> of {waitlistGoal} votes to bring booking here</>
                      )}
                    </p>
                  </div>
                ) : (
                  <p className="min-w-0 flex-1 text-[12.5px] leading-snug text-text-secondary">
                    Be one of the first to vote for online booking here
                  </p>
                )}
                <span className="inline-flex h-8 flex-shrink-0 items-center gap-1.5 rounded-full border-[1.5px] border-primary/35 bg-card px-3.5 text-caption font-bold text-primary-dark transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-white">
                  {!cafe.bookingOpensSoon && <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />}
                  {cafe.bookingOpensSoon ? 'Notify me' : 'Vote'}
                </span>
              </div>
            </>
          ) : (
          <>
          {/* Rating + platform summary */}
          <div className="flex items-center gap-1.5 text-caption min-w-0">
            <Star className="h-3.5 w-3.5 fill-warning text-warning flex-shrink-0" />
            <span className="font-heading font-bold text-text-primary">
              {cafe.averageRating && cafe.averageRating > 0 ? cafe.averageRating.toFixed(1) : 'New'}
            </span>
            {cafe.totalReviews > 0 && (
              <span className="text-text-secondary">({cafe.totalReviews})</span>
            )}
            {platformSummary && (
              <>
                <span className="text-text-secondary/50">·</span>
                {confirmedPlatforms.length > 0 && (
                  <span className="flex items-center gap-1 flex-shrink-0" aria-hidden="true">
                    {confirmedPlatforms.map((p) => (
                      <PlatformIcon key={p} platform={p} className="h-3 w-3 text-text-secondary" />
                    ))}
                  </span>
                )}
                <span className="text-text-secondary truncate">{platformSummary}</span>
              </>
            )}
            {cafe.hasCoop && (
              // Inline, never its own row — the card height stays put.
              <span className="flex flex-shrink-0 items-center gap-0.5 font-semibold text-primary-dark" title="Friends can share one console here">
                <span className="text-text-secondary/50 font-normal mr-1">·</span>
                <Users className="h-3 w-3" aria-hidden />
                Co-op
              </span>
            )}
          </div>

          {/* Location (clickable for directions) + Price, sharing one row */}
          <div className="flex items-center justify-between gap-2 mt-0.5">
            <button
              onClick={handleOpenMap}
              className="relative -my-1 inline-flex min-w-0 items-center gap-1 py-1 before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] text-caption text-text-secondary hover:text-primary transition-colors text-left"
              title="Get directions on Google Maps"
            >
              <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-primary" />
              <span className="truncate hover:underline">
                {distanceLabel ? `${distanceLabel}${cafe.addressLine2 ? ` · ${cafe.addressLine2}` : ' away'}` : area}
              </span>
            </button>

            {cafe.startingPrice ? (
              <div className="flex items-center gap-1 text-caption font-semibold text-text-secondary flex-shrink-0">
                <Zap className="h-3.5 w-3.5 text-accent flex-shrink-0" />
                <span>from</span>
                {/* Same price the café page and booking bar show: a live offer
                    lowers the "from" price instead of hiding behind the chip. */}
                {cafe.bestOffer?.fromPrice != null && cafe.bestOffer.fromPrice < cafe.startingPrice ? (
                  <>
                    <span className="text-text-tertiary line-through"><span className="rupee-symbol">₹</span>{customerPrice(cafe.startingPrice)}</span>
                    <PriceDisplay amount={customerPrice(cafe.bestOffer.fromPrice)} size="sm" />
                  </>
                ) : (
                  <PriceDisplay amount={customerPrice(cafe.startingPrice)} size="sm" />
                )}
              </div>
            ) : (
              <span className="text-caption font-semibold text-text-secondary flex-shrink-0">Pricing inside</span>
            )}
          </div>

          {/* The deal itself, worded by the server so the list, the café page and
              checkout never disagree. Renders nothing without a real offer. */}
          {cafe.bestOffer && (
            <OfferChip
              className="mt-0.5"
              label={cafe.bestOffer.label}
              when={cafe.bestOffer.when}
              live={cafe.bestOffer.isLiveNow}
              urgency={offerUrgency({ slotsRemaining: cafe.bestOffer.slotsRemaining, validUntil: cafe.bestOffer.endsAt })}
            />
          )}

          {/* The one card on the grid that can actually take a booking gets
              a real CTA instead of relying on the whole-card Link affordance
              other cards use — the extra weight is the point. */}
          {isLive && (
            <div className="btn-depth mt-1 flex items-center justify-center gap-1.5 rounded-lg bg-primary py-1.5 text-caption font-bold text-white transition-colors group-hover:bg-primary-dark">
              Book Now
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </div>
          )}
          </>
          )}
        </div>
      </Card>
      </Link>
    </div>
  );
}
