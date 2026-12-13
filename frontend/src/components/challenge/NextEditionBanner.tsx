'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { FEATURED_CHALLENGE_SLUG } from '@/lib/challenge';
import { teamChallengeConfig } from '@/challenges';
import { trackAction } from '@/lib/api/analyticsEvents';

/**
 * On a past edition's pages (the 1.0 results): the next edition, while its sign-ups are open.
 * Facts come from the next edition's config, so nothing here goes stale by hand.
 */
export function NextEditionBanner({ source }: { source: string }) {
  const cfg = teamChallengeConfig(FEATURED_CHALLENGE_SLUG);
  if (!cfg?.launch || Date.now() > Date.parse(cfg.dates.registrationCloses)) return null;
  const perPlayer = Math.round(cfg.edition.fallbackPrice.solo);
  return (
    <section aria-labelledby="next-edition" className="relative overflow-hidden rounded-2xl bg-[#0A0809] p-5 text-[#F4F1EC] shadow-[0_18px_34px_-18px_rgba(10,8,9,0.7)]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_100%_at_100%_0%,rgba(255,70,85,0.28),transparent_70%)]" aria-hidden />
      <div className="relative flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 id="next-edition" className={`${fightFont.className} text-[34px] font-bold uppercase leading-[0.9] sm:text-[42px]`}>
            <span className="text-[#FF4655]">2.0</span> is on {cfg.edition.whenValue}
          </h2>
          <p className="mt-2 text-[14.5px] leading-snug text-[#CFC9D2]">
            16 teams of 5, two days at {cfg.venue.name}, Gachibowli. ₹{perPlayer} per player, solo players welcome.{' '}
            <span className="font-semibold text-[#F2C94C]">Can your team dethrone NHK?</span>
          </p>
        </div>
      </div>
      <Link
        href={`/challenge/${cfg.slug}?utm_source=khelo&utm_medium=${source}&utm_campaign=${cfg.slug}`}
        onClick={() => trackAction('next_edition_click', { source })}
        className="relative mt-4 inline-flex min-h-[48px] items-center gap-1.5 rounded-xl bg-[#FF4655] px-5 text-[15.5px] font-bold text-white shadow-[0_10px_20px_-10px_rgba(255,70,85,0.9)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
      >
        Sign up for 2.0 <ChevronRight className="h-4 w-4" aria-hidden />
      </Link>
    </section>
  );
}
