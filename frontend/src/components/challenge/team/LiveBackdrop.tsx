'use client';

import { useEffect, useRef, useState } from 'react';
import type { TeamChallengeConfig } from '@/challenges/types';
import { onSoundChange, soundOn } from '@/lib/vxSound';

/**
 * The café, live, behind the hero.
 * - The poster (a frame of the clip) is the first paint and the LCP image.
 * - Phones: once the page is ready, the muted XQZ clip loops over it.
 * - Wider screens: the XQZ photos cross-fade every 6 s with a slow zoom.
 * - Reduced motion or data saver: one still photo, nothing moves.
 * - If an image fails, the brand-dark background still carries the text.
 * Decorative only (aria-hidden); readable text sits on a dark gradient.
 */
export function LiveBackdrop({ cfg }: { cfg: TeamChallengeConfig }) {
  const [mode, setMode] = useState<'still' | 'video' | 'photos'>('still');
  const [idx, setIdx] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const photos = cfg.media.photos;
  const film = cfg.launch?.heroFilm;
  // Edition 2: the film plays once on the first screen, then the photos run one after another, then it loops.
  const [phase, setPhase] = useState<'film' | 'photos'>('film');
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (reduce || saveData) return;
    const isWide = window.matchMedia('(min-width: 768px)').matches;
    setWide(isWide);
    const start = () => setMode(film ? 'video' : isWide ? 'photos' : 'video');
    // After the page has painted and is usable: the LCP stays the still image.
    if (document.readyState === 'complete') {
      const t = window.setTimeout(start, 350);
      return () => window.clearTimeout(t);
    }
    window.addEventListener('load', start, { once: true });
    return () => window.removeEventListener('load', start);
  }, []);

  useEffect(() => {
    if (film ? wide || !(mode === 'video' && phase === 'photos') : mode !== 'photos') return;
    const t = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (film && idx >= photos.length - 1) { setPhase('film'); setIdx(0); return; }
      setIdx((i) => (i + 1) % photos.length);
    }, film ? 2600 : 6000);
    return () => window.clearInterval(t);
  }, [mode, phase, idx, film, wide, photos.length]);

  // Back to the film: start it from the top.
  useEffect(() => {
    if (!film || phase !== 'film') return;
    const v = videoRef.current;
    if (v) { v.currentTime = 0; v.play().catch(() => undefined); }
  }, [film, phase]);

  // The film's own sound: about half volume when people land, silent when they mute (the header speaker is the one switch).
  // Browsers may refuse sound before a tap: then it starts silent and turns on at the first tap or key.
  useEffect(() => {
    if (mode !== 'video') return;
    const v = videoRef.current;
    if (!v) return;
    const LEVEL = 0.5;
    let armed = false;
    const unmuteOnGesture = () => {
      if (!soundOn()) return;
      v.muted = false;
      v.volume = LEVEL;
      v.play().then(() => disarm()).catch(() => undefined);
    };
    const disarm = () => {
      if (!armed) return;
      armed = false;
      window.removeEventListener('pointerdown', unmuteOnGesture);
      window.removeEventListener('keydown', unmuteOnGesture);
    };
    const arm = () => {
      if (armed) return;
      armed = true;
      window.addEventListener('pointerdown', unmuteOnGesture);
      window.addEventListener('keydown', unmuteOnGesture);
    };
    const apply = () => {
      v.volume = LEVEL;
      if (!film || !soundOn()) { v.muted = true; return; }
      v.muted = false;
      v.play().catch(() => { v.muted = true; v.play().catch(() => undefined); arm(); });
    };
    apply();
    const offSound = onSoundChange(() => { apply(); });
    // Only while the first screen is on screen and the tab is open (battery, and no sound under the rest of the page).
    let onScreen = true;
    const sync = () => {
      if (document.hidden || !onScreen) v.pause();
      else if (v.paused && (!film || wide || phase === 'film')) v.play().catch(() => undefined);
    };
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync(); }, { threshold: 0.2 })
      : null;
    io?.observe(v);
    document.addEventListener('visibilitychange', sync);
    return () => {
      disarm();
      offSound();
      io?.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [mode, film, wide, phase]);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#0A0809]" aria-hidden>
      {/* Still: the clip's first frame on phones, the hall photo on wide screens. */}
      <picture>
        <source media="(min-width: 768px)" srcSet={photos[0].src} />
        <img
          src={cfg.media.heroPoster}
          alt=""
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
          onError={(e) => ((e.currentTarget.style.display = 'none'))}
        />
      </picture>

      {mode === 'video' && (
        <video
          ref={videoRef}
          src={film ? (wide ? film.wide : film.tall) : cfg.media.heroVideo}
          poster={cfg.media.heroPoster}
          autoPlay
          muted
          loop={!film || wide}
          onEnded={film && !wide ? () => { setIdx(0); setPhase('photos'); } : undefined}
          playsInline
          preload="auto"
          onCanPlay={() => setVideoReady(true)}
          className={`vx-fade absolute inset-0 h-full w-full object-cover ${videoReady && (!film || wide || phase === 'film') ? 'opacity-100' : 'opacity-0'}`}
        />
      )}

      {(film ? !wide && mode === 'video' && phase === 'photos' : mode === 'photos') &&
        photos.map((p, i) => (
          <img
            key={p.src}
            src={p.src}
            alt=""
            loading="lazy"
            decoding="async"
            className={`vx-fade absolute inset-0 h-full w-full object-cover ${i === idx ? 'vx-kb opacity-100' : 'opacity-0'}`}
            // Restart the zoom each time a photo comes back round.
            style={i === idx ? { animationName: 'vx-kb' } : { animationName: 'none' }}
          />
        ))}

      {/* Readability: dark top-to-bottom (≈40% → 75%), a warm brand tint, a vignette and a little grain. */}
      <div className={`absolute inset-0 bg-gradient-to-b from-black/45 via-black/45 to-[#0A0809] ${film ? 'md:from-black/20 md:via-black/15' : 'md:from-black/60 md:via-black/55'}`} />
      {/* Wide screens: the text sits on the left, so the left is darkest. */}
      <div className={`absolute inset-0 hidden md:block ${film
        ? 'bg-[linear-gradient(90deg,rgba(10,8,9,0.45)_0%,rgba(10,8,9,0.84)_20%,rgba(10,8,9,0.8)_52%,rgba(10,8,9,0.12)_70%,rgba(10,8,9,0.1)_100%)]'
        : 'bg-[linear-gradient(90deg,rgba(10,8,9,0.88)_0%,rgba(10,8,9,0.55)_45%,rgba(10,8,9,0.1)_80%)]'}`} />
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_20%_100%,rgba(208,70,60,0.28),transparent_60%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(90%_70%_at_50%_40%,transparent_40%,rgba(0,0,0,0.55)_100%)]" />
      <div className="vx-grain absolute inset-0" />
    </div>
  );
}
