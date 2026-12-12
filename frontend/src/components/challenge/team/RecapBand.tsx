'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, Check, ChevronRight } from 'lucide-react';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { ThumbGrid } from '@/components/community/EventPhotos';
import { VALORANT_PHOTOS, VALORANT_RESULT } from '@/challenges/valorant-5v5-xqz-result';
import { trackAction } from '@/lib/api/analyticsEvents';
import type { TeamChallengeConfig } from '@/challenges/types';
import { countdownParts, rupees, useNow } from './ui';

export type RecapState = {
  /** Before the opening time: nobody can register yet. */
  notOpenYet: boolean;
  open: boolean;
  full: boolean;
  inIt: boolean;
  max: number;
  teams: number;
  /** Players in teams plus solo players waiting for a team. */
  everyone: number;
  solos: number;
  opensAt: string | null;
  closesAt: string;
  perPlayer: number;
  teamPrice: number;
  soloPrice: number;
  teamHref: string;
  soloHref: string;
  remindHref: string;
  myHref: string | null;
};

/**
 * The part of the page that sells the second edition: what you missed last time (a wide clip + real photos),
 * how big this one is, the 16 slots filling up, and the two days. Everything here is either a real fact
 * about Open #1 (result file) or a fact of Open #2 (config). No invented numbers.
 */
export function RecapBand({ cfg, st }: { cfg: TeamChallengeConfig; st: RecapState }) {
  const L = cfg.launch;
  if (!L) return null;
  return (
    <>
      <LastTime cfg={cfg} st={st} />
      <TheField cfg={cfg} st={st} />
      <TwoDays cfg={cfg} />
    </>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.16em] text-[#E8675D]">
      <span className="h-[3px] w-6 bg-[#D0463C]" aria-hidden />
      {children}
    </p>
  );
}

const H2 = `${fightFont.className} mt-1 text-[clamp(32px,9vw,52px)] font-bold uppercase leading-[0.92]`;

/* ── 1. What you missed ─────────────────────────────────────────────── */
export function LastTime({ cfg, st }: { cfg: TeamChallengeConfig; st: RecapState }) {
  const L = cfg.launch!;
  const vid = useRef<HTMLVideoElement>(null);
  const [reduced, setReduced] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    try { setReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { /* fine */ }
  }, []);
  // The clip only plays while it is on screen (saves data and battery on phones).
  useEffect(() => {
    const el = vid.current;
    if (!el || reduced || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) el.play().catch(() => undefined);
      else el.pause();
    }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, [reduced]);
  const toggle = () => {
    const el = vid.current;
    if (!el) return;
    if (el.paused) { el.play().catch(() => undefined); setPaused(false); } else { el.pause(); setPaused(true); }
    trackAction('challenge_recap_toggle', { challenge: cfg.slug });
  };

  return (
    <section className="relative border-t border-[#2A2530] bg-[#0A0809] px-4 py-8 md:py-12" aria-labelledby="lasttime-h">
      <div className="mx-auto max-w-xl md:max-w-6xl md:px-4">
        <div className="grid gap-6 md:grid-cols-[minmax(0,330px)_1fr] md:items-start md:gap-12">
          <div className="relative mx-auto w-full max-w-[300px] overflow-hidden bg-black ring-1 ring-white/15 vx-corner md:max-w-none">
            <div className="relative aspect-[9/16] w-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={L.recap.poster} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" />
              {!reduced && (
                <video
                  ref={vid}
                  src={L.recap.video}
                  poster={L.recap.poster}
                  muted
                  loop
                  playsInline
                  preload="none"
                  aria-label="Highlights from Open #1 at XQZ"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/85 to-transparent" aria-hidden />
              <span className="absolute left-3 top-3 inline-flex items-center gap-2 bg-black/65 px-2.5 py-1 text-[11.5px] font-bold uppercase tracking-[0.14em] backdrop-blur">
                <span className="vx-live-dot h-2 w-2 rounded-full bg-[#FF4A4A]" aria-hidden /> {L.recap.label}
              </span>
              <span className="pointer-events-none absolute inset-x-3 bottom-3 text-[12.5px] font-semibold text-white/85">
                {paused ? 'Tap to play' : 'Tap to pause'}
              </span>
              {['left-2.5 top-2.5 border-l-2 border-t-2', 'right-2.5 top-2.5 border-r-2 border-t-2', 'left-2.5 bottom-2.5 border-b-2 border-l-2', 'right-2.5 bottom-2.5 border-b-2 border-r-2'].map((c) => (
                <span key={c} className={`pointer-events-none absolute h-4 w-4 border-[#F2C94C] ${c}`} aria-hidden />
              ))}
              {!reduced && (
                <button
                  type="button"
                  onClick={toggle}
                  aria-label={paused ? 'Play the Open #1 clip' : 'Pause the Open #1 clip'}
                  className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80"
                />
              )}
            </div>
          </div>

          <div>
            <Eyebrow>You missed this</Eyebrow>
            <h2 id="lasttime-h" className={H2}>
              Open #1 was <span className="text-[#E8675D]">packed.</span><br className="hidden md:block" /> #2 is bigger.
            </h2>
            <p className="mt-3 max-w-[52ch] text-[15.5px] leading-snug text-[#DCD7E0]">{L.recap.caption} {L.lastTime}</p>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <Podium label="Champions" name={VALORANT_RESULT.champions.label} photo={VALORANT_RESULT.champions.photo} alt={VALORANT_RESULT.champions.alt} gold />
              <Podium label="Runners-up" name={VALORANT_RESULT.runnersUp.label} photo={VALORANT_RESULT.runnersUp.photo} alt={VALORANT_RESULT.runnersUp.alt} />
            </div>
            <RegisterBlock cfg={cfg} st={st} where="lasttime" />
          </div>
        </div>

        <ThumbGrid photos={VALORANT_PHOTOS} label="Open #1 photos" limit={6} cols="grid-cols-3 md:grid-cols-6" className="mt-5" />
        <Link
          href="/community/recap/valorant-5v5-xqz"
          onClick={() => trackAction('challenge_recap_open', { challenge: cfg.slug })}
          className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-[14.5px] font-semibold text-[#F2C94C] underline decoration-[#F2C94C]/50 underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          See every photo from Open #1 <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    </section>
  );
}

function Podium({ label, name, photo, alt, gold = false }: { label: string; name: string; photo: string; alt: string; gold?: boolean }) {
  return (
    <figure className="relative aspect-[4/3] overflow-hidden bg-[#141017] ring-1 ring-white/10 vx-corner-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo} alt={alt} loading="lazy" decoding="async" className="h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" aria-hidden />
      <figcaption className="absolute inset-x-2.5 bottom-2 flex flex-col">
        <span className={`text-[11px] font-bold uppercase tracking-[0.16em] ${gold ? 'text-[#F2C94C]' : 'text-white/70'}`}>{label}</span>
        <span className={`${fightFont.className} text-[clamp(22px,6vw,30px)] font-bold uppercase leading-none`}>{name}</span>
      </figcaption>
    </figure>
  );
}

/* ── 2. How big, and how many slots are left ────────────────────────── */
export function TheField({ cfg, st }: { cfg: TeamChallengeConfig; st: RecapState }) {
  const L = cfg.launch!;
  const now = useNow();
  const target = st.notOpenYet && st.opensAt ? st.opensAt : st.closesAt;
  const { d, h, m, s, ready } = countdownParts(target, now);
  const taken = Math.min(st.teams, st.max);
  const left = Math.max(st.max - taken, 0);
  const few = st.open && !st.full && left > 0 && left <= 4;
  const clock = ready ? `${String(d).padStart(2, '0')}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s` : '--';

  return (
    <section className="border-t border-[#2A2530] bg-[#0E0B10] px-4 py-8 md:py-12" aria-labelledby="field-h">
      <div className="mx-auto max-w-xl md:max-w-6xl md:px-4">
        <div className="grid gap-8 md:grid-cols-[1fr_1.1fr] md:items-start md:gap-14">
          <div>
            <Eyebrow>The field</Eyebrow>
            <h2 id="field-h" className={H2}>
              {st.notOpenYet ? <>16 slots. <span className="text-[#E8675D]">Opens {opensLabel(st.opensAt)}.</span></> : st.full ? <>All 16 slots <span className="text-[#E8675D]">are taken.</span></> : <>16 slots. <span className="text-[#E8675D]">Grab yours.</span></>}
            </h2>
            <dl className="mt-4 grid grid-cols-4 border-y border-white/15">
              {L.field.map((f) => (
                <div key={f.label} className="border-l border-white/15 py-3 pl-3 first:border-l-0 first:pl-0">
                  <dd className={`${fightFont.className} text-[clamp(36px,10vw,56px)] font-bold leading-[0.85] text-[#F4F1EC]`}>{f.value}</dd>
                  <dt className="mt-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white/60">{f.label}</dt>
                </div>
              ))}
            </dl>
            <p className="mt-4 max-w-[46ch] text-[15px] leading-snug text-[#C4BFC8]">
              Any rank. Bring your team or come solo and we make you one. No Riot check, no photo ID.
            </p>
          </div>

          <div>
            {/* Slot wall: one tile per team slot. */}
            <ol className="grid grid-cols-4 gap-2 sm:grid-cols-8 md:grid-cols-4" aria-label={`${taken} of ${st.max} team slots taken`}>
              {Array.from({ length: st.max }, (_, i) => {
                const lit = i < taken;
                return (
                  <li
                    key={i}
                    className={`vx-corner-sm relative flex aspect-[5/4] flex-col items-center justify-center ${
                      lit ? 'bg-[#D0463C] text-white' : st.notOpenYet ? 'bg-[#16121A] text-white/35 ring-1 ring-inset ring-white/10' : 'bg-[#16121A] text-white/55 ring-1 ring-inset ring-[#D0463C]/35'
                    }`}
                  >
                    <span className={`${fightFont.className} text-[22px] font-bold leading-none tabular-nums`}>{String(i + 1).padStart(2, '0')}</span>
                    {lit ? <Check className="mt-0.5 h-3.5 w-3.5 vx-tick" aria-hidden /> : <span className="mt-0.5 text-[9.5px] font-bold uppercase tracking-[0.14em]">{st.notOpenYet ? 'Soon' : 'Open'}</span>}
                  </li>
                );
              })}
            </ol>

            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1" aria-live="polite">
              <p className="text-[15px] font-semibold">
                {st.notOpenYet
                  ? 'Sign-ups open soon'
                  : st.full ? 'All teams are full. Join the free waitlist.'
                  : st.everyone > 0 ? <><b>{st.everyone} {st.everyone === 1 ? 'player is' : 'players are'} in</b>{st.solos > 0 ? ` · ${st.solos} solo` : ''}</> : 'Be the first team in'}
              </p>
              <p className={`text-[14px] font-bold text-[#F2C94C] ${few ? 'animate-pulse motion-reduce:animate-none' : ''}`}>
                {st.notOpenYet ? '' : st.full ? 'Waitlist open' : few ? `Only ${left} left` : `${left} of ${st.max} left`}
              </p>
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-3 bg-black/45 px-3 py-2.5 ring-1 ring-inset ring-white/10">
              <span className="text-[13px] font-semibold text-white/75">{st.notOpenYet ? 'Sign-ups open in' : st.open ? 'Sign-ups close in' : 'Sign-ups are closed'}</span>
              {(st.notOpenYet || st.open) && (
                <span className={`${fightFont.className} whitespace-nowrap text-[clamp(19px,5.6vw,24px)] font-bold leading-none tabular-nums`} role="timer" aria-live="off">{clock}</span>
              )}
            </div>

            <RegisterBlock cfg={cfg} st={st} where="field" />
          </div>
        </div>
      </div>
    </section>
  );
}

function opensLabel(iso: string | null): string {
  if (!iso) return 'Mon 14 Dec';
  return new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).replace(',', '');
}

/** The one decision, repeated where people are convinced: team, solo, or "remind me" before it opens. */
export function RegisterBlock({ cfg, st, where }: { cfg: TeamChallengeConfig; st: RecapState; where: string }) {
  const track = (kind: string) => trackAction('challenge_signup_started', { challenge: cfg.slug, where, kind });
  if (st.inIt && st.myHref) {
    return (
      <Link href={st.myHref} className="vx-corner mt-3 flex min-h-[56px] items-center justify-center gap-2 bg-[#13221A] px-4 text-[17px] font-bold text-[#9BF0B9] ring-1 ring-inset ring-[#25D366]/40">
        <Check className="h-5 w-5" aria-hidden /> You&apos;re in. Open my entry
      </Link>
    );
  }
  if (st.notOpenYet) {
    return (
      <div className="mt-3 grid gap-2">
        <Link
          href={st.remindHref}
          onClick={() => trackAction('challenge_remind_me', { challenge: cfg.slug, where })}
          className="vx-corner group flex min-h-[60px] items-center justify-center gap-2.5 bg-[#D0463C] px-4 text-white shadow-[0_14px_34px_-14px_rgba(208,70,60,0.9)] transition-colors hover:bg-[#B93C33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        >
          <Bell className="h-5 w-5" aria-hidden />
          <span className={`${fightFont.className} text-[26px] font-bold uppercase leading-none tracking-[0.05em]`}>Tell me the minute it opens</span>
        </Link>
        <p className="text-center text-[13px] text-white/70">{rupees(st.perPlayer)} per player. Teams of 5, or come solo.</p>
      </div>
    );
  }
  if (!st.open) return null;
  if (st.full) {
    return (
      <Link href={`${st.teamHref.split('?')[0]}?waitlist=1`} className="vx-corner mt-3 flex min-h-[56px] items-center justify-center bg-[#D0463C] px-4 text-[18px] font-bold text-white hover:bg-[#B93C33]">
        Join the free waitlist
      </Link>
    );
  }
  return (
    <div className="mt-3 grid gap-2">
      <Link
        href={st.teamHref}
        data-sfx="primary"
        onClick={() => track('team')}
        className="vx-corner group flex min-h-[60px] items-stretch bg-[#D0463C] text-white shadow-[0_14px_34px_-14px_rgba(208,70,60,0.9)] transition-colors hover:bg-[#B93C33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
      >
        <span className="flex flex-1 flex-col justify-center px-4 py-2">
          <span className={`${fightFont.className} whitespace-nowrap text-[clamp(21px,6vw,28px)] font-bold uppercase leading-[0.9] tracking-[0.03em]`}>Register your team</span>
          <span className="text-[13px] font-semibold text-white/85">{rupees(st.perPlayer)} per player · friends join free</span>
        </span>
        <span className={`${fightFont.className} flex items-center gap-0.5 bg-black/20 pl-3 pr-4 text-[30px] font-bold leading-none`}>
          {rupees(st.teamPrice)}
          <ChevronRight className="h-6 w-6 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
        </span>
      </Link>
      <Link
        href={st.soloHref}
        onClick={() => track('solo')}
        className="flex min-h-[48px] items-center justify-between gap-2 rounded-xl border border-white/25 bg-black/40 px-4 text-white transition-colors hover:border-white/45 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        <span className="min-w-0 text-[15.5px] font-bold leading-tight">No team? Join solo<span className="block text-[12.5px] font-semibold text-white/70">We make you one</span></span>
        <span className={`${fightFont.className} text-[24px] font-bold leading-none`}>{rupees(st.soloPrice)}</span>
      </Link>
    </div>
  );
}

/* ── 3. The two days ────────────────────────────────────────────────── */
function TwoDays({ cfg }: { cfg: TeamChallengeConfig }) {
  const L = cfg.launch!;
  return (
    <section className="border-t border-[#2A2530] bg-[#0A0809] px-4 py-8 md:py-12" aria-labelledby="days-h">
      <div className="mx-auto max-w-xl md:max-w-6xl md:px-4">
        <Eyebrow>The plan</Eyebrow>
        <h2 id="days-h" className={H2}>Two days. <span className="text-[#E8675D]">One champion.</span></h2>
        <DayCards cfg={cfg} />
      </div>
    </section>
  );
}

export function DayCards({ cfg }: { cfg: TeamChallengeConfig }) {
  const L = cfg.launch!;
  return (
    <>
        <div className="mt-2 grid gap-3 md:grid-cols-2 md:gap-5">
          {L.days.map((day, di) => (
            <div key={day.day} className="vx-corner bg-[#141017] p-4 ring-1 ring-inset ring-[#2A2530] md:p-5">
              <p className="flex items-baseline gap-3">
                <span className={`${fightFont.className} text-[34px] font-bold uppercase leading-none`}>{day.day}</span>
                <span className={`${fightFont.className} text-[22px] font-semibold uppercase leading-none text-[#F2C94C]`}>{day.date}</span>
              </p>
              <ol className="relative mt-3 flex flex-col">
                <span className="absolute bottom-3 left-[5px] top-3 w-px bg-gradient-to-b from-[#F2C94C] via-[#D0463C] to-[#2A2530]" aria-hidden />
                {day.steps.map((stp, i) => {
                  const last = di === L.days.length - 1 && i === day.steps.length - 1;
                  return (
                    <li key={stp.time + stp.text} className="relative grid grid-cols-[11px_64px_1fr] items-baseline gap-x-3 py-2">
                      <span className={`relative top-[-2px] h-[11px] w-[11px] rotate-45 ${last ? 'bg-[#D0463C]' : i === 0 ? 'bg-[#F2C94C]' : 'border border-[#D0463C] bg-[#141017]'}`} aria-hidden />
                      <span className={`${fightFont.className} text-[24px] font-semibold leading-none tabular-nums text-[#F2C94C]`}>{stp.time}</span>
                      <span className={`text-[15.5px] leading-snug ${last ? 'font-bold text-white' : 'font-semibold'}`}>{stp.text}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[13.5px] text-[#A49EA9]">Times are when each wave starts. Two matches run at the same time on Saturday.</p>
    </>
  );
}
