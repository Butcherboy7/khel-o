'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { playConfirmSound } from '@/lib/confirmSound';
import { festivePhase } from '@/lib/festive';
import { BookingJoystick } from '@/components/customer/BookingJoystick';
import { BookingWelcomeSky } from '@/components/customer/BookingWelcomeSky';
import { useBackCloses } from '@/hooks/useDismiss';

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

/** The tick starts popping (bell) and lands (buzz), in seconds. */
const TICK_POPS = 1.1;
const TICK_LANDS = 1.3;
const LINE_ONE = 'BOOKING';
const LINE_TWO = 'CONFIRMED!!';
const LETTERS_START = 1.4;
const LETTER_STEP = 0.035;

/**
 * Shown once, right after a payment goes through: the KHEL-O joystick
 * wiggles, a green tick pops onto the base with a soft
 * confirmation bell, and BOOKING CONFIRMED!! types in. Then it lifts away
 * to the QR pass. Tap anywhere, Escape, or wait ~4.6 s. Motion: globals.css kj-*.
 * From 24 Dec to 3 Jan it plays under a festive night sky, then goes back by itself.
 */
export function BookingWelcome({ firstName, cafeName, whenLabel, sendOff, onDone }: BookingWelcomeProps) {
  const [leaving, setLeaving] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const [season] = useState(() => festivePhase());
  useEffect(() => {
    buttonRef.current?.focus({ preventScroll: true });
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // The bell rings as the tick starts to pop; the buzz lands with it.
    const pop = window.setTimeout(() => void playConfirmSound(), TICK_POPS * 1000);
    const land = window.setTimeout(() => {
      if (!reduce) navigator.vibrate?.(30);
    }, TICK_LANDS * 1000);
    const t = window.setTimeout(() => setLeaving(true), 4600);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLeaving(true);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(pop);
      window.clearTimeout(land);
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useBackCloses(!leaving, () => setLeaving(true));
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => doneRef.current(), 240);
    return () => window.clearTimeout(t);
  }, [leaving]);

  const afterLetters = LETTERS_START + (LINE_ONE.length + LINE_TWO.length) * LETTER_STEP;
  const letters = (line: string, offset: number) =>
    line.split('').map((ch, i) => (
      <span key={i} className="kj-letter" style={{ animationDelay: `${LETTERS_START + (offset + i) * LETTER_STEP}s` }}>
        {ch}
      </span>
    ));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-welcome-title"
      onClick={() => setLeaving(true)}
      className={cn(
        season && `kj-night kj-night-${season}`,
        'kj-screen fixed inset-0 z-[80] flex flex-col items-center justify-center px-6 pb-[env(safe-area-inset-bottom)] text-center',
        leaving ? 'khelo-welcome-leaving' : 'khelo-welcome',
      )}
    >
      <BookingWelcomeSky season={season} />
      <BookingJoystick season={season} sparkAt={TICK_LANDS + 0.04} shineAt={afterLetters + 0.25} />

      <h2
        id="booking-welcome-title"
        aria-label="Booking confirmed"
        className={cn('kj-title relative mt-3 font-heading text-[30px] font-extrabold uppercase leading-[1.1] tracking-[0.04em]', season ? 'text-white' : 'text-[#18191E]')}
      >
        <span aria-hidden className="block">
          {letters(LINE_ONE, 0)}
        </span>
        <span aria-hidden className="block">
          {letters(LINE_TWO, LINE_ONE.length)}
        </span>
      </h2>

      <p className={cn('khelo-rise relative mt-5 font-heading text-body font-bold', season ? 'text-white' : 'text-[#18191E]')} style={{ animationDelay: `${afterLetters + 0.05}s` }}>
        You&apos;re in{firstName ? `, ${firstName}` : ''}.
      </p>
      <p className={cn('khelo-rise relative mt-1 max-w-xs text-balance text-body', season ? 'text-white/90' : 'text-[#4A4A52]')} style={{ animationDelay: `${afterLetters + 0.12}s` }}>
        {cafeName} · {whenLabel}
      </p>
      {sendOff && (
        <p className={cn('khelo-rise relative', season ? 'mt-3 text-body font-semibold text-[#FFD873]' : 'mt-1 text-caption italic text-[#5E5D63]')} style={{ animationDelay: `${afterLetters + 0.18}s` }}>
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
        className={cn(
          'khelo-rise relative mt-8 min-h-[48px] rounded-2xl px-6 font-heading text-btn font-bold shadow-float focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
          season
            ? 'bg-[#F4F0E6] text-[#18191E] focus-visible:ring-white focus-visible:ring-offset-transparent'
            : 'bg-secondary text-white focus-visible:ring-secondary/60 focus-visible:ring-offset-[#F4F0E6]',
        )}
        style={{ animationDelay: `${afterLetters + 0.3}s` }}
      >
        Show my pass
      </button>
    </div>
  );
}
