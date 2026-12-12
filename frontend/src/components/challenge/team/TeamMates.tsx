'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { getTeamMates, type Member, type TeamMates as Data } from '@/lib/api/teamChallenges';
import type { TeamChallengeConfig } from '@/challenges/types';
import { TeamGroupHint } from './TeamGroupHint';
import { TeamShell } from './ui';

/** Opens from the link KHEL-O sends each player: the team, the captain, every teammate's WhatsApp, and a pop-up to make a group. */
export function TeamMates({ cfg, token }: { cfg: TeamChallengeConfig; token: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    getTeamMates(cfg.slug, token).then(setData).catch(() => setFailed(true));
  }, [cfg.slug, token]);

  const captain = data?.members.find((m) => m.role === 'captain');
  const asMembers: Member[] = (data?.members ?? []).map((m) => ({
    id: m.id, role: m.role as Member['role'], status: 'active', fullName: m.fullName, riotId: m.riotId, rank: m.rank, joined: true, checkedIn: false, phone: m.phone,
  }));

  return (
    <TeamShell cfg={cfg} back={`/challenge/${cfg.slug}`} backLabel="Challenge">
      <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 pb-16 pt-6">
        {failed && (
          <p className="rounded-2xl border border-[#3A3340] bg-[#141017] p-4 text-[15px]">
            This link is not working. Message KHEL-O on WhatsApp at {cfg.links.supportPhone} and we will send it again.
          </p>
        )}
        {!data && !failed && <p className="text-[#B4B0B8]">Loading your team…</p>}
        {data && (
          <>
            <section>
              <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-[#E8675D]">Your team</p>
              <h1 className={`${fightFont.className} mt-1 text-[clamp(40px,12vw,60px)] font-bold uppercase leading-[0.9]`}>{data.teamName}</h1>
              <p className="mt-2 text-[15px] text-[#DCD7E0]">
                Valorant 5v5 · {cfg.edition.dateShort} · {cfg.venue.name}. This is your final team.
                {captain && <> Your captain is <b>{captain.fullName}</b>, the highest ranked in your team.</>}
              </p>
            </section>
            <TeamGroupHint teamId={data.teamId} teamName={data.teamName} members={asMembers} meId={data.meId} alwaysShow />
            <Link href={`/challenge/${cfg.slug}/me`} className="flex min-h-[48px] items-center justify-center rounded-2xl border border-white/20 text-[15px] font-semibold hover:bg-white/5">
              Open My entry: match time and check-in QR
            </Link>
          </>
        )}
      </main>
    </TeamShell>
  );
}
