'use client';

import { rewardsLine } from '@/lib/challengeRewards';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { ChallengeGlyph } from '@/components/icons/ValorantIcon';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { teamChallengeConfig } from '@/challenges';
import { trackAction } from '@/lib/api/analyticsEvents';
import { challengeDay, challengeTime, challengeTimeRange, stageLine, teamFull, teamPrices } from '@/lib/challenge';
import { useChallengeToNudge } from '@/lib/challengeNudge';
import type { Challenge } from '@/lib/api/challenges';

/** Home screen: the upcoming challenge, for everyone who hasn't signed up yet.
 *  Players already in it see their own card (MyChallengeCard) instead.
 *  Hides itself when the challenge is over, cancelled or missing. */
export function ChallengeTeaser({ where = 'home', first = null, className = 'mx-auto w-full max-w-6xl px-4 pt-3' }: { where?: string; first?: Challenge | null; className?: string } = {}) {
  const ch = useChallengeToNudge(first);
  if (!ch) return null;

  const prices = teamPrices(ch);
  const full = ch.spotsLeft === 0;
  const waitlist = teamFull(ch);
  const spots = ch.status !== 'open'
    ? 'Player sign-ups closed'
    : full
    ? 'All teams are full for now · join the waitlist'
    : `${ch.spotsLeft} of ${ch.capacity} player spots left`;

  const day = `${challengeDay(ch.startsAt)} · ${challengeTime(ch.startsAt)}`;
  const track = (kind: string) => () => trackAction('challenge_teaser_click', { challenge: ch.slug, where, kind });
  return (
    <div className={className}>
      <div className="vx-corner relative overflow-hidden bg-[#0A0809] p-3.5 text-[#F4F1EC]">
        <span className="absolute inset-y-0 left-0 w-1 bg-[#FF4655]" aria-hidden />
        <Link href={`/challenge/${ch.slug}`} onClick={track('page')} className="group flex items-center gap-3 pl-1.5">
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[#FF4655]">
              <ChallengeGlyph game={ch.game} className="h-3.5 w-3.5 flex-none" /> <span className="truncate max-[359px]:tracking-[0.06em]">{prices ? 'Challenge' : 'Free challenge'} · {day}</span>
            </span>
            <span className={`${fightFont.className} mt-0.5 block truncate text-[26px] font-bold uppercase leading-[0.95]`}>{teamChallengeConfig(ch.slug)?.launch?.hero.badge ?? ch.title}</span>
            <span className="mt-0.5 block truncate text-[12.5px] text-[#B4B0B8]">
              {ch.cafe.name} · {prices ? (stageLine(ch) || (waitlist ? 'teams full · free waitlist' : rewardsLine(ch))) : spots}
            </span>
          </span>
          <ChevronRight className="h-5 w-5 flex-none text-[#B4B0B8] transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>
        {prices && !waitlist && !stageLine(ch) && (
          <div className="mt-3 grid grid-cols-[1.4fr_1fr] gap-2 pl-1.5">
            <Link href={`/challenge/${ch.slug}/join?kind=team`} onClick={track('team')} className="vx-corner-sm flex h-11 items-center justify-center gap-1.5 whitespace-nowrap bg-[#D92B3A] px-2 text-[14px] font-bold text-white hover:bg-[#C22533] max-[359px]:text-[13px]">
              Team of 5 · ₹{prices.team.toLocaleString('en-IN')}
            </Link>
            <Link href={`/challenge/${ch.slug}/join?kind=solo`} onClick={track('solo')} className="flex h-11 items-center justify-center whitespace-nowrap rounded-lg border border-white/25 px-2 text-[14px] max-[359px]:text-[13px] font-bold text-white hover:bg-white/10">
              Solo · ₹{prices.solo}
            </Link>
          </div>
        )}
        {prices && waitlist && (
          <Link href={`/challenge/${ch.slug}/join?waitlist=1`} onClick={track('waitlist')} className="vx-corner-sm mt-3 ml-1.5 flex h-11 items-center justify-center bg-[#D92B3A] text-[14px] font-bold text-white">
            Join the free waitlist
          </Link>
        )}
      </div>
    </div>
  );
}
