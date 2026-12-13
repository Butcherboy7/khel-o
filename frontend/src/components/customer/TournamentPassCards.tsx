'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, QrCode } from 'lucide-react';
import { getMyActiveChallenges } from '@/lib/api/challenges';
import { challengeDay, challengeTime } from '@/lib/challenge';
import { useAuthStore } from '@/store/authStore';

/** "My tournament pass": the challenges they are in, one tap to their QR. Same data as the Home card. */
export function TournamentPassCards({ where }: { where: 'bookings' | 'profile' }) {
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
    <div className="flex flex-col gap-2" data-where={where}>
      {data.map((c) => {
        const waiting = c.entryStatus === 'waitlist' || c.soloWaiting;
        return (
          <Link
            key={c.slug}
            href={`/challenge/${c.slug}/me#pass`}
            className="flex items-center gap-3 rounded-2xl border border-[#5A2A26] bg-[#1A1114] p-3 text-[#F4F1EC] transition-colors hover:border-[#D0463C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="flex h-12 w-12 flex-none items-center justify-center rounded-xl bg-[#F4F1EC] text-[#0A0809]">
              <QrCode className="h-7 w-7" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#E8675D]">My tournament pass</span>
              <span className="block truncate font-heading text-body-emphasis font-bold">{c.title}</span>
              <span className="block truncate text-caption text-[#A3A6B1]">
                {c.status === 'live' ? 'On now' : `${challengeDay(c.startsAt)}, ${challengeTime(c.startsAt)}`} · {c.cafeName}
                {waiting && <span className="font-semibold text-[#F2C94C]"> · {c.soloWaiting ? 'finding your team' : 'waitlist'}</span>}
              </span>
            </span>
            <span className="flex flex-none items-center gap-0.5 text-[13px] font-bold text-[#E8675D]">
              {waiting ? 'Open' : 'Show QR'} <ChevronRight className="h-4 w-4" aria-hidden />
            </span>
          </Link>
        );
      })}
    </div>
  );
}
