'use client';

import { rewardsLine } from '@/lib/challengeRewards';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { ChallengeGlyph } from '@/components/icons/ValorantIcon';
import { trackAction } from '@/lib/api/analyticsEvents';
import { challengeDay, challengeTimeRange, stageLine, teamFull, teamPrices } from '@/lib/challenge';
import { useChallengeToNudge } from '@/lib/challengeNudge';

/** Home screen: the upcoming challenge, for everyone who hasn't signed up yet.
 *  Players already in it see their own card (MyChallengeCard) instead.
 *  Hides itself when the challenge is over, cancelled or missing. */
export function ChallengeTeaser({ where = 'home', className = 'mx-auto w-full max-w-6xl px-4 pt-3' }: { where?: string; className?: string } = {}) {
  const ch = useChallengeToNudge();
  if (!ch) return null;

  const prices = teamPrices(ch);
  const full = ch.spotsLeft === 0;
  const waitlist = teamFull(ch);
  const spots = ch.status !== 'open'
    ? 'Player sign-ups closed'
    : full
    ? 'All teams are full for now · join the waitlist'
    : `${ch.spotsLeft} of ${ch.capacity} player spots left`;

  return (
    <div className={className}>
      <Link
        href={`/challenge/${ch.slug}`}
        onClick={() => trackAction('challenge_teaser_click', { challenge: ch.slug, where })}
        className="group flex items-center gap-3 rounded-2xl border border-[#5A2A26] bg-[#1A1114] p-3 text-[#F4F1EC] shadow-sm transition-colors hover:border-[#E8675D]"
      >
        <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-[#D0463C] text-white">
          <ChallengeGlyph game={ch.game} className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-bold uppercase tracking-[0.08em] text-[#E8675D]">{teamPrices(ch) ? `Challenge · ${ch.game}` : `Free challenge · ${ch.game}`}</span>
          <span className="block truncate font-heading text-body-emphasis font-bold">{ch.title}</span>
          <span className="block text-caption text-[#A3A6B1]">
            {challengeDay(ch.startsAt)}, {challengeTimeRange(ch.startsAt, ch.endsAt)} · {ch.cafe.name}
          </span>
          <span className="block text-caption font-semibold text-[#F2C94C]">
            {prices ? (stageLine(ch) ? stageLine(ch) : waitlist ? 'All teams are full for now · join the waitlist' : `Team of 5 · ₹${prices.team.toLocaleString('en-IN')} · ${rewardsLine(ch)}`) : spots}
          </span>
          <span className="block text-caption text-[#DADCE3]">
            {prices ? (waitlist ? 'The waitlist is free. Tap to join.' : stageLine(ch) ? 'Tap to see it.' : `No team? Join solo for ₹${prices.solo}. Tap to sign up.`) : `Anyone can come to watch${ch.visitorOffer ? ` · ${ch.visitorOffer}` : ''}`}
          </span>
        </span>
        <ChevronRight className="h-5 w-5 flex-shrink-0 text-[#A3A6B1] transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Link>
    </div>
  );
}
