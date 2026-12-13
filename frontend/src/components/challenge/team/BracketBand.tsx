'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Hourglass, Swords } from 'lucide-react';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { getBracket } from '@/lib/api/challenges';
import { trackAction } from '@/lib/api/analyticsEvents';
import type { TeamChallengeConfig } from '@/challenges/types';
import { TeamBracket, UpNextStrip } from './TeamBracket';
import { istDay, istTime } from './ui';

/**
 * The strip under the hero, by stage:
 *  - before the draw: when the bracket goes live (and that the waitlist is open, if it is);
 *  - after the draw, and on the day: the real live bracket, refreshed every few seconds;
 *  - finished: the results.
 * Always with the WhatsApp community button: live updates and special discounts.
 * Waitlisted players get a line of their own.
 */
export function BracketBand({
  cfg,
  drawn,
  finished,
  waitlistOpen,
  onWaitlist,
  signupsClosed,
}: {
  cfg: TeamChallengeConfig;
  drawn: boolean;
  finished: boolean;
  /** Sign-ups still open and every team spot taken, so the free waitlist is the way in. */
  waitlistOpen: boolean;
  /** The signed-in player is on the waitlist. */
  onWaitlist: boolean;
  /** Sign-ups are over (closing time passed, or the challenge ended): offer "tell me about the next one". */
  signupsClosed: boolean;
}) {
  const { data } = useQuery({
    queryKey: ['challenge', cfg.slug, 'bracket'],
    queryFn: () => getBracket(cfg.slug),
    enabled: drawn || finished,
    refetchInterval: finished ? 60_000 : 8_000,
    retry: 1,
  });
  const live = (drawn || finished) && !!data?.drawn;
  const closes = `${istDay(cfg.dates.registrationCloses).replace(',', '')}, ${istTime(cfg.dates.registrationCloses).replace(':00', '')}`;
  const drawAt = `${istDay(cfg.dates.bracketDraw).replace(',', '')}, ${istTime(cfg.dates.bracketDraw).replace(':00', '')}`;

  return (
    <section className="border-t border-[#2A2530] bg-[#0E0B10] px-4 py-6" aria-label="Bracket">
      <div className="mx-auto max-w-xl md:max-w-6xl md:px-4">
        <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.16em] text-[#E8675D]">
          {live && !finished ? <span className="vx-live-dot h-2 w-2 rounded-full bg-[#FF4A4A]" aria-hidden /> : <Swords className="h-3.5 w-3.5" aria-hidden />}
          {finished ? 'Results' : live ? 'The bracket is live' : 'Bracket'}
        </p>
        <h2 className={`${fightFont.className} mt-1 text-[clamp(30px,8vw,44px)] font-bold uppercase leading-[0.95]`}>
          {finished ? 'See how it ended' : live ? 'Follow every match' : cfg.launch ? 'Bracket drops after sign-ups close' : `Bracket drops ${drawAt}`}
        </h2>

        {!live && (drawn || finished) && (
          <p className="mt-2 text-[15px] text-[#C4BFC8]">The bracket is loading. If it does not show in a moment, open the full bracket below.</p>
        )}
        {!drawn && !finished && (
          <p className="mt-2 max-w-[56ch] text-[15px] leading-snug text-[#C4BFC8]">
            {signupsClosed ? "Registrations are done. The" : "Once sign-ups close, the"} bracket shows up right here as soon as it is drawn, and your match time with it.
          </p>
        )}
        {waitlistOpen && !finished && (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-[#F2C94C]/10 px-3 py-2.5 text-[14.5px] font-semibold text-[#FFE59A] ring-1 ring-inset ring-[#F2C94C]/35">
            <Hourglass className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span>All teams are full for now. The free waitlist stays open till {closes}.</span>
          </p>
        )}

        {live && data && (
          <div className="mt-4 space-y-3">
            {!finished && data.ready.length > 0 && <UpNextStrip b={data} />}
            <TeamBracket b={data} />
          </div>
        )}
        {(drawn || finished) && (
          <Link
            href={`/challenge/${cfg.slug}/bracket`}
            onClick={() => trackAction('challenge_bracket_open', { challenge: cfg.slug, where: 'band' })}
            className="mt-3 inline-flex min-h-[44px] items-center text-[14.5px] font-semibold text-[#E8675D] underline underline-offset-4"
          >
            Open the full bracket
          </Link>
        )}

        {(signupsClosed || finished) && !onWaitlist && (
          <div className="mt-5 rounded-2xl bg-[#1A1114] p-4 ring-1 ring-inset ring-[#D0463C]/45">
            <p className="text-[16px] font-bold leading-snug">Want the next Valorant challenge? Gaming cafés are asking for it, and we are scouting teams.</p>
            <Link
              href={`/challenge/${cfg.slug}/next`}
              onClick={() => trackAction('challenge_next_open', { challenge: cfg.slug, where: 'band' })}
              className="vx-corner-sm mt-3 flex h-12 items-center justify-center bg-[#D0463C] px-5 text-[16px] font-bold text-white hover:bg-[#B93C33]"
            >
              Leave your details
            </Link>
          </div>
        )}

        {/* Before the draw the hero already has the community button; this one only shows when it says something new. */}
        {(onWaitlist || finished) && (
        <div className="mt-5 rounded-2xl bg-[#13221A] p-4 ring-1 ring-inset ring-[#25D366]/30">
          <p className="text-[16px] font-bold leading-snug text-[#E9FBEF]">
            {onWaitlist
              ? 'You are on the waitlist. Join the KHEL-O community for special discounts and updates on your spot.'
              : finished
                ? 'Join the KHEL-O community for the next challenge and special discounts.'
                : 'Join the KHEL-O WhatsApp community for live updates and special discounts.'}
          </p>
          {waitlistOpen && !onWaitlist && (
            <p className="mt-1 text-[14px] text-[#B8E8C8]">Waitlist players get the special discounts too.</p>
          )}
          <a
            href={cfg.links.communityInvite}
            target="_blank"
            rel="noopener noreferrer"
            data-sfx="join"
            onClick={() => trackAction('challenge_community_click', { challenge: cfg.slug, where: 'bracket_band' })}
            className="mt-3 flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl bg-[#25D366] px-5 text-[16px] font-bold text-[#06210F] transition-colors hover:bg-[#3BE07B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <WhatsAppIcon className="h-5 w-5" aria-hidden /> Join KHEL-O community
          </a>
        </div>
        )}
      </div>
    </section>
  );
}
