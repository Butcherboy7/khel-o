'use client';

import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronRight, Hourglass, Instagram, Loader2, MapPin, ShieldCheck, User, Users } from 'lucide-react';
import { MockPaymentModal } from '@/components/MockPaymentModal';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { useRazorpay } from '@/hooks/useRazorpay';
import { trackAction } from '@/lib/api/analyticsEvents';
import { createCheckoutTracker } from '@/lib/checkoutTracker';
import { getChallenge } from '@/lib/api/challenges';
import { ApiError } from '@/lib/api/errors';
import {
  getMyTeamEntry, getMyLastDetails, signupActivity, joinWaitlist, startPayment, verifyPayment, type EntryBody, type PlayerForm, type Taps, type TeamInfo,
} from '@/lib/api/teamChallenges';
import { useAuthStore } from '@/store/authStore';
import type { TeamChallengeConfig } from '@/challenges/types';
import { AccountStep } from './AccountStep';
import { Labelled, PlayerFields, TEAM_NAME_RE, RIOT_RE, checkPlayer, cleanInsta, cleanRiot, phoneDigits, type PlayerErrors } from './PlayerFields';
import { FeeTip, TapButton, TeamFooter, Tick, field, instaUrl, istDay, rupees } from './ui';

type Step = 'account' | 'kind' | 'details' | 'agree';
type Kind = 'team' | 'solo';

const EMPTY: PlayerForm = { fullName: '', phone: '', riotId: '', rank: '', peakRank: '', instagram: '', college: '', playStyle: '' };
const DRAFT_KEY = (slug: string) => `khelo-team-draft:${slug}`;

/** Which step a server error belongs to, so the person lands on the box to fix. */
const FIELD_FOR: Record<string, { step: Step; key: keyof PlayerErrors }> = {
  BAD_TEAM_NAME: { step: 'details', key: 'teamName' },
  TEAM_NAME_TAKEN: { step: 'details', key: 'teamName' },
  BAD_RIOT_ID: { step: 'details', key: 'riotId' },
  RIOT_ID_TAKEN: { step: 'details', key: 'riotId' },
  RIOT_ID_TWICE: { step: 'details', key: 'sub' },
  BAD_INSTAGRAM: { step: 'details', key: 'instagram' },
  BAD_PHONE: { step: 'details', key: 'phone' },
  BAD_NAME: { step: 'details', key: 'fullName' },
  BAD_RANK: { step: 'details', key: 'rank' },
};

export function TeamJoin({ cfg }: { cfg: TeamChallengeConfig }) {
  const router = useRouter();
  const query = useSearchParams();
  const { user, isAuthenticated, isHydrated } = useAuthStore();
  const { displayRazorpay, mockModalState } = useRazorpay();

  const [info, setInfo] = useState<TeamInfo | null>(null);
  const [kind, setKind] = useState<Kind | null>(() => {
    const k = query.get('kind');
    // The waitlist is free and has no price to choose between: they land straight on the details form.
    return k === 'team' || k === 'solo' ? k : query.get('waitlist') === '1' ? 'solo' : null;
  });
  const [step, setStep] = useState<Step>('account');
  const [teamName, setTeamName] = useState('');
  const [me, setMe] = useState<PlayerForm>(EMPTY);
  const [withSub, setWithSub] = useState(false);
  const [sub, setSub] = useState({ fullName: '', riotId: '', phone: '' });
  const [taps, setTaps] = useState<Taps>({ community: false, instaKhelo: false, instaVenue: false });
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<PlayerErrors>({});
  const [touched, setTouched] = useState<Partial<Record<string, boolean>>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [hostBlocked, setHostBlocked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [holdUntil, setHoldUntil] = useState<string | null>(null);
  // Played before: filled in from their last sign-up, they only confirm the rank.
  const [returning, setReturning] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const full = !!info && info.signupsOpen && info.spotsLeft !== null && info.spotsLeft <= 0;
  const waitlist = full || query.get('waitlist') === '1';
  const price = kind === 'solo' ? info?.priceSolo ?? 250 : info?.priceTeam ?? 1250;
  // Platform fee goes on top of the entry price (same maths as the server).
  const feePct = info?.platformFeePercent ?? 4;
  const fee = Math.round(price * feePct) / 100;
  const total = price + fee;

  // Live counts: a full challenge turns Pay into "Join the waitlist".
  useEffect(() => {
    const load = () => getChallenge(cfg.slug).then((c) => setInfo((c as { team?: TeamInfo }).team ?? null)).catch(() => undefined);
    load();
    const t = window.setInterval(() => !document.hidden && load(), 20_000);
    return () => window.clearInterval(t);
  }, [cfg.slug]);

  // Signed in: skip step 1, prefill from the account, send anyone already in to "My entry".
  useEffect(() => {
    if (!isHydrated) return;
    if (!isAuthenticated) {
      setStep('account');
      return;
    }
    setMe((m) => ({ ...m, fullName: m.fullName || user?.fullName || '', phone: m.phone || phoneDigits(user?.phoneNumber || '') }));
    setStep((s) => (s === 'account' ? (kind ? 'details' : 'kind') : s));
    getMyTeamEntry(cfg.slug)
      .then((r) => {
        if (r.player && (r.player.status === 'active' || r.player.status === 'waitlist')) router.replace(`/challenge/${cfg.slug}/me`);
        else if (r.hostBlocked) setHostBlocked(r.hostBlocked);
      })
      .catch(() => undefined);
    getMyLastDetails(cfg.slug)
      .then((d) => {
        if (!d) return;
        // Only fills boxes that are still empty: anything typed (or a saved draft) wins.
        setMe((m) => ({
          ...m,
          fullName: m.fullName || d.fullName,
          phone: m.phone || phoneDigits(d.phone),
          riotId: m.riotId || d.riotId,
          rank: m.rank || d.rank,
          peakRank: m.peakRank || d.peakRank,
          instagram: m.instagram || d.instagram,
          college: m.college || d.college,
          playStyle: m.playStyle || d.playStyle || undefined,
        }));
        setReturning(d.rank || 'set');
        trackAction('challenge_returning_prefill', { challenge: cfg.slug });
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHydrated, isAuthenticated]);

  // Keep what they typed if the page reloads (a slow network, an app switch to Instagram).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY(cfg.slug));
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d.teamName) setTeamName(d.teamName);
      if (d.me) setMe((m) => ({ ...m, ...d.me, fullName: m.fullName || d.me.fullName, phone: m.phone || d.me.phone }));
      if (d.sub) { setSub(d.sub); setWithSub(!!d.sub.fullName); }
      if (d.taps) setTaps(d.taps);
      if (d.kind && !query.get('kind')) setKind(d.kind);
    } catch { /* nothing saved */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.slug]);
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_KEY(cfg.slug), JSON.stringify({ kind, teamName, me, sub, taps }));
    } catch { /* private mode */ }
  }, [cfg.slug, kind, teamName, me, sub, taps]);

  // Tell the admins: once when the form opens, and if they leave it half-filled (closed the payment,
  // or switched away from the tab). The server sends each at most once a day and never for someone already in.
  const doneRef = useRef(false);
  const leftRef = useRef(false);
  const startedRef = useRef(false);
  useEffect(() => {
    if (!isAuthenticated || startedRef.current || (step !== 'details' && step !== 'agree') || !kind) return;
    startedRef.current = true;
    signupActivity(cfg.slug, { stage: 'started', kind, phone: phoneDigits(me.phone) || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, kind, isAuthenticated]);
  const reportLeft = useCallback(() => {
    if (doneRef.current || leftRef.current || !isAuthenticated) return;
    const filled = !!(me.riotId.trim() || teamName.trim() || step === 'agree');
    if (!filled) return;
    leftRef.current = true;
    signupActivity(cfg.slug, { stage: 'left', kind, teamName: teamName.trim() || undefined, phone: phoneDigits(me.phone) || undefined, filled });
  }, [cfg.slug, isAuthenticated, kind, me.phone, me.riotId, step, teamName]);
  useEffect(() => {
    // Tapping "Join the community" or Instagram hides the tab too: only a tab that stays away 2 minutes counts.
    let t = 0;
    const onVis = () => {
      window.clearTimeout(t);
      if (document.visibilityState === 'hidden') t = window.setTimeout(reportLeft, 120_000);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); window.clearTimeout(t); };
  }, [reportLeft]);

  const go = (s: Step) => {
    setStep(s);
    setBanner(null);
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const detailErrors = useMemo((): PlayerErrors => {
    const e = checkPlayer(me, { needPeak: true });
    if (kind === 'team' && !TEAM_NAME_RE.test(teamName.trim().replace(/\s+/g, ' '))) e.teamName = 'Team name: 3 to 20 letters, numbers or spaces.';
    if (kind === 'team' && withSub) {
      if (sub.fullName.trim().length < 2 || !RIOT_RE.test(cleanRiot(sub.riotId)) || !/^[6-9]\d{9}$/.test(phoneDigits(sub.phone))) {
        e.sub = 'Add the substitute’s name, Riot ID (Name#TAG) and 10-digit WhatsApp number, or remove them.';
      } else if (cleanRiot(sub.riotId).toLowerCase() === cleanRiot(me.riotId).toLowerCase()) {
        e.sub = 'Each player needs a different Riot ID.';
      }
    }
    return e;
  }, [me, kind, teamName, withSub, sub]);

  const shown = (k: keyof PlayerErrors) => (touched[k] || touched.all ? detailErrors[k] ?? errors[k] : errors[k]);

  const body = (): EntryBody => ({
    kind: kind!,
    teamName: kind === 'team' ? teamName.trim().replace(/\s+/g, ' ') : undefined,
    player: { ...me, riotId: cleanRiot(me.riotId), instagram: cleanInsta(me.instagram), phone: phoneDigits(me.phone), playStyle: kind === 'solo' ? me.playStyle || undefined : undefined },
    sub: kind === 'team' && withSub ? { fullName: sub.fullName.trim(), riotId: cleanRiot(sub.riotId), phone: phoneDigits(sub.phone) } : null,
    taps,
    agreed,
  });

  const fail = (e: unknown) => {
    const err = e as ApiError;
    const where = err?.code ? FIELD_FOR[err.code] : undefined;
    if (where) {
      setErrors({ [where.key]: err.message });
      go(where.step);
      return;
    }
    if (err?.code === 'ALREADY_IN') {
      router.replace(`/challenge/${cfg.slug}/me`);
      return;
    }
    if (err?.code === 'FULL') {
      setInfo((i) => (i ? { ...i, spotsLeft: 0 } : i));
      setBanner('The last team spot was just taken. You can still join the waitlist below, free.');
      return;
    }
    setBanner(err?.message || 'Something went wrong. Check your internet and try again.');
  };

  const toAgree = () => {
    setTouched({ all: true });
    setErrors({});
    if (Object.keys(detailErrors).length) {
      const first = Object.keys(detailErrors)[0];
      document.getElementById(first === 'teamName' ? 'team-name' : first === 'sub' ? 'sub-fullName' : `p-${first}`)?.focus();
      return;
    }
    trackAction('challenge_details_done', { challenge: cfg.slug, kind: kind ?? '' });
    go('agree');
  };

  const tap = (which: keyof Taps) => () => {
    setTaps((t) => ({ ...t, [which]: true }));
    trackAction(which === 'community' ? 'challenge_community_click' : 'challenge_instagram_click', { challenge: cfg.slug, where: 'join' });
  };

  const pay = async () => {
    if (!agreed || !kind) return;
    setBusy(true);
    setBanner(null);
    try {
      if (waitlist) {
        doneRef.current = true;
        await joinWaitlist(cfg.slug, body());
        sessionStorage.removeItem(DRAFT_KEY(cfg.slug));
        router.push(`/challenge/${cfg.slug}/me?new=1`);
        return;
      }
      const order = await startPayment(cfg.slug, body());
      setHoldUntil(order.holdUntil);
      trackAction('challenge_pay_started', { challenge: cfg.slug, kind });
      // How this checkout ends (failed / closed / could not confirm) is counted once each. Tracking only:
      // nothing below changes what the person sees or what gets paid.
      const ending = createCheckoutTracker({ slug: cfg.slug, kind, track: trackAction });
      displayRazorpay({
        order_id: order.orderId,
        amount: Math.round(order.amount * 100),
        currency: order.currency,
        key: order.keyId,
        name: 'KHEL-O',
        description: `${cfg.title}: ${kind === 'team' ? 'Team of 5' : 'Solo'} entry`,
        prefill: { name: me.fullName, email: user?.email, contact: phoneDigits(me.phone) },
        onDismiss: () => {
          setBusy(false);
          ending.dismissed();
          reportLeft();
        },
        onFailed: (reason) => ending.failed(reason),
        handler: async (rsp) => {
          doneRef.current = true;
          ending.paymentReceived();
          try {
            await verifyPayment(cfg.slug, {
              razorpayOrderId: rsp.razorpay_order_id,
              razorpayPaymentId: rsp.razorpay_payment_id,
              razorpaySignature: rsp.razorpay_signature,
            });
            sessionStorage.removeItem(DRAFT_KEY(cfg.slug));
            trackAction('challenge_paid', { challenge: cfg.slug, kind });
            router.push(`/challenge/${cfg.slug}/me?new=1`);
          } catch (e) {
            const err = e as ApiError;
            setBusy(false);
            ending.verifyError(err?.code || 'unknown');
            if (err?.code === 'FULL_REFUNDED' || err?.code === 'REFUND_PENDING') {
              // Whatever the reason, no refund wording: the money is safe and a person will sort it out.
              const phone = cfg.links.supportPhone ? ` Call or WhatsApp ${cfg.links.supportPhone}.` : '';
              setBanner(`We couldn’t complete your registration. Your payment is safe and our team will sort it out. Please don’t pay again.${phone}`);
            } else {
              setBanner(err?.message || 'We couldn’t confirm your payment yet. Please check your registration status before trying again. Contact us if the amount was deducted but your registration isn’t confirmed.');
            }
          }
        },
      });
    } catch (e) {
      setBusy(false);
      fail(e);
    }
  };

  const stepNo = { account: 1, kind: 2, details: 3, agree: 4 }[step];
  const notOpenYet = !!info?.notOpenYet;
  const signupsClosed = info && !info.signupsOpen && !notOpenYet;

  return (
    <div className="min-h-screen bg-[#0A0809] text-[#F4F1EC] selection:bg-[#D0463C] selection:text-white">
      {/* The café, quietly, behind the top of the flow. */}
      <div className="relative overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cfg.media.photos[0].srcSmall} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover opacity-40" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/50 to-[#0A0809]" aria-hidden />
        <div className="relative mx-auto max-w-xl px-4 pb-6 pt-4">
          <Link
            href={step === 'account' || step === 'kind' ? `/challenge/${cfg.slug}` : '#'}
            onClick={(e) => {
              if (step === 'details') { e.preventDefault(); go(isAuthenticated ? 'kind' : 'account'); }
              if (step === 'agree') { e.preventDefault(); go('details'); }
            }}
            className="inline-flex h-11 items-center gap-1.5 rounded-full border border-white/20 bg-black/55 pl-3 pr-4 text-sm font-semibold backdrop-blur hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back
          </Link>
          <h1 className={`${fightFont.className} mt-5 text-[44px] font-bold uppercase leading-[0.85]`}>
            <span className="block">{cfg.titleTop}</span>
            <span className="block text-[30px] font-semibold tracking-[0.04em] text-[#E8675D]">{cfg.titleBottom}</span>
          </h1>
          <p className="mt-2 text-[15px] font-semibold text-[#DCD7E0]">
            {cfg.venue.name} · {cfg.edition.dateShort} · {info ? (info.maxTeams === null || (info.spotsLeft ?? 1) > 0 ? 'Sign-ups open' : 'Waitlist open') : 'Checking…'}
          </p>
          <ol className="mt-4 grid grid-cols-4 gap-1.5" aria-label={`Step ${stepNo} of 4`}>
            {['Log in', 'Choose', 'Details', waitlist ? 'Join' : 'Pay'].map((label, i) => (
              <li key={label} className="flex flex-col gap-1">
                <span className={`h-1.5 rounded-full transition-colors duration-500 ${i < stepNo ? 'bg-[#D0463C]' : 'bg-white/15'}`} />
                <span className={`text-[12px] font-semibold ${i + 1 === stepNo ? 'text-white' : 'text-[#9A94A0]'}`}>{label}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div ref={topRef} className="mx-auto min-h-[75vh] max-w-xl scroll-mt-4 px-4 pb-16">
        {notOpenYet && (
          <p className="mb-4 rounded-2xl border border-[#F2C94C]/45 bg-[#F2C94C]/10 p-4 text-[15px] text-[#FFE59A]">
            <b className="text-[#FFF1C2]">Sign-ups are not open yet.</b> They open on {info?.registrationOpensAt ? new Date(info.registrationOpensAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : 'Monday 14 Dec'}. <Link className="font-bold text-[#E8675D] underline" href={`/challenge/${cfg.slug}`}>Go back to the page</Link>
          </p>
        )}
        {signupsClosed && (
          <p className="mb-4 rounded-2xl border border-[#3A3340] bg-[#141017] p-4 text-[15px]">
            Sign-ups are closed. <Link className="font-bold text-[#E8675D] underline" href={`/challenge/${cfg.slug}/bracket`}>See the bracket</Link>
          </p>
        )}
        {waitlist && !signupsClosed && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl border border-[#F2C94C]/45 bg-[#F2C94C]/10 p-4 text-[15px] text-[#FFE59A]">
            <Hourglass className="mt-0.5 h-5 w-5 flex-shrink-0 text-[#F2C94C]" aria-hidden />
            <span>
              <b className="text-[#FFF1C2]">All teams are full for now.</b>{' '}
              We&apos;re deciding whether to open more. Join the waitlist, it&apos;s free, {cfg.edition.waitlistNote} If a team drops out, we
              message waitlisted players first.
            </span>
          </div>
        )}
        {hostBlocked && (
          <div role="alert" className="mb-4 rounded-2xl border border-[#F2C94C]/50 bg-[#241D0A] p-4 text-[15px] leading-snug text-[#F8E7B0]">
            <p className="font-semibold">{hostBlocked}</p>
            <Link href={`/challenge/${cfg.slug}`} className="mt-2 inline-block font-bold text-[#F2C94C] underline underline-offset-4">Back to the challenge page</Link>
          </div>
        )}
        {banner && (
          <p role="alert" className="mb-4 rounded-2xl border border-[#D0463C]/60 bg-[#2A1214] p-4 text-[15px] font-semibold text-[#FFC9C3]">
            {banner}
          </p>
        )}

        {/* ── 1. Log in ─────────────────────────────────────── */}
        {step === 'account' && (
          <section key="account" className="vx-step-in flex flex-col gap-4">
            <h2 className="text-[22px] font-bold">First, log in</h2>
            <p className="-mt-2 text-[15px] text-[#B4B0B8]">So your entry, QR and match time are saved to you.</p>
            {!isHydrated ? (
              <Loader2 className="h-6 w-6 animate-spin text-[#B4B0B8]" aria-label="Loading" />
            ) : (
              <AccountStep
                slug={cfg.slug}
                returnTo={`/challenge/${cfg.slug}/join${kind ? `?kind=${kind}` : ''}`}
                onDone={(who) => {
                  setMe((m) => ({ ...m, fullName: m.fullName || who.fullName, phone: m.phone || who.phone }));
                  go(kind ? 'details' : 'kind');
                }}
              />
            )}
          </section>
        )}

        {/* ── 2. Team or solo ───────────────────────────────── */}
        {step === 'kind' && !hostBlocked && (
          <section key="kind" className="vx-step-in flex flex-col gap-3">
            <h2 className="text-[22px] font-bold">How are you joining?</h2>
            <KindCard
              icon={<Users className="h-6 w-6" aria-hidden />}
              title="Team of 5"
              price={waitlist ? null : info?.priceTeam ?? 1250}
              line={waitlist
                ? 'Free to join the waitlist. If a spot opens for your team, we tell you first.'
                : `${rupees(Math.round((info?.priceTeam ?? 1250) / (info?.size ?? 5)))} per player. You pay for the team, your ${(info?.size ?? 5) - 1} friends join free with your link.`}
              badge={waitlist ? undefined : 'Best value'}
              onClick={() => { setKind('team'); go('details'); }}
            />
            <KindCard
              icon={<User className="h-6 w-6" aria-hidden />}
              title="Solo"
              price={waitlist ? null : info?.priceSolo ?? 250}
              line={waitlist ? 'Free to join the waitlist. If we open more spots, we find you a team.' : 'No team? We put you in a team that needs players.'}
              onClick={() => { setKind('solo'); go('details'); }}
            />
            {!waitlist && <p className="text-center text-sm text-[#A49EA9]">Plus a {feePct}% platform fee at payment.</p>}
          </section>
        )}

        {/* ── 3. Details ────────────────────────────────────── */}
        {step === 'details' && kind && !hostBlocked && (
          <section key="details" className="vx-step-in flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[22px] font-bold">{kind === 'team' ? 'Your team' : 'Your details'}</h2>
              {waitlist ? (
                <div className="flex gap-1.5" role="group" aria-label="How are you joining?">
                  {(['solo', 'team'] as const).map((k) => (
                    <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
                      className={`min-h-[44px] rounded-full border px-3.5 text-sm font-semibold ${kind === k ? 'border-white bg-white text-[#14110F]' : 'border-white/20 text-[#B4B0B8] hover:bg-white/5'}`}>
                      {k === 'team' ? 'Team of 5' : 'Solo'}
                    </button>
                  ))}
                </div>
              ) : (
                <button type="button" onClick={() => go('kind')} className="min-h-[44px] rounded-full px-3 text-sm font-semibold text-[#E8675D] hover:bg-white/5">
                  {kind === 'team' ? 'Team of 5' : 'Solo'} · Change
                </button>
              )}
            </div>
            {kind === 'team' && (
              <Labelled id="team-name" label="Team name" hint="3 to 20 letters or numbers. Shown on the bracket." error={shown('teamName')}>
                <input
                  id="team-name"
                  className={field}
                  maxLength={20}
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  onBlur={() => setTouched((t) => ({ ...t, teamName: true }))}
                  aria-invalid={shown('teamName') ? true : undefined}
                  aria-describedby={shown('teamName') ? 'team-name-err' : 'team-name-hint'}
                />
              </Labelled>
            )}
            {returning && (
              <p role="status" className="rounded-xl border border-[#F2C94C]/40 bg-[#F2C94C]/10 px-3.5 py-3 text-[14.5px] leading-snug text-[#F6E7B4]">
                <b className="text-[#F2C94C]">Welcome back!</b> We filled this in from your last KHEL-O challenge. Just check your <b>current rank</b> and update it if it changed.
              </p>
            )}
            {kind === 'team' && <p className="-mb-1 text-[15px] font-bold text-[#F2C94C]">You (the captain)</p>}
            <PlayerFields
              value={me}
              onChange={setMe}
              rankNote={returning ? 'Still the same? Update it if your rank changed.' : undefined}
              solo={kind === 'solo'}
              errors={Object.fromEntries((['fullName', 'phone', 'riotId', 'rank', 'instagram'] as const).map((k) => [k, shown(k)]))}
              onBlurField={(k) => setTouched((t) => ({ ...t, [k]: true }))}
            />
            {kind === 'team' && (
              <div className="rounded-2xl border border-[#2C2530] bg-[#141017] p-4">
                <p className="text-[15px] font-bold">Your {(info?.size ?? 5) - 1} teammates</p>
                <p className="mt-1 text-[14px] leading-snug text-[#B4B0B8]">
                  {waitlist
                    ? 'If we open a spot for your team, you get a link to send them on WhatsApp. They fill their own details.'
                    : 'After you pay, you get a link. Send it to them on WhatsApp and they fill their own details. Free for them.'}
                </p>
                {!withSub ? (
                  <button type="button" onClick={() => setWithSub(true)} className="mt-3 min-h-[44px] text-[15px] font-bold text-[#E8675D]">
                    + Add a substitute (optional)
                  </button>
                ) : (
                  <div className="mt-4 flex flex-col gap-3 border-t border-[#2C2530] pt-4">
                    <div className="flex items-center justify-between">
                      <p className="text-[15px] font-bold">Substitute</p>
                      <button type="button" onClick={() => { setWithSub(false); setSub({ fullName: '', riotId: '', phone: '' }); }} className="min-h-[44px] px-2 text-sm font-semibold text-[#B4B0B8]">
                        Remove
                      </button>
                    </div>
                    <Labelled id="sub-fullName" label="Name">
                      <input id="sub-fullName" className={field} value={sub.fullName} onChange={(e) => setSub({ ...sub, fullName: e.target.value })} />
                    </Labelled>
                    <Labelled id="sub-riot" label="Riot ID">
                      <input id="sub-riot" className={field} placeholder="Name#TAG" autoCapitalize="off" spellCheck={false} value={sub.riotId} onChange={(e) => setSub({ ...sub, riotId: e.target.value })} />
                    </Labelled>
                    <Labelled id="sub-phone" label="WhatsApp number">
                      <input id="sub-phone" className={`${field} tabular-nums`} inputMode="numeric" maxLength={14} value={sub.phone} onChange={(e) => setSub({ ...sub, phone: e.target.value })} />
                    </Labelled>
                    {shown('sub') && <p role="alert" className="text-[13px] font-medium text-[#FF9C93]">{shown('sub')}</p>}
                  </div>
                )}
              </div>
            )}
            <PrimaryButton onClick={toAgree}>Next</PrimaryButton>
          </section>
        )}

        {/* ── 4. Community, Instagram, the one tick, pay ─────── */}
        {step === 'agree' && kind && !hostBlocked && (
          <section key="agree" className="vx-step-in flex flex-col gap-4">
            <h2 className="text-[22px] font-bold">Last step</h2>
            <p className="-mt-2 text-[15px] text-[#B4B0B8]">
              <b className="text-white">Joining the KHEL-O WhatsApp community is required.</b> Match times, the draw and any change on the day are shared there first.
            </p>
            <TapButton href={cfg.links.communityInvite} done={taps.community} onTap={tap('community')} tone="whatsapp" icon={<WhatsAppIcon className="h-7 w-7 text-[#25D366]" />}>
              Join the KHEL-O community <span className="ml-1 rounded bg-[#25D366]/20 px-1.5 py-0.5 align-middle text-[11px] font-bold uppercase tracking-wide text-[#9BF0B9]">Required</span>
            </TapButton>
            <p className="mt-1 text-[14px] leading-snug text-[#B4B0B8]">Follow us on Instagram too. Every follow helps us bring more challenges like this to Hyderabad.</p>
            <TapButton href={instaUrl(cfg.links.kheloInstagramHandle)} done={taps.instaKhelo} onTap={tap('instaKhelo')} tone="instagram" icon={<Instagram className="h-6 w-6" />}>
              Follow Khelo on Instagram
            </TapButton>
            {cfg.venue.instagramHandle && (
              <TapButton href={instaUrl(cfg.venue.instagramHandle)} done={taps.instaVenue} onTap={tap('instaVenue')} tone="instagram" icon={<Instagram className="h-6 w-6" />}>
                Follow {cfg.venue.shortName} on Instagram
              </TapButton>
            )}

            <div className="mt-2 rounded-2xl border border-[#2C2530] bg-[#141017] p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[16px] font-bold">{kind === 'team' ? `Team of 5 · ${teamName.trim()}` : 'Solo entry'}</span>
                <span className={`${fightFont.className} text-[36px] font-bold leading-none`}>{waitlist ? 'Free' : rupees(total)}</span>
              </div>
              {waitlist ? (
                <p className="mt-1 text-[14px] text-[#B4B0B8]">Waitlist: you pay only if we offer you a spot.</p>
              ) : (
                <div className="mt-2 flex flex-col gap-1 text-[14px] text-[#B4B0B8]">
                  <div className="flex items-center justify-between"><span>Entry</span><span>{rupees(price)}</span></div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5">Platform fee ({feePct}%) <FeeTip percent={feePct} /></span>
                    <span>{rupees(fee)}</span>
                  </div>
                </div>
              )}
            </div>

            <p className="flex items-start gap-2.5 rounded-xl border border-[#E8675D]/50 bg-[#D0463C]/15 p-3 text-[14px] leading-snug">
              <MapPin className="mt-0.5 h-4 w-4 flex-none text-[#E8675D]" aria-hidden />
              <span>Played in person at {cfg.venue.name}, Gachibowli. Your whole team needs to be there on {istDay(cfg.dates.firstMatch).replace(',', '')}.</span>
            </p>

            <Tick checked={agreed} onChange={setAgreed}>
              {cfg.agreeLine}{' '}
              <Link href={`/challenge/${cfg.slug}#rules`} className="font-semibold text-[#E8675D] underline" target="_blank">
                Read the rules
              </Link>
            </Tick>

            <PrimaryButton busy={busy} disabled={!agreed || !!signupsClosed || !taps.community || !!hostBlocked} onClick={pay}>
              {waitlist ? 'Join the waitlist' : kind === 'team' ? `Pay ${rupees(total)} and lock your team` : `Pay ${rupees(total)} and get a team`}
            </PrimaryButton>
            {!agreed && <p className="-mt-2 text-center text-[13px] text-[#A49EA9]">Tick the box to continue.</p>}
            {agreed && !taps.community && <p className="-mt-2 text-center text-[13px] text-[#F2C94C]">Tap “Join the KHEL-O community” above first. That is where we send your match time.</p>}
            {holdUntil && busy && !waitlist && (
              <p className="text-center text-[13px] text-[#F2C94C]">We&apos;re holding your spot for 10 minutes while you pay.</p>
            )}
            <p className="flex items-center justify-center gap-1.5 text-[13px] text-[#A49EA9]">
              <ShieldCheck className="h-4 w-4" aria-hidden /> Safe payment by Razorpay. UPI, cards and wallets.
            </p>
          </section>
        )}
      </div>

      <TeamFooter cfg={cfg} />

      <MockPaymentModal
        isOpen={mockModalState?.isOpen || false}
        orderId={mockModalState?.orderId || ''}
        amount={mockModalState?.amount || 0}
        onSuccess={mockModalState?.onSuccess || (() => {})}
        onFailure={mockModalState?.onFailure || (() => {})}
        onClose={mockModalState?.onClose || (() => {})}
      />
    </div>
  );
}

function PrimaryButton({ children, busy = false, disabled = false, onClick, type = 'button' }: {
  children: React.ReactNode; busy?: boolean; disabled?: boolean; onClick?: () => void; type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={busy || disabled}
      className="vx-corner flex h-[58px] w-full items-center justify-center gap-2 bg-[#D0463C] text-[18px] font-bold text-white shadow-[0_10px_30px_-10px_rgba(208,70,60,0.8)] transition-colors hover:bg-[#B93C33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:cursor-not-allowed disabled:bg-[#4A2A2A] disabled:text-[#C9A8A4] disabled:shadow-none"
    >
      {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Working" /> : <>{children}<ChevronRight className="h-5 w-5" aria-hidden /></>}
    </button>
  );
}

function KindCard({ icon, title, price, line, badge, onClick }: { icon: React.ReactNode; title: string; price: number | null; line: string; badge?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`vx-corner relative flex w-full items-center gap-4 p-4 text-left transition-colors hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
        badge ? 'bg-gradient-to-br from-[#2A1214] to-[#141017] ring-1 ring-inset ring-[#D0463C]/60' : 'bg-[#141017] ring-1 ring-inset ring-[#2A2530]'
      }`}
    >
      {badge && <span className="absolute right-0 top-0 bg-[#F2C94C] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#1A1306]">{badge}</span>}
      <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl bg-[#D0463C]/15 text-[#E8675D]">{icon}</span>
      <span className="flex-1">
        <span className="flex items-baseline gap-2">
          <span className="text-[18px] font-bold">{title}</span>
          {price !== null && <span className={`${fightFont.className} text-[30px] font-bold leading-none`}>{rupees(price)}</span>}
        </span>
        <span className="mt-1 block text-[14px] leading-snug text-[#B4B0B8]">{line}</span>
      </span>
      <ChevronRight className="h-5 w-5 flex-shrink-0 text-[#B4B0B8]" aria-hidden />
    </button>
  );
}
