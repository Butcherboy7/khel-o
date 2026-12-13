'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, QrCode } from 'lucide-react';
import { teamChallengeConfig } from '@/challenges';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { getMyActiveChallenges, type MyActiveChallenge } from '@/lib/api/challenges';
import { challengeDay, challengeTime } from '@/lib/challenge';
import { useAuthStore } from '@/store/authStore';

/* No "Are you coming?" any more: every entry is paid, so paying is the answer. */

/** A captain whose team isn't full: the slots as pips, and one button to send the link. */
function TeamNeeds({ c }: { c: MyActiveChallenge }) {
  const n = c.teamNeeds;
  if (!n) return null;
  const left = n.size - n.players;
  const share = (teamChallengeConfig(c.slug)?.shareText ?? 'Join my team: {link}').replace('{link}', n.inviteUrl);
  return (
    <div className="mt-3 border-t border-white/10 pt-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13.5px] font-semibold leading-snug text-[#F4F1EC]">
          {left === 1 ? '1 teammate to go' : `${left} teammates to go`}
          <span className="block text-[12.5px] font-normal text-[#B4B0B8]">Your team plays only when all {n.size} are in.</span>
        </p>
        <ol className="flex flex-none gap-1" aria-label={`${n.players} of ${n.size} players in`}>
          {Array.from({ length: n.size }).map((_, i) => (
            <li key={i} className={`h-2.5 w-5 -skew-x-12 ${i < n.players ? 'bg-[#FF4655]' : 'bg-white/15'}`} />
          ))}
        </ol>
      </div>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(share)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="vx-corner-sm mt-2.5 flex h-11 items-center justify-center gap-2 bg-[#25D366] text-[14.5px] font-bold text-[#06210F] hover:bg-[#3BE07A]"
      >
        <WhatsAppIcon className="h-4 w-4" /> Send your team link
      </a>
    </div>
  );
}

/** Top of the home screen for a signed-in player in an upcoming or live challenge: in the
 *  challenge's own look (dark, Valorant red, Teko), with the pass one tap away. */
export function MyChallengeCard() {
  // After hydration only: the nav may have fetched this already, and the server HTML never has it.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { data } = useQuery({
    queryKey: ['challenges', 'mine', 'active'],
    queryFn: getMyActiveChallenges,
    enabled: isAuthenticated,
    staleTime: 60_000,
  });
  if (!mounted || !isAuthenticated || !data?.length) return null;

  return (
    // No side padding of its own: the page's <main> already has it (it used to be inset twice).
    <div className="mx-auto mb-3 flex w-full max-w-6xl flex-col gap-2 pt-1">
      {data.map((c) => {
        const status = c.soloWaiting
          ? 'Solo · finding your team'
          : c.entryStatus === 'waitlist'
            ? 'On the waitlist'
            : c.teamName ? `Team ${c.teamName}` : 'You’re in';
        return (
          <div key={c.slug} className="vx-corner relative overflow-hidden bg-[#0A0809] p-3.5 text-[#F4F1EC]">
            <span className="absolute inset-y-0 left-0 w-1 bg-[#FF4655]" aria-hidden />
            <div className="flex items-center gap-3">
              <Link href={`/challenge/${c.slug}`} className="min-w-0 flex-1 pl-1.5">
                <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[#FF4655]">
                  <span className="vx-live-dot h-1.5 w-1.5 rounded-full bg-[#FF4655]" aria-hidden />
                  {c.status === 'live' ? 'On now' : `${challengeDay(c.startsAt)} · ${challengeTime(c.startsAt)}`}
                </span>
                <span className={`${fightFont.className} mt-0.5 block truncate text-[26px] font-bold uppercase leading-[0.95]`}>{teamChallengeConfig(c.slug)?.launch?.hero.badge ?? c.title}</span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-[#B4B0B8]">
                  {c.cafeName}
                  <span className={`block font-semibold ${c.entryStatus === 'waitlist' || c.soloWaiting ? 'text-[#F2C94C]' : 'text-[#7BD88F]'}`}>{status}</span>
                </span>
              </Link>
              <Link
                href={`/challenge/${c.slug}/me#pass`}
                className="vx-corner-sm inline-flex h-11 flex-none items-center gap-1.5 bg-[#FF4655] px-3.5 text-[14px] font-bold text-white hover:bg-[#E63E4C]"
              >
                <QrCode className="h-4 w-4" aria-hidden /> My pass <ChevronRight className="-mr-1 h-4 w-4" aria-hidden />
              </Link>
            </div>
            <TeamNeeds c={c} />
          </div>
        );
      })}
    </div>
  );
}
