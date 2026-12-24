'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { playConfirmSound } from '@/lib/confirmSound';
import { festivePhase } from '@/lib/festive';
import { BaseTrim, KnobHat, Moon, SeasonSky } from '@/components/customer/BookingWelcomeFestive';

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

/* Pixel art on a 1-unit grid, scaled up with crisp edges. The knob is the red
   ball from the KHEL-O wordmark. '.' is empty. */
const INK = '#18191E';
const PAL: Record<string, string> = {
  k: INK,
  r: '#D0463C',
  d: '#9E3029',
  w: '#FBF7EE',
  g: '#22B35E',
  G: '#17803F',
};

const BALL = [
  '....kkkk....',
  '..kkrrrrkk..',
  '.krrrrrrrrk.',
  '.krwwrrrrrk.',
  'krrwrrrrrrrk',
  'krrrrrrrrrrk',
  'krrrrrrrrrdk',
  'krrrrrrrrrdk',
  '.krrrrrrddk.',
  '.krrrrrdddk.',
  '..kkddddkk..',
  '....kkkk....',
];

const TICK = [
  '....kkkk....',
  '..kkggggkk..',
  '.kggggggggk.',
  '.kggggggwwk.',
  'kggggggwwggk',
  'kgwwggwwgggk',
  'kggwwwwgggGk',
  'kgggwwggggGk',
  '.kgggggggGk.',
  '.kggggggGGk.',
  '..kkGGGGkk..',
  '....kkkk....',
];

const GLYPHS: Record<string, string[]> = {
  K: ['101', '101', '110', '101', '101'],
  H: ['101', '101', '111', '101', '101'],
  E: ['111', '100', '110', '100', '111'],
  L: ['100', '100', '100', '100', '111'],
  '-': ['00', '00', '11', '00', '00'],
  O: ['010', '101', '101', '101', '010'],
};

type Rect = [x: number, y: number, w: number, h: number, fill: string];

function gridRects(rows: string[], ox: number, oy: number): Rect[] {
  const out: Rect[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === c) end++;
      if (c !== '.') out.push([ox + x, oy + y, end - x, 1, PAL[c]]);
      x = end;
    }
  });
  return out;
}

function plateText(text: string, ox: number, oy: number, fill: string): Rect[] {
  const out: Rect[] = [];
  let x = ox;
  for (const ch of text.split('')) {
    const g = GLYPHS[ch];
    g.forEach((row, y) =>
      row.split('').forEach((bit, i) => {
        if (bit === '1') out.push([x + i, oy + y, 1, 1, fill]);
      }),
    );
    x += g[0].length + 1;
  }
  return out;
}

// Base widens in pixel steps: [top y, bottom y, left x, right x].
const BANDS: [number, number, number, number][] = [
  [22, 24, 5, 31],
  [24, 26, 4, 32],
  [26, 28, 3, 33],
  [28, 37, 2, 34],
];

const BASE: Rect[] = [
  ...BANDS.flatMap(([y0, y1, x0, x1]): Rect[] => [
    [x0, y0, x1 - x0, y1 - y0, INK],
    [x0 + 1, y0, x1 - x0 - 2, y1 - y0, '#2B2D35'],
  ]),
  [6, 21, 24, 1, INK],
  [2, 37, 32, 1, INK],
  [6, 22, 24, 1, '#3C3F4A'],
  [8, 23, 3, 2, PAL.r],
  [8, 23, 1, 1, '#E8776E'],
];

const PLATE: Rect[] = [
  [6, 27, 24, 1, PAL.r],
  [6, 35, 24, 1, PAL.r],
  [5, 28, 1, 7, PAL.r],
  [30, 28, 1, 7, PAL.r],
  [6, 28, 24, 7, '#F6F0E2'],
  ...plateText('KHEL-O', 7, 29, PAL.r),
];

const STICK: Rect[] = [
  [16, 11, 4, 9, INK],
  [17, 11, 2, 9, '#F6F0E2'],
  [17, 11, 1, 9, '#FFFFFF'],
  ...gridRects(BALL, 12, 0),
];

const COLLAR: Rect[] = [
  [14, 19, 8, 1, INK],
  [13, 20, 10, 1, INK],
  [14, 20, 8, 1, '#F6F0E2'],
  [16, 20, 4, 1, PAL.d],
];

const TICK_RECTS = gridRects(TICK, 12, 34);

function twinkle(cx: number, cy: number, fill: string, arm = 2): Rect[] {
  return [
    [cx, cy - arm, 1, arm * 2 + 1, fill],
    [cx - arm, cy, arm * 2 + 1, 1, fill],
  ];
}

const KNOB_GLINT = twinkle(22, 2, '#FFFFFF', 2);
const GREEN_SPARKS: [number, number][] = [
  [8, 38],
  [28, 37],
  [10, 45],
  [26, 45],
];
const DUST: [string, string, number][] = [
  ['12%', '18%', 0.2],
  ['86%', '14%', 0.9],
  ['8%', '64%', 1.6],
  ['90%', '58%', 0.5],
  ['22%', '88%', 1.2],
  ['78%', '86%', 2.0],
];

function Rects({ rects }: { rects: Rect[] }) {
  return (
    <>
      {rects.map(([x, y, w, h, fill], i) => (
        <rect key={i} x={x} y={y} width={w} height={h} fill={fill} />
      ))}
    </>
  );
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
 * wiggles, the knob glints, a green tick pops onto the base with a soft
 * confirmation bell, and BOOKING CONFIRMED!! types in pixel letters. Then it lifts away
 * to the QR pass. Tap anywhere, Escape, or wait ~4.6 s. Motion: globals.css kj-*.
 * From 24 Dec to 3 Jan it plays in a festive night sky (BookingWelcomeFestive.tsx), then goes back by itself.
 */
export function BookingWelcome({ firstName, cafeName, whenLabel, sendOff, onDone }: BookingWelcomeProps) {
  const [leaving, setLeaving] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const [season] = useState(() => festivePhase());
  const clipId = useId().replace(/:/g, '');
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
      {season && <SeasonSky season={season} />}
      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        {!season && DUST.map(([x, y, d]) => (
          <g key={`${x}${y}`} className="kj-dust" style={{ animationDelay: `${d}s` }}>
            <svg x={x} y={y} width="10" height="10" viewBox="0 0 5 5" overflow="visible" shapeRendering="crispEdges">
              <rect x="2" y="0" width="1" height="5" fill="#D9D1BE" />
              <rect x="0" y="2" width="5" height="1" fill="#D9D1BE" />
            </svg>
          </g>
        ))}
      </svg>

      <svg className={cn('kj-joystick relative', season && 'mt-6')} width="210" height="260" viewBox="-3 -4 42 52" shapeRendering="crispEdges" aria-hidden>
        <defs>
          <clipPath id={clipId}>
            {BANDS.map(([y0, y1, x0, x1]) => (
              <rect key={y0} x={x0} y={y0} width={x1 - x0} height={y1 - y0} />
            ))}
            <rect x={6} y={21} width={24} height={1} />
            <rect x={2} y={37} width={32} height={1} />
          </clipPath>
        </defs>

        {season && <Moon />}
        <rect x={4} y={38} width={28} height={1} fill={INK} opacity={0.12} />
        <Rects rects={BASE} />
        {season && <BaseTrim season={season} />}
        <Rects rects={PLATE} />

        <g clipPath={`url(#${clipId})`}>
          <g className="kj-shine" style={{ animationDelay: `${afterLetters + 0.25}s` }}>
            <polygon points="-2,21 3,21 -3,38 -8,38" fill="#FFFFFF" opacity={0.28} />
            <polygon points="5,21 6,21 0,38 -1,38" fill="#FFFFFF" opacity={0.18} />
          </g>
        </g>

        <g className="kj-knob">
          <Rects rects={STICK} />
          {season && <KnobHat season={season} />}
        </g>
        <Rects rects={COLLAR} />

        {!season && (
          <g className="kj-glint">
            <Rects rects={KNOB_GLINT} />
          </g>
        )}

        <g className="kj-tick">
          <Rects rects={TICK_RECTS} />
        </g>
        {GREEN_SPARKS.map(([x, y], i) => (
          <g key={i} className="kj-spark" style={{ animationDelay: `${TICK_LANDS + 0.04 + i * 0.07}s` }}>
            <Rects rects={twinkle(x, y, '#5FD38D', 1)} />
          </g>
        ))}
      </svg>

      <h2
        id="booking-welcome-title"
        aria-label="Booking confirmed"
        className={cn('kj-title relative font-heading text-[30px] font-extrabold uppercase leading-[1.1] tracking-[0.04em]', season ? 'mt-9 text-white' : 'mt-4 text-[#18191E]')}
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
