'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { playClink } from '@/lib/clink';

interface BookingWelcomeProps {
  /** First name of the player, when known ("You're in, Rahul."). */
  firstName?: string | null;
  cafeName: string;
  /** "Sat, 17 Oct · 6:00 PM" */
  whenLabel: string;
  /** The booking's send-off line ("Player one, ready."). */
  sendOff?: string;
  onDone: () => void;
}

// Sparks leave the ring at these angles, in brand red, success green and the
// emblem gold, so the burst uses colours the app already speaks in.
const SPARKS = [0, 45, 90, 135, 180, 225, 270, 315].map((angle, i) => ({
  angle,
  color: ['var(--primary)', 'var(--success)', '#F5A623'][i % 3],
}));

/**
 * Shown once, right after a payment goes through: a short welcome on the
 * dark pass colour, then it lifts away to the QR pass. Tap anywhere, press
 * Escape or wait ~2.6 s to carry on. Motion lives in globals.css
 * (khelo-welcome / khelo-stamp / khelo-spark / khelo-rise).
 */
export function BookingWelcome({ firstName, cafeName, whenLabel, sendOff, onDone }: BookingWelcomeProps) {
  const [leaving, setLeaving] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    buttonRef.current?.focus({ preventScroll: true });
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // One short buzz on phones that support it, timed to the stamp landing.
    const buzz = window.setTimeout(() => { playClink(); if (!reduce) navigator.vibrate?.(35); }, 320);
    const t = window.setTimeout(() => setLeaving(true), 2600);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLeaving(true);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(buzz);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => doneRef.current(), 240);
    return () => window.clearTimeout(t);
  }, [leaving]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-welcome-title"
      onClick={() => setLeaving(true)}
      className={cn(
        'fixed inset-0 z-[80] flex flex-col items-center justify-center bg-secondary px-6 pb-[env(safe-area-inset-bottom)] text-center text-white',
        leaving ? 'khelo-welcome-leaving' : 'khelo-welcome',
      )}
    >
      {/* The KHEL-O stamp lands on the pass colour, a burst of sparks at the moment it hits. All done in ~0.9 s. */}
      <div className="relative flex h-[132px] w-[220px] items-center justify-center" aria-hidden>
        <svg width="220" height="132" viewBox="-110 -66 220 132" className="absolute inset-0 overflow-visible">
          <g transform="scale(1.75 1)">
            {SPARKS.map((s) => (
              <g key={s.angle} transform={`rotate(${s.angle})`}>
                <line className="khelo-spark" x1="0" y1="-58" x2="0" y2="-70" stroke={s.color} strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </g>
            ))}
          </g>
        </svg>
        <div className="khelo-stamp flex flex-col items-center rounded-2xl border-[5px] border-success px-6 py-2.5 text-white">
          <span className="font-heading text-[46px] font-extrabold leading-none tracking-[0.12em]">KHEL-O</span>
          <span className="mt-1 text-[12px] font-extrabold uppercase tracking-[0.32em] text-success">Booked</span>
        </div>
      </div>

      <h2 id="booking-welcome-title" className="khelo-rise mt-6 font-heading text-h1 font-bold text-white" style={{ animationDelay: '0.5s' }}>
        You&apos;re in{firstName ? `, ${firstName}` : ''}.
      </h2>
      <p className="khelo-rise mt-2 max-w-xs text-body text-white/80" style={{ animationDelay: '0.58s' }}>
        {cafeName} · {whenLabel}
      </p>
      {sendOff && (
        <p className="khelo-rise mt-1 text-caption italic text-white/60" style={{ animationDelay: '0.64s' }}>
          {sendOff}
        </p>
      )}

      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setLeaving(true);
        }}
        className="khelo-rise mt-10 min-h-[48px] rounded-2xl bg-white px-6 font-heading text-btn font-bold text-secondary shadow-float focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-secondary"
        style={{ animationDelay: '0.8s' }}
      >
        Show my pass
      </button>
    </div>
  );
}
