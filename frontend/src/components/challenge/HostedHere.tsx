'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { VALORANT_PHOTOS, VALORANT_RESULT } from '@/challenges/valorant-5v5-xqz-result';
import { valorantOpen2 } from '@/challenges/valorant-5v5-xqz-2';
import { COMMUNITY_URL } from '@/lib/challenge';
import { trackAction } from '@/lib/api/analyticsEvents';
import type { TeamChallengeConfig } from '@/challenges/types';

/**
 * On a café page: "a KHEL-O Valorant event was played here", with real photos from that day, who won,
 * and the way into the next edition. Credibility for the café, and one more door into sign-ups.
 * Only facts we have: the 1.0 result file and the 2.0 config. Add a café here when it hosts its first event.
 */
type Hosted = {
  past: { label: string; date: string; teams: number; champion: string; href: string; photos: { src: string; alt: string }[] };
  next?: TeamChallengeConfig;
};

const HOSTED: Record<string, Hosted> = {
  'xqz-hyderabad-gachibowli': {
    past: {
      label: 'KHEL-O × VALO 1.0',
      date: '5 Dec 2026',
      teams: 8,
      champion: VALORANT_RESULT.champions.label,
      href: VALORANT_RESULT.path,
      photos: [
        { src: VALORANT_RESULT.champions.photo, alt: VALORANT_RESULT.champions.alt },
        { src: VALORANT_PHOTOS[13]?.thumb ?? VALORANT_PHOTOS[0].thumb, alt: VALORANT_PHOTOS[13]?.alt ?? VALORANT_PHOTOS[0].alt },
      ],
    },
    next: valorantOpen2,
  },
};

export function hostsEvents(cafeSlug: string | null | undefined): boolean {
  return !!cafeSlug && cafeSlug in HOSTED;
}

export function HostedHere({ cafeSlug }: { cafeSlug: string | null | undefined }) {
  const h = cafeSlug ? HOSTED[cafeSlug] : undefined;
  if (!h) return null;
  const { past, next } = h;
  const now = Date.now();
  const nextOpen = next && now < Date.parse(next.dates.registrationCloses);
  const nextLive = next && !nextOpen && now < Date.parse(next.dates.firstMatch) + 2 * 86_400_000;
  const nextHref = next ? `/challenge/${next.slug}?utm_source=khelo&utm_medium=cafe_page&utm_campaign=${next.slug}` : null;
  const perPlayer = next ? Math.round(next.edition.fallbackPrice.solo) : 0;
  const click = (what: string) => trackAction('cafe_hosted_event_click', { what, cafe: cafeSlug ?? '' });

  return (
    <section
      aria-labelledby="hosted-here-title"
      className="relative overflow-hidden rounded-2xl bg-[#0A0809] text-[#F4F1EC] shadow-[0_18px_34px_-18px_rgba(10,8,9,0.7)] selection:bg-[#FF4655] selection:text-white"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_90%_at_18%_50%,rgba(208,70,60,0.26),transparent_70%)]" aria-hidden />
      <div className="relative flex gap-4 p-4 sm:gap-6 sm:p-5">
        {/* Two real prints from the day, thrown on the table. */}
        <div className="relative h-[150px] w-[112px] flex-none sm:h-[176px] sm:w-[150px]" aria-hidden>
          <Print src={past.photos[1].src} className="left-0 top-1 w-[92px] -rotate-6 sm:w-[118px]" />
          <Print src={past.photos[0].src} className="bottom-1 right-0 w-[96px] rotate-[5deg] sm:w-[124px]" caption={past.champion.replace(/^Team /, '')} />
          <span className={`${fightFont.className} absolute -left-1 -top-1 z-10 -rotate-12 border-[3px] border-[#FF4655] bg-[#0A0809]/70 px-1.5 pt-0.5 text-[17px] font-bold uppercase leading-none tracking-[0.04em] text-[#FF4655]`}>
            Played here
          </span>
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id="hosted-here-title" className={`${fightFont.className} text-[28px] font-bold uppercase leading-[0.9] tracking-[0.01em] [text-wrap:balance] sm:text-[34px]`}>
            Valorant 5v5 was played here
          </h2>
          <p className="mt-2 text-[13.5px] leading-snug text-[#CFC9D2]">
            {past.label} · {past.date} · {past.teams} teams. <span className="font-semibold text-white">{past.champion} won.</span>
          </p>
          {next && (nextOpen || nextLive) && (
            <p className="mt-1.5 text-[13.5px] font-semibold leading-snug text-[#F2C94C]">
              {nextOpen
                ? `2.0 is on ${next.edition.whenValue}, ${next.edition.whenSub.toLowerCase()}. 16 teams. Can you dethrone ${past.champion.replace(/^Team /, '')}?`
                : `2.0 is on ${next.edition.whenValue}. Come watch.`}
            </p>
          )}
        </div>
      </div>

      <div className="relative flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 px-4 py-3 sm:px-5">
        {next && nextHref && (nextOpen || nextLive) ? (
          <Link
            href={nextHref}
            onClick={() => click(nextOpen ? 'join_next' : 'see_next')}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#FF4655] px-4 text-[15px] font-bold text-white shadow-[0_10px_20px_-10px_rgba(255,70,85,0.9)] transition-transform duration-150 hover:-translate-y-px active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            {nextOpen ? <>Join 2.0 <span className="font-semibold text-white/85">· ₹{perPlayer}/player</span></> : 'See 2.0'}
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        ) : (
          <a
            href={COMMUNITY_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => click('community')}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#FF4655] px-4 text-[15px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            Get told about the next one <ChevronRight className="h-4 w-4" aria-hidden />
          </a>
        )}
        <Link
          href={past.href}
          onClick={() => click('see_past')}
          className="inline-flex min-h-[44px] items-center gap-1 text-[14px] font-semibold text-[#F4F1EC] underline decoration-white/30 underline-offset-4 hover:decoration-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          See 1.0 photos
        </Link>
      </div>
    </section>
  );
}

function Print({ src, className, caption }: { src: string; className: string; caption?: string }) {
  return (
    <span className={`absolute block bg-[#ECE8E1] p-1 pb-0 shadow-[0_10px_18px_-8px_rgba(0,0,0,0.9)] ${className}`}>
      <span className="block aspect-[4/3.4] overflow-hidden bg-[#0F1923]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
      </span>
      <span className={`${fightFont.className} flex h-5 items-center justify-between px-0.5 text-[12px] font-bold uppercase leading-none text-[#0F1923]`}>
        <span>{caption ?? 'VALO 1.0'}</span>
        {caption && <span className="text-[#D0463C]">Champs</span>}
      </span>
    </span>
  );
}
