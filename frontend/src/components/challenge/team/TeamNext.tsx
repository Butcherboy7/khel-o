'use client';

import { useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { trackAction } from '@/lib/api/analyticsEvents';
import { joinInterest, type PlayerForm } from '@/lib/api/teamChallenges';
import { useAuthStore } from '@/store/authStore';
import type { TeamChallengeConfig } from '@/challenges/types';
import { AccountStep } from './AccountStep';
import { Labelled, PlayerFields, checkPlayer, cleanRiot, phoneDigits } from './PlayerFields';
import { TeamShell, field } from './ui';

const EMPTY: PlayerForm = { fullName: '', phone: '', riotId: '', rank: '', peakRank: '', instagram: '', college: '', playStyle: '' };

/** Sign-ups are over. One short form: leave your details and we tell you first about the next Valorant challenge. */
export function TeamNext({ cfg }: { cfg: TeamChallengeConfig }) {
  const { isAuthenticated, isHydrated, user } = useAuthStore();
  const [me, setMe] = useState<PlayerForm>(EMPTY);
  const [team, setTeam] = useState('');
  const [touched, setTouched] = useState<Partial<Record<string, boolean>>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const view: PlayerForm = { ...me, fullName: me.fullName || user?.fullName || '', phone: me.phone || phoneDigits(user?.phoneNumber || '') };
  const errors = checkPlayer(view);
  const shown = (k: keyof PlayerForm) => (touched[k] ? errors[k] : undefined);
  const submit = async () => {
    setTouched({ fullName: true, phone: true, riotId: true, rank: true });
    if (Object.keys(errors).length) return;
    setBusy(true);
    setErr(null);
    try {
      await joinInterest(cfg.slug, {
        kind: 'solo', teamName: team.trim() || undefined,
        player: { ...view, fullName: view.fullName.trim(), riotId: cleanRiot(view.riotId), phone: phoneDigits(view.phone) },
        taps: { community: false, instaKhelo: false, instaVenue: false }, agreed: true,
      });
      trackAction('challenge_next_interest', { challenge: cfg.slug, withTeam: !!team.trim() });
      setDone(true);
    } catch (e) {
      setErr((e as Error).message || 'That did not save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <TeamShell cfg={cfg} back={`/challenge/${cfg.slug}`} backLabel="Challenge">
      <main className="mx-auto max-w-xl px-4 pb-16 pt-6">
        {done ? (
          <section className="rounded-3xl bg-gradient-to-br from-[#10261A] to-[#141017] p-5 ring-1 ring-[#25D366]/40">
            <Check className="h-10 w-10 rounded-full bg-[#25D366] p-1.5 text-[#06210F]" strokeWidth={3} aria-hidden />
            <h1 className={`${fightFont.className} mt-3 text-[44px] font-bold uppercase leading-[0.9]`}>You are on the list</h1>
            <p className="mt-2 text-[16px] text-[#D7EFE0]">We will message you first when the next Valorant challenge is announced.</p>
            <p className="mt-3 text-[15px] text-[#B8E8C8]">Join the KHEL-O community on WhatsApp so you do not miss it, and to get special discounts.</p>
            <a href={cfg.links.communityInvite} target="_blank" rel="noopener noreferrer"
              onClick={() => trackAction('challenge_community_click', { challenge: cfg.slug, where: 'next_done' })}
              className="mt-4 flex min-h-[52px] items-center justify-center gap-2.5 rounded-xl bg-[#25D366] px-5 text-[16px] font-bold text-[#06210F]">
              <WhatsAppIcon className="h-5 w-5" aria-hidden /> Join KHEL-O community
            </a>
          </section>
        ) : (
          <>
            <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-[#E8675D]">Sign-ups for this one are over</p>
            <h1 className={`${fightFont.className} mt-1 text-[clamp(34px,10vw,52px)] font-bold uppercase leading-[0.92]`}>Get the next Valorant challenge first</h1>
            <p className="mt-3 text-[16px] leading-snug text-[#DCD7E0]">
              Gaming cafés are asking us for the next one, and we are looking for teams to scout. Leave your details and we will tell you first.
            </p>
            {!isHydrated ? null : !isAuthenticated ? (
              <section className="mt-5 rounded-3xl border border-[#2A2530] bg-[#141017] p-4">
                <AccountStep slug={cfg.slug} returnTo={`/challenge/${cfg.slug}/next`} onDone={(who) => setMe((m) => ({ ...m, fullName: m.fullName || who.fullName, phone: m.phone || who.phone }))} />
              </section>
            ) : (
              <section className="mt-5 flex flex-col gap-4 rounded-3xl border border-[#2A2530] bg-[#141017] p-4">
                <PlayerFields
                  value={view}
                  onChange={setMe} solo
                  errors={Object.fromEntries((['fullName', 'phone', 'riotId', 'rank'] as const).map((k) => [k, shown(k)]))}
                  onBlurField={(k) => setTouched((t) => ({ ...t, [k]: true }))}
                />
                <Labelled id="next-team" label="Your team name (only if you play in a team)">
                  <input id="next-team" className={field} value={team} maxLength={40} onChange={(e) => setTeam(e.target.value)} />
                </Labelled>
                {err && <p role="alert" className="rounded-xl bg-[#3A1414] px-3 py-2 text-[14px] text-[#FFB4B4]">{err}</p>}
                <button type="button" onClick={submit} disabled={busy}
                  className="vx-corner flex h-14 items-center justify-center gap-2 bg-[#D0463C] text-[17px] font-bold text-white disabled:opacity-60">
                  {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : 'Tell me about the next one'}
                </button>
              </section>
            )}
          </>
        )}
      </main>
    </TeamShell>
  );
}
