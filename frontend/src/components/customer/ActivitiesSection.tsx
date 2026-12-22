'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { ActivityIcon } from '@/components/icons/ActivityIcons';
import type { HardwareTier } from '@/types/tier';
import { ActivitySpecLine } from '@/components/customer/ActivitySpecs';
import { OfferChip, OfferLine } from '@/components/customer/OfferChip';
import { offerUrgency, offerLabelWithMode, hourlyOffer } from '@/lib/offers';
import type { Promotion } from '@/types/promotion';
import { customerPrice } from '@/lib/format';
import { playersCapOf, unitNoun } from '@/lib/playerCap';

interface ActivitiesSectionProps {
  cafeId: string;
  activities: HardwareTier[];
  /** A link-only campaign code the visitor arrived with; carried into checkout. */
  promoCode?: string | null;
  campaignOffers?: Promotion[];
  /** Render inside the "Choose your setup" list: no section heading of its own. */
  embedded?: boolean;
  /** With `embedded`: label the group ("Activities") when setups sit above it. */
  showHeading?: boolean;
  /** A lead café (not on KHEL-O yet): show what they have, nothing to book. */
  readOnly?: boolean;
}

/** Café-detail "Activities" cards (spec §7) — deliberately shows only what
 *  a customer cares about: what it is, price, and how many are available,
 *  plus one quiet line of what the owner told us about it ("American pool ·
 *  9 ft") when they did. Tapping a card reuses
 *  the exact same booking route every gaming tier already uses. */
export function ActivitiesSection({ cafeId, activities, promoCode, campaignOffers = [], embedded = false, showHeading = true, readOnly = false }: ActivitiesSectionProps) {
  if (activities.length === 0) return null;

  return (
    <div className="flex flex-col gap-2.5">
      {(!embedded || showHeading) && (
        <h3 className="mt-1.5 font-heading text-body-emphasis font-bold text-text-primary">Activities</h3>
      )}
      <div className="flex flex-col gap-2.5">
        {activities.map((tier) => {
          const hourly = hourlyOffer(tier.pricePerHour, tier.activePromotion);
          const discount = hourly?.pct ?? 0;
          // KHEL-O's ₹1 off a round price (₹150 -> ₹149); a lead café shows its own.
          const pay = (n: number) => (readOnly ? n : customerPrice(n));
          const shown = pay(hourly?.price ?? tier.pricePerHour);
          const cardClass = 'relative flex items-center gap-3 rounded-2xl border-2 border-border bg-card p-3 text-left';
          const content = (
          <>
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-surface text-text-secondary">
              <ActivityIcon activityKind={tier.activityKind} className="h-5 w-5" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-heading text-body-emphasis font-bold text-text-primary">{tier.name}</h3>
              <ActivitySpecLine tier={tier} />
              {tier.activePromotion && (
                <OfferLine
                  className="mt-0.5"
                  label={tier.activePromotion.label || 'Offer'}
                  playMode={tier.activePromotion.playMode}
                  when={tier.activePromotion.when}
                  live={tier.activePromotion.isLiveNow !== false}
                  urgency={offerUrgency({
                    slotsRemaining: tier.activePromotion.slotsRemaining,
                    validUntil: tier.activePromotion.validUntil,
                  })}
                />
              )}
              {campaignOffers.filter((o) => o.applicableTierId === tier.id).length > 0 && (
                <div className="my-0.5 flex flex-wrap items-center gap-1.5">
                  {campaignOffers
                    .filter((o) => o.applicableTierId === tier.id)
                    .map((o) => (
                      <OfferChip key={o.id} label={offerLabelWithMode(o.label || 'Offer', o.playMode)} />
                    ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-1.5 text-caption text-text-secondary">
                {tier.description && <span>{tier.description}</span>}
              </div>
            </div>
            <div className="flex flex-shrink-0 flex-col items-end gap-0.5 self-start text-right">
              <div className={`whitespace-nowrap font-data text-body-emphasis font-bold ${discount > 0 ? 'text-accent' : 'text-text-primary'}`}>
                <span className="rupee-symbol">₹</span>{shown}
                <span className="text-caption font-normal text-text-secondary">/hr</span>
              </div>
              {unitNoun(tier.taxonomyKey).one !== 'unit' && <span className="whitespace-nowrap text-[11px] text-text-secondary">per {unitNoun(tier.taxonomyKey).one}</span>}
              {discount > 0 && (
                <span className="text-caption leading-none text-text-tertiary line-through">
                  <span className="rupee-symbol">₹</span>{pay(tier.pricePerHour)}
                </span>
              )}
              {/* A lead café's prices are our research, not the venue's. */}
              {readOnly && <span className="whitespace-nowrap text-[11px] text-text-secondary">(approx)</span>}
            </div>
          </>
          );
          return readOnly ? (
            <div key={tier.id} className={cardClass}>{content}</div>
          ) : (
            <Link
              key={tier.id}
              href={`/bookings/new?cafeId=${cafeId}&tierId=${tier.id}${promoCode ? `&promoCode=${encodeURIComponent(promoCode)}` : ''}`}
              className={`${cardClass} transition hover:bg-surface active:scale-[0.99]`}
            >
              {content}
            </Link>
          );
        })}
      </div>
      {activities.filter((t) => t.taxonomyKey === 'bowling').slice(0, 1).map((t) => <HowBowlingWorks key={t.id} tier={t} readOnly={readOnly} />)}
    </div>
  );
}

/** Bowling is new to many: what one booking covers, what the counter charges, and the rules in one line. Only facts the venue gave us. */
function HowBowlingWorks({ tier, readOnly }: { tier: HardwareTier; readOnly: boolean }) {
  const at = (tier.attributes ?? {}) as Record<string, unknown>;
  const cap = playersCapOf(tier.attributes);
  const game = Number(at.price_per_person_game) || null;
  const shoe = Number(at.shoe_price) || null;
  const lines = [
    !readOnly && `You book a whole lane by the hour. One price for your group${cap ? `, up to ${cap} people` : ''}.`,
    game && `Walking in instead? The venue charges ₹${game} per person, per game.`,
    at.shoes_included === true ? 'Bowling shoes are included.' : at.shoes_included === false ? `Bowling shoes are extra${shoe ? `: ₹${shoe} per person` : ''}, paid at the venue.` : null,
    'How to play: 10 turns each, up to two rolls a turn. Knock down the most pins to win.',
  ].filter(Boolean) as string[];
  return (
    <details className="group rounded-2xl border border-border bg-card px-4 py-1">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between text-body font-semibold text-text-primary">How bowling works here <ChevronDown className="h-5 w-5 text-text-secondary transition-transform group-open:rotate-180" aria-hidden /></summary>
      <ul className="list-disc space-y-1.5 pb-3 pl-5 text-caption text-text-secondary">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </details>
  );
}
