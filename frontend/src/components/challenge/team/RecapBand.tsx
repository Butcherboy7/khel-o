'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, Check, ChevronRight, ChevronLeft } from 'lucide-react';
import { fightFont } from '@/components/challenge/ChallengeHero';
import { PhotoViewer } from '@/components/customer/PhotoViewer';
import { VALORANT_PHOTOS, VALORANT_RESULT } from '@/challenges/valorant-5v5-xqz-result';
import { trackAction } from '@/lib/api/analyticsEvents';
import { sfx } from '@/lib/vxSound';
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
export function LastTime({ cfg, st, onPhotosDone }: { cfg: TeamChallengeConfig; st: RecapState; onPhotosDone?: () => void }) {
  const L = cfg.launch!;
  const vid = useRef<HTMLVideoElement>(null);
  const [reduced, setReduced] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    try { const r = window.matchMedia('(prefers-reduced-motion: reduce)').matches; setReduced(r); if (r) setPaused(true); } catch { /* fine */ }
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
  const [sound, setSound] = useState(false);
  const [podiumOpen, setPodiumOpen] = useState<number | null>(null);
  const toggle = () => {
    const el = vid.current;
    if (!el) return;
    if (el.paused) { el.play().catch(() => undefined); setPaused(false); } else { el.pause(); setPaused(true); }
    trackAction('challenge_recap_toggle', { challenge: cfg.slug });
  };
  const toggleSound = () => {
    const el = vid.current;
    if (!el) return;
    const next = !sound;
    el.muted = !next;
    if (next) { el.volume = 1; el.play().catch(() => undefined); setPaused(false); }
    setSound(next);
    trackAction('challenge_recap_sound', { challenge: cfg.slug, on: next });
  };
  const fullscreen = () => {
    const el = vid.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!el) return;
    try {
      if (el.requestFullscreen) void el.requestFullscreen();
      else el.webkitEnterFullscreen?.();
    } catch { /* fine */ }
  };
  const pill = 'inline-flex min-h-[44px] items-center gap-2 bg-black/70 px-3.5 text-[13px] font-bold uppercase tracking-[0.14em] text-white backdrop-blur focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80';

  return (
    <section className="relative border-t border-[#2A2530] bg-[#0A0809] px-4 py-8 md:py-12" aria-labelledby="lasttime-h">
      <div className="mx-auto max-w-3xl md:max-w-6xl md:px-4">
        <Eyebrow>KHEL-O × VALO 1.0</Eyebrow>
        <h2 id="lasttime-h" className={H2}>
          You missed <span className="text-[#FF4655]">1.0.</span> Don&apos;t miss <span className="text-[#FF4655]">2.0.</span>
        </h2>

        {/* The film: wide (16:9) on every screen, with sound on tap. */}
        <div className="relative mt-4 w-full overflow-hidden bg-black ring-1 ring-white/15 vx-corner">
          <div className="relative aspect-video w-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={L.recap.poster} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" />
            <video
              ref={vid}
              src={L.recap.video}
              poster={L.recap.poster}
              muted
              loop
              playsInline
              preload="metadata"
              aria-label="Film of KHEL-O × VALO 1.0 at XQZ"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <button
              type="button"
              onClick={toggle}
              aria-label={paused ? 'Play the film' : 'Pause the film'}
              className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80"
            />
            {paused && (
              <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/30">
                <span className="grid h-16 w-16 place-items-center rounded-full bg-[#FF4655] text-white" aria-hidden>
                  <svg viewBox="0 0 24 24" className="ml-1 h-7 w-7 fill-current"><path d="M8 5v14l11-7z" /></svg>
                </span>
              </span>
            )}
            <div className="absolute right-2.5 top-2.5 flex gap-2">
              <button type="button" onClick={toggleSound} aria-pressed={sound} className={`${pill} ${sound ? '' : 'animate-pulse'}`}>
                <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M11 5 6 9H3v6h3l5 4z" />
                  {sound ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="m16 9 5 6m0-6-5 6" />}
                </svg>
                {sound ? 'Sound on' : 'Tap for sound'}
              </button>
              <button type="button" onClick={fullscreen} aria-label="Full screen" className={`${pill} !px-3`}>
                <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                </svg>
              </button>
            </div>
            {['left-2.5 bottom-2.5 border-b-2 border-l-2', 'right-2.5 bottom-2.5 border-b-2 border-r-2'].map((c) => (
              <span key={c} className={`pointer-events-none absolute h-4 w-4 border-[#FF4655] ${c}`} aria-hidden />
            ))}
          </div>
        </div>

        <p className="mt-3 max-w-[60ch] text-[15.5px] leading-snug text-[#DCD7E0]">{L.recap.caption} {L.lastTime}</p>

        <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start md:gap-8">
          <div className="grid grid-cols-2 gap-2.5">
            <Podium label="Champions" name={VALORANT_RESULT.champions.label} photo={VALORANT_RESULT.champions.photo} alt={VALORANT_RESULT.champions.alt} gold tilt={-2.5} onOpen={() => setPodiumOpen(0)} />
            <Podium label="Runners-up" name={VALORANT_RESULT.runnersUp.label} photo={VALORANT_RESULT.runnersUp.photo} alt={VALORANT_RESULT.runnersUp.alt} tilt={2.5} onOpen={() => setPodiumOpen(1)} />
            {podiumOpen !== null && <PhotoViewer images={[VALORANT_RESULT.champions.photo, VALORANT_RESULT.runnersUp.photo]} index={podiumOpen} onIndex={setPodiumOpen} onClose={() => setPodiumOpen(null)} label="Open #1 podium" />}
          </div>
          <RegisterBlock cfg={cfg} st={st} where="lasttime" />
        </div>

        <PolaroidWall onDone={onPhotosDone} nextLabel="Next: sign up for 2.0" />
        <Link
          href="/community/recap/valorant-5v5-xqz"
          onClick={() => trackAction('challenge_recap_open', { challenge: cfg.slug })}
          className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-[14.5px] font-semibold text-[#F2C94C] underline decoration-[#F2C94C]/50 underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          See every photo from 1.0 <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    </section>
  );
}

const TILT = [-3, 2.5, -2, 3, -2.5, 2];

function Podium({ label, name, photo, alt, gold = false, onOpen, tilt = 0 }: { label: string; name: string; photo: string; alt: string; gold?: boolean; onOpen: () => void; tilt?: number }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open the photo of ${name}`}
      style={{ transform: `rotate(${tilt}deg)` }}
      className="group bg-[#ECE8E1] p-2 pb-0 text-left shadow-[0_14px_26px_-10px_rgba(0,0,0,0.85)] transition-transform duration-200 hover:!rotate-0 hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4655]"
    >
      <span className="relative block aspect-[4/3] overflow-hidden bg-[#0F1923]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo} alt={alt} loading="lazy" decoding="async" className="h-full w-full object-cover" />
      </span>
      <span className="relative block px-0.5 pb-2 pt-2">
        <span className={`absolute left-0.5 top-0 h-[3px] w-8 ${gold ? 'bg-[#F2C94C]' : 'bg-[#FF4655]'}`} aria-hidden />
        <span className="mt-0.5 block text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#5A4A44]">{label}</span>
        <span className={`${fightFont.className} block text-[clamp(22px,6vw,28px)] font-bold uppercase leading-none text-[#0F1923]`}>{name}</span>
      </span>
    </button>
  );
}

/**
 * Open #1 photos as Polaroids, dealt onto the table one after another when the wall comes into view
 * (same slap + sound as the hero reel). Tap while they are landing = the next one lands now.
 * Once all are down, tap one to open it big; after a short "Next" bar, the page moves on (onDone),
 * unless the person scrolled, opened a photo or pressed "Stay here". Reduced motion: all shown, no timer.
 */
const DEAL_MS = 750;
const NEXT_MS = 2600;

function PolaroidWall({ onDone, nextLabel }: { onDone?: () => void; nextLabel?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const shown = VALORANT_PHOTOS.slice(0, 12);
  const N = shown.length;
  const wall = useRef<HTMLDivElement>(null);
  const [dealt, setDealt] = useState(0);
  const dealtRef = useRef(0);
  const [still, setStill] = useState(false);
  const [seen, setSeen] = useState(false);
  const seenRef = useRef(false);
  const [jolt, setJolt] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const finished = useRef(false);
  const stay = useRef(false); // "Stay here" or a photo opened: never move on by itself
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    let rm = false;
    try { rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* fine */ }
    if (rm) { setStill(true); dealtRef.current = N; setDealt(N); finished.current = true; }
  }, [N]);

  useEffect(() => {
    const el = wall.current;
    if (!el || typeof IntersectionObserver === 'undefined') { seenRef.current = true; setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => { seenRef.current = e.isIntersecting; setSeen(e.isIntersecting); }, { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const dealNext = () => {
    if (dealtRef.current >= N) return;
    dealtRef.current += 1;
    setDealt(dealtRef.current);
    setJolt(true);
    window.setTimeout(() => setJolt(false), 300);
    window.setTimeout(() => sfx('hit'), 185); // the print lands ~0.19 s into its drop
  };

  // Deal the next print while no photo is open, but only once its spot is on screen: on a phone the wall is
  // taller than the screen, so prints keep landing as the person swipes down instead of off-screen.
  // Each new print (or tap) restarts the wait.
  useEffect(() => {
    if (still || !seen || open !== null || dealt >= N) return;
    let t = 0;
    const tryDeal = () => {
      const cell = wall.current?.children[dealtRef.current] as HTMLElement | undefined;
      const r = cell?.getBoundingClientRect();
      if (!r || r.top < window.innerHeight - Math.min(120, r.height * 0.4)) dealNext();
      else t = window.setTimeout(tryDeal, 200); // waiting for a scroll
    };
    t = window.setTimeout(tryDeal, dealt === 0 ? 250 : DEAL_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still, seen, open, dealt, N]);

  // All down: show the "Next" bar once, then move on only if the person is still just watching.
  useEffect(() => {
    if (still || dealt < N || finished.current || !doneRef.current) return;
    finished.current = true;
    setLeaving(true);
    const t = window.setTimeout(() => {
      setLeaving(false);
      // Scrolling a little is normal on a phone; only scrolling the wall out of view (or Stay here) cancels.
      if (!stay.current && seenRef.current && document.visibilityState === 'visible') {
        trackAction('challenge_wall_auto_next', {});
        doneRef.current?.();
      }
    }, NEXT_MS);
    return () => window.clearTimeout(t);
  }, [still, dealt, N]);

  // Own pace: back one, forward one, or all at once. The auto-deal keeps going from wherever they leave it.
  const dealPrev = () => {
    if (dealtRef.current <= 1) return;
    dealtRef.current -= 1;
    setDealt(dealtRef.current);
    sfx('back');
  };
  const dealAll = () => {
    if (dealtRef.current >= N) return;
    dealtRef.current = N;
    setDealt(N);
    sfx('hit');
    trackAction('challenge_wall_show_all', {});
  };

  // Arrow keys while the wall is on screen and still dealing.
  useEffect(() => {
    if (still || !seen || open !== null || dealt >= N) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') { e.preventDefault(); dealNext(); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); dealPrev(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still, seen, open, dealt, N]);

  const dealing = !still && dealt < N;

  return (
    <>
      {/* While dealing, a click anywhere on the wall (gaps included) brings the next photo. */}
      <div
        ref={wall}
        onClick={(e) => { if (dealtRef.current < N && e.target === e.currentTarget) dealNext(); }}
        className={`mt-8 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-6 md:gap-x-4 ${dealing ? 'cursor-pointer' : ''} ${jolt ? 'vx-jolt' : ''}`}
      >
        {shown.map((p, i) => {
          const down = i < dealt;
          const landing = !still && i === dealt - 1;
          const tilt = TILT[i % TILT.length];
          return (
          <button
            key={p.full}
            type="button"
            tabIndex={down ? 0 : -1}
            aria-hidden={down ? undefined : true}
            onClick={() => {
              if (dealtRef.current < N) { dealNext(); return; }
              stay.current = true;
              setLeaving(false);
              setOpen(i);
              trackAction('challenge_polaroid_open', { n: i + 1 });
            }}
            aria-label={dealing ? 'Show the next photo' : `Open photo ${i + 1} of ${VALORANT_PHOTOS.length}`}
            style={{ transform: `rotate(${tilt}deg)`, ['--r' as string]: `${tilt}deg`, ['--r0' as string]: `${tilt * -2.2}deg` }}
            className={`group relative bg-[#ECE8E1] p-1.5 pb-0 shadow-[0_12px_22px_-10px_rgba(0,0,0,0.85)] transition-transform duration-200 hover:z-10 hover:!rotate-0 hover:scale-[1.06] focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4655] ${down ? '' : 'opacity-0'} ${landing ? 'vx-deal z-10' : ''}`}
          >
            <span className="block aspect-square overflow-hidden bg-[#0F1923]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.thumb} alt={p.alt} loading="lazy" width={640} height={640} className="h-full w-full object-cover" />
            </span>
            <span className="flex h-8 items-center justify-between px-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#0F1923]">
              <span>VALO 1.0</span>
              <span className="text-[#FF4655]">{String(i + 1).padStart(2, '0')}</span>
            </span>
            {landing && <span className="vx-flash pointer-events-none absolute inset-0 bg-white" aria-hidden />}
          </button>
          );
        })}
      </div>
      <div className="mt-4 min-h-[44px]" aria-live="polite">
        {dealing && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={dealPrev}
              disabled={dealt <= 1}
              aria-label="Previous photo"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/25 text-white transition-colors hover:bg-white/10 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <span className="min-w-[52px] text-center text-[14px] font-bold tabular-nums text-white">{String(dealt).padStart(2, '0')}/{String(N).padStart(2, '0')}</span>
            <button
              type="button"
              onClick={dealNext}
              aria-label="Next photo"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FF4655] text-white transition-colors hover:bg-[#E63E4C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={dealAll}
              className="ml-1 min-h-[44px] rounded-full px-3 text-[14px] font-semibold text-[#B4B0B8] underline decoration-white/25 underline-offset-4 hover:text-white"
            >
              Show all
            </button>
            <span className="hidden text-[13px] text-[#8E8994] md:inline">or tap the photos, or use ← →</span>
          </div>
        )}
        {leaving && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => { stay.current = true; setLeaving(false); onDone?.(); }}
              className="relative min-h-[44px] flex-1 overflow-hidden rounded-full bg-[#FF4655] px-5 text-left text-[15px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:flex-none"
            >
              <span className="vx-next-bar absolute inset-y-0 left-0 bg-white/25" style={{ animationDuration: `${NEXT_MS}ms` }} aria-hidden />
              <span className="relative">{nextLabel ?? 'Next'} <ChevronRight className="inline h-4 w-4" aria-hidden /></span>
            </button>
            <button type="button" onClick={() => { stay.current = true; setLeaving(false); }} className="min-h-[44px] rounded-full px-4 text-[14px] font-semibold text-[#B4B0B8] hover:bg-white/5">
              Stay here
            </button>
          </div>
        )}
      </div>
      {open !== null && <PhotoViewer images={VALORANT_PHOTOS.map((p) => p.full)} index={open} onIndex={setOpen} onClose={() => setOpen(null)} label="Open #1 photos" />}
    </>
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
