'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, CreditCard, Crosshair, Instagram, LifeBuoy, MapPin, Timer, Trophy, Users, Volume2, VolumeX, Phone, Mail, MousePointerClick, Play } from 'lucide-react';
import { musicOn, onMusicChange, onSoundChange, setMusic, setSound, sfx, soundOn, unlockAudio, type Sfx } from '@/lib/vxSound';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import type { TeamChallengeConfig, TeamIcon } from '@/challenges/types';

/* One palette for every team-challenge page: KHEL-O's challenge colours
   (warm black, brand red, signal yellow) plus XQZ's own blue light. */
export const C = {
  bg: '#0A0809',
  ink: '#F4F1EC',
  muted: '#B4B0B8',
  line: '#2A2530',
  surface: '#141017',
  red: '#D0463C',
  redHi: '#E8675D',
  yellow: '#F2C94C',
  blue: '#5B8CFF',
  green: '#25D366',
};

export const field =
  'h-12 w-full rounded-xl border border-[#2C2530] bg-[#0F0C12] px-3.5 text-base text-[#F4F1EC] placeholder:text-[#77707C] focus:border-[#E8675D] focus:outline-none focus:ring-2 focus:ring-[#E8675D]/40 aria-[invalid=true]:border-[#E8675D]';

export function rupees(n: number): string {
  return `₹${n.toLocaleString('en-IN')}`;
}

export function istTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).toUpperCase();
}

export function istDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}

/** Ticks once a second. Null on the server and the first browser paint, so
 *  the server's clock never disagrees with the phone's (hydration). */
export function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

export function countdownParts(target: string, now: number | null): { d: number; h: number; m: number; s: number; over: boolean; ready: boolean } {
  if (now === null) return { d: 0, h: 0, m: 0, s: 0, over: false, ready: false };
  const ms = Math.max(0, new Date(target).getTime() - now);
  const s = Math.floor(ms / 1000);
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60, over: ms === 0, ready: true };
}

export function instaUrl(handle: string): string {
  return `https://www.instagram.com/${handle}/`;
}

export function TeamIconGlyph({ icon, className = 'h-5 w-5' }: { icon: TeamIcon; className?: string }) {
  switch (icon) {
    case 'crosshair': return <Crosshair className={className} aria-hidden />;
    case 'users': return <Users className={className} aria-hidden />;
    case 'timer': return <Timer className={className} aria-hidden />;
    case 'card': return <CreditCard className={className} aria-hidden />;
    case 'whatsapp': return <WhatsAppIcon className={className} aria-hidden />;
    case 'instagram': return <Instagram className={className} aria-hidden />;
    case 'pin': return <MapPin className={className} aria-hidden />;
    case 'trophy': return <Trophy className={className} aria-hidden />;
  }
}

/** The page frame: back to KHEL-O, the content, and the footer every page of the challenge carries. */
/** Sound on/off. Remembered; the first tap anywhere on the page is what lets the browser play sound. */
export function SoundToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(soundOn());
    sync();
    return onSoundChange(sync);
  }, []);
  return (
    <button
      type="button"
      onClick={() => setSound(!on)}
      aria-pressed={on}
      aria-label={on ? 'Sound on. Tap to turn off' : 'Sound off. Tap to turn on'}
      className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur hover:bg-black/80"
    >
      {on ? <Volume2 className="h-5 w-5" aria-hidden /> : <VolumeX className="h-5 w-5" aria-hidden />}
    </button>
  );
}

/**
 * Edition 2 header: the speaker is the film's music only; the small pointer button is the UI sounds
 * (slaps, taps, tabs). Two switches, because people want one without the other.
 */
export function MusicToggle() {
  const [music, setMusicState] = useState(false);
  const [fx, setFx] = useState(true);
  useEffect(() => {
    const syncM = () => setMusicState(musicOn());
    const syncF = () => setFx(soundOn());
    syncM(); syncF();
    const a = onMusicChange(syncM);
    const b = onSoundChange(syncF);
    return () => { a(); b(); };
  }, []);
  const btn = 'inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70';
  return (
    <span className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => setSound(!fx)}
        aria-pressed={fx}
        aria-label={fx ? 'UI sounds on. Tap to turn off' : 'UI sounds off. Tap to turn on'}
        title={fx ? 'UI sounds on' : 'UI sounds off'}
        className={`${btn} ${fx ? '' : 'text-white/45'}`}
      >
        <span className="relative inline-flex">
          <MousePointerClick className="h-5 w-5" aria-hidden />
          {!fx && <span className="absolute left-1/2 top-1/2 h-[2px] w-6 -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-[#FF4655]" aria-hidden />}
        </span>
      </button>
      <button
        type="button"
        onClick={() => setMusic(!music)}
        aria-pressed={music}
        aria-label={music ? 'Music on. Tap to mute' : 'Music muted. Tap to turn on'}
        className={btn}
      >
        {music ? <Volume2 className="h-5 w-5" aria-hidden /> : <VolumeX className="h-5 w-5" aria-hidden />}
      </button>
    </span>
  );
}

/**
 * First screen of edition 2: the film plays muted, and one big tap turns on the music (50%) and wakes the sounds.
 * Browsers will not play sound before a tap, so this is that tap. Any other tap on the page also counts and hides it.
 */
export function SoundGate() {
  // There from the first moment: dropping it in later pushed the headline down. Leaves only for people who muted before.
  const [show, setShow] = useState(true);
  useEffect(() => {
    if (!musicOn()) { setShow(false); return; }
    // Hide on the finished tap ('click'), never on 'pointerdown': hiding as the finger lands moved the page up and the
    // tap fell through to the link underneath ("BookMyShow" -> Home -> owners/admins bounced to their portal).
    const done = () => window.setTimeout(() => setShow(false), 0);
    window.addEventListener('click', done, { once: true });
    window.addEventListener('keydown', done, { once: true });
    return () => { window.removeEventListener('click', done); window.removeEventListener('keydown', done); };
  }, []);
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={() => { unlockAudio(); setMusic(true); setShow(false); sfx('hit'); }}
      className="vx-gate relative z-20 mx-4 mt-2 inline-flex min-h-[44px] items-center gap-2.5 self-start whitespace-nowrap bg-[#D92B3A] px-4 text-[13px] font-bold uppercase tracking-[0.16em] text-white shadow-[0_14px_30px_-10px_rgba(255,70,85,0.8)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white md:absolute md:right-8 md:top-[76px] md:mx-0 md:mt-0 md:min-h-[48px] md:px-5 md:text-[14px]"
    >
      <Play className="h-4 w-4 fill-current" aria-hidden /> Tap to hear the edit
    </button>
  );
}

/** A red slash sweeps across once when the challenge opens (once per visit, never with reduced motion). */
export function Opener() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || sessionStorage.getItem('khelo_vx_open')) return;
      sessionStorage.setItem('khelo_vx_open', '1');
    } catch {
      return;
    }
    setShow(true);
    const t = window.setTimeout(() => setShow(false), 1100);
    return () => window.clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <div className="vx-opener pointer-events-none fixed inset-0 z-[60] overflow-hidden" aria-hidden>
      <span className="vx-opener-bar vx-opener-a" />
      <span className="vx-opener-bar vx-opener-b" />
    </div>
  );
}

/** One listener gives every button, link, tab and tick box its click sound. */
export function useVxClickSounds() {
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      try {
        const el = (e.target as HTMLElement | null)?.closest('a[href], button, [role="tab"], input[type="checkbox"], input[type="radio"], label');
        if (!el || (el as HTMLButtonElement).disabled) return;
        // One tap, one sound, and the first tap is no different from the rest: a button can name its own
        // sound with data-sfx ("primary" | "join" | "share" | "back"), the rest are picked by kind.
        const own = (el.closest('[data-sfx]') as HTMLElement | null)?.dataset.sfx as Sfx | undefined;
        if (own) {
          sfx(own);
          return;
        }
        sfx(el.matches('[role="tab"], input, label') ? 'select' : el.matches('button[type="submit"], .btn-depth') ? 'next' : 'tap');
      } catch {
        /* sound is an extra: a failure here must never get in the way of the tap */
      }
    };
    // Phones such as iPhone only let sound start after a finished tap, so wake the engine again then (silently).
    const wake = () => unlockAudio();
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('touchend', wake, { capture: true, passive: true });
    document.addEventListener('click', wake, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('touchend', wake, true);
      document.removeEventListener('click', wake, true);
    };
  }, []);
}

export function TeamShell({ cfg, children, back = '/', backLabel = 'Home', wide = false }: {
  cfg: TeamChallengeConfig; children: ReactNode; back?: string; backLabel?: string; wide?: boolean;
}) {
  useVxClickSounds();
  return (
    <div className="min-h-screen bg-[#0A0809] text-[#F4F1EC] selection:bg-[#D0463C] selection:text-white [&_a]:underline-offset-4">
      <Opener />
      <header className={`relative z-20 mx-auto flex items-center justify-between px-4 pt-4 ${wide ? 'max-w-6xl' : 'max-w-xl'}`}>
        <Link
          href={back}
          className="inline-flex h-11 items-center gap-1.5 rounded-full border border-white/20 bg-black/55 pl-3 pr-4 text-sm font-semibold backdrop-blur hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> {backLabel}
        </Link>
        <SoundToggle />
      </header>
      {children}
      <TeamFooter cfg={cfg} wide={wide} />
    </div>
  );
}

export function TeamFooter({ cfg, wide = false }: { cfg: TeamChallengeConfig; wide?: boolean }) {
  const venueInsta = cfg.venue.instagramHandle;
  return (
    <footer className="border-t border-[#221D27] bg-[#08060A] px-4 pb-32 pt-8 md:pb-10">
      <div className={`mx-auto flex flex-col gap-5 ${wide ? 'max-w-6xl' : 'max-w-xl'}`}>
        <div className="flex flex-wrap gap-2 text-sm font-semibold">
          <FooterLink href={instaUrl(cfg.links.kheloInstagramHandle)} icon={<Instagram className="h-4 w-4" aria-hidden />}>
            Khelo on Instagram
          </FooterLink>
          {venueInsta && (
            <FooterLink href={instaUrl(venueInsta)} icon={<Instagram className="h-4 w-4" aria-hidden />}>
              {cfg.venue.shortName} on Instagram
            </FooterLink>
          )}
          <FooterLink href={cfg.links.communityInvite} icon={<WhatsAppIcon className="h-4 w-4 text-[#25D366]" aria-hidden />}>
            Join the Khelo community
          </FooterLink>
          {/* No help number yet: payments and refunds still need somewhere to ask. */}
          {!cfg.links.supportWhatsApp && (
            <FooterLink href="/support" icon={<LifeBuoy className="h-4 w-4" aria-hidden />}>
              Need help?
            </FooterLink>
          )}
        </div>
        {(cfg.links.supportWhatsApp || cfg.links.supportPhone || cfg.links.supportEmail) && (
          <section aria-label="Need help?" className="rounded-2xl border border-[#2C2530] bg-[#141017] p-4">
            <p className="text-[16px] font-bold text-white">Need help? Talk to us.</p>
            <p className="mt-0.5 text-[14px] text-[#B4B0B8]">Payment, team or match problems. We reply fast.</p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {cfg.links.supportWhatsApp && (
                <a href={`https://wa.me/${cfg.links.supportWhatsApp}?text=${encodeURIComponent(`Hi Khelo, I need help with the ${cfg.title}.`)}`}
                  target="_blank" rel="noopener noreferrer"
                  className="flex min-h-[48px] items-center gap-2 rounded-xl bg-[#25D366] px-4 text-[15px] font-bold text-[#08140C]">
                  <WhatsAppIcon className="h-5 w-5" aria-hidden /> WhatsApp us
                </a>
              )}
              {cfg.links.supportPhone && (
                <a href={`tel:${cfg.links.supportPhone}`}
                  className="flex min-h-[48px] items-center gap-2 rounded-xl border border-[#3A3340] px-4 text-[15px] font-bold text-white">
                  <Phone className="h-5 w-5" aria-hidden /> Call {cfg.links.supportPhone.replace(/^\+91/, '+91 ').replace(/(\d{5})(\d{5})$/, '$1 $2')}
                </a>
              )}
              {cfg.links.supportEmail && (
                <a href={`mailto:${cfg.links.supportEmail}?subject=${encodeURIComponent(cfg.title)}`}
                  className="flex min-h-[48px] items-center gap-2 rounded-xl border border-[#3A3340] px-4 text-[15px] font-bold text-white">
                  <Mail className="h-5 w-5" aria-hidden /> {cfg.links.supportEmail}
                </a>
              )}
            </div>
          </section>
        )}
        <p className="text-sm text-[#9A94A0]">{cfg.disclaimer}</p>
      </div>
    </footer>
  );
}

function FooterLink({ href, icon, children }: { href: string; icon: ReactNode; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#2A2530] px-4 text-[#E4E0E8] transition-colors hover:border-[#4A4352] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
    >
      {icon}
      {children}
    </a>
  );
}

/** A big link button that turns into a green tick once tapped (community / Instagram). */
export function TapButton({
  href, done, onTap, icon, children, tone,
}: {
  href: string; done: boolean; onTap: () => void; icon: ReactNode; children: ReactNode; tone: 'whatsapp' | 'instagram';
}) {
  const idle = tone === 'whatsapp'
    ? 'border-[#25D366]/50 bg-[#25D366]/10 text-[#C8F7D8] hover:bg-[#25D366]/20'
    : 'border-[#E1306C]/45 bg-gradient-to-r from-[#833AB4]/20 via-[#E1306C]/18 to-[#F77737]/18 text-[#FFD9E6] hover:border-[#E1306C]/70';
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onTap}
      className={`flex min-h-[60px] items-center gap-3 rounded-2xl border px-4 text-left text-[16px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
        done ? 'border-[#3B6B4A] bg-[#13221A] text-[#9BF0B9]' : idle
      }`}
    >
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center">{icon}</span>
      <span className="flex-1">{children}</span>
      {done ? (
        <span className="vx-tick flex h-8 w-8 items-center justify-center rounded-full bg-[#25D366] text-[#06210F]" aria-label="Done">
          <Check className="h-5 w-5" strokeWidth={3} aria-hidden />
        </span>
      ) : (
        <span className="text-xs font-semibold opacity-80">Tap</span>
      )}
    </a>
  );
}

export function Tick({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#2C2530] bg-[#0F0C12] p-3.5 text-[14px] leading-snug text-[#DCD7E0]">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        className={`mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md border-2 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-white/70 ${
          checked ? 'border-[#D0463C] bg-[#D0463C] text-white' : 'border-[#5A5260]'
        }`}
        aria-hidden
      >
        {checked && <Check className="vx-tick h-4 w-4" strokeWidth={3} />}
      </span>
      <span>{children}</span>
    </label>
  );
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span id={id} role="alert" className="text-[13px] font-medium text-[#FF9C93]">
      {children}
    </span>
  );
}


/* "ⓘ" that explains the platform fee. Tap or hover to open, tap again to close. */
export function FeeTip({ percent }: { percent: number }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label={`What is the ${percent}% platform fee?`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onBlur={() => setOpen(false)}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-white/30 text-[12px] font-bold text-[#B4B0B8] hover:bg-white/10"
      >
        i
      </button>
      {open && (
        <span role="tooltip" className="absolute left-0 top-full z-20 mt-2 w-60 rounded-xl border border-[#2C2530] bg-[#1B1620] p-3 text-left text-[13px] font-normal leading-snug text-[#F4F1EC] shadow-lg">
          This is to run the platform: payment gateway charges and running costs. KHEL-O does not keep this money.
        </span>
      )}
    </span>
  );
}
