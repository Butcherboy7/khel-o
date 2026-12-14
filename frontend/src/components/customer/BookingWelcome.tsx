'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { playConfirmSound } from '@/lib/confirmSound';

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

/* The heading is pixel art too (5×7 letters drawn as rects), so it is exactly
   as sharp as the joystick on every phone: a pixel *font* gets grey
   anti-aliased edges from the browser's text smoothing. */
const BIG: Record<string, string[]> = {
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  I: ['111', '010', '010', '010', '010', '010', '111'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  '!': ['1', '1', '1', '1', '1', '0', '1'],
};
/** CSS px per letter pixel; strokes are drawn 1.5 wide for a chunky bold. */
const U = 4;
const BOLD = 2;
const SHADOW = 2;
const LINE_GAP = 8;

type Glyph = { x: number; cells: [number, number][] };

function layoutLine(text: string): { glyphs: Glyph[]; width: number } {
  const glyphs: Glyph[] = [];
  let x = 0;
  for (const ch of text.split('')) {
    const g = BIG[ch];
    const cells: [number, number][] = [];
    g.forEach((row, r) => row.split('').forEach((bit, c) => bit === '1' && cells.push([c, r])));
    glyphs.push({ x, cells });
    x += g[0].length * U + BOLD + U;
  }
  return { glyphs, width: x - U };
}

/** The tick starts popping (power-up sound) and lands (buzz), in seconds. */
const TICK_POPS = 1.05;
const TICK_LANDS = 1.3;
const LINE_ONE = 'BOOKING';
const LINE_TWO = 'CONFIRMED!!';
const LETTERS_START = 1.4;
const LETTER_STEP = 0.035;

/**
 * Shown once, right after a payment goes through: the KHEL-O joystick
 * wiggles, the knob glints, a green tick pops onto the base with an 8-bit
 * power-up, and BOOKING CONFIRMED!! types in pixel letters. Then it lifts away
 * to the QR pass. Tap anywhere, Escape, or wait ~4.6 s. Motion: globals.css kj-*.
 */
export function BookingWelcome({ firstName, cafeName, whenLabel, sendOff, onDone }: BookingWelcomeProps) {
  const [leaving, setLeaving] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const clipId = useId().replace(/:/g, '');
  useEffect(() => {
    buttonRef.current?.focus({ preventScroll: true });
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // The power-up sweep starts as the tick starts to pop; the buzz lands with it.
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
  const laid = [layoutLine(LINE_ONE), layoutLine(LINE_TWO)];
  const titleWidth = Math.max(...laid.map((l) => l.width)) + SHADOW;
  const titleHeight = 2 * 7 * U + LINE_GAP + SHADOW;
  const titleLines = laid.map((l) => ({ ...l, x: Math.round((titleWidth - SHADOW - l.width) / 2) }));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-welcome-title"
      onClick={() => setLeaving(true)}
      className={cn(
        'kj-screen fixed inset-0 z-[80] flex flex-col items-center justify-center px-6 pb-[env(safe-area-inset-bottom)] text-center',
        leaving ? 'khelo-welcome-leaving' : 'khelo-welcome',
      )}
    >
      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        {DUST.map(([x, y, d]) => (
          <g key={`${x}${y}`} className="kj-dust" style={{ animationDelay: `${d}s` }}>
            <svg x={x} y={y} width="10" height="10" viewBox="0 0 5 5" overflow="visible" shapeRendering="crispEdges">
              <rect x="2" y="0" width="1" height="5" fill="#D9D1BE" />
              <rect x="0" y="2" width="5" height="1" fill="#D9D1BE" />
            </svg>
          </g>
        ))}
      </svg>

      <svg className="kj-joystick relative" width="210" height="260" viewBox="-3 -4 42 52" shapeRendering="crispEdges" aria-hidden>
        <defs>
          <clipPath id={clipId}>
            {BANDS.map(([y0, y1, x0, x1]) => (
              <rect key={y0} x={x0} y={y0} width={x1 - x0} height={y1 - y0} />
            ))}
            <rect x={6} y={21} width={24} height={1} />
            <rect x={2} y={37} width={32} height={1} />
          </clipPath>
        </defs>

        <rect x={4} y={38} width={28} height={1} fill={INK} opacity={0.12} />
        <Rects rects={BASE} />
        <Rects rects={PLATE} />

        <g clipPath={`url(#${clipId})`}>
          <g className="kj-shine" style={{ animationDelay: `${afterLetters + 0.25}s` }}>
            <polygon points="-2,21 3,21 -3,38 -8,38" fill="#FFFFFF" opacity={0.28} />
            <polygon points="5,21 6,21 0,38 -1,38" fill="#FFFFFF" opacity={0.18} />
          </g>
        </g>

        <g className="kj-knob">
          <Rects rects={STICK} />
        </g>
        <Rects rects={COLLAR} />

        <g className="kj-glint">
          <Rects rects={KNOB_GLINT} />
        </g>

        <g className="kj-tick">
          <Rects rects={TICK_RECTS} />
        </g>
        {GREEN_SPARKS.map(([x, y], i) => (
          <g key={i} className="kj-spark" style={{ animationDelay: `${TICK_LANDS + 0.04 + i * 0.07}s` }}>
            <Rects rects={twinkle(x, y, '#5FD38D', 1)} />
          </g>
        ))}
      </svg>

      <h2 id="booking-welcome-title" className="sr-only">
        Booking confirmed
      </h2>
      <svg
        className="mt-3"
        width={titleWidth}
        height={titleHeight}
        viewBox={`0 0 ${titleWidth} ${titleHeight}`}
        shapeRendering="crispEdges"
        aria-hidden
      >
        {titleLines.map((line, li) =>
          line.glyphs.map((g, gi) => (
            <g
              key={`${li}-${gi}`}
              className="kj-letter"
              style={{ animationDelay: `${LETTERS_START + (li === 0 ? gi : LINE_ONE.length + gi) * LETTER_STEP}s` }}
            >
              {[PAL.r, INK].map((fill, layer) =>
                g.cells.map(([c, r]) => (
                  <rect
                    key={`${layer}-${c}-${r}`}
                    x={line.x + g.x + c * U + (layer === 0 ? SHADOW : 0)}
                    y={li * (7 * U + LINE_GAP) + r * U + (layer === 0 ? SHADOW : 0)}
                    width={U + BOLD}
                    height={U}
                    fill={fill}
                  />
                )),
              )}
            </g>
          )),
        )}
      </svg>

      <p className="khelo-rise mt-5 font-heading text-body font-bold text-[#18191E]" style={{ animationDelay: `${afterLetters + 0.05}s` }}>
        You&apos;re in{firstName ? `, ${firstName}` : ''}.
      </p>
      <p className="khelo-rise mt-1 max-w-xs text-body text-[#4A4A52]" style={{ animationDelay: `${afterLetters + 0.12}s` }}>
        {cafeName} · {whenLabel}
      </p>
      {sendOff && (
        <p className="khelo-rise mt-1 text-caption italic text-[#5E5D63]" style={{ animationDelay: `${afterLetters + 0.18}s` }}>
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
        className="khelo-rise mt-8 min-h-[48px] rounded-2xl bg-secondary px-6 font-heading text-btn font-bold text-white shadow-float focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-[#F4F0E6]"
        style={{ animationDelay: `${afterLetters + 0.3}s` }}
      >
        Show my pass
      </button>
    </div>
  );
}
