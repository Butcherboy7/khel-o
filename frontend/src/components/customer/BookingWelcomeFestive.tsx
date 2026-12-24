import type { FestivePhase } from '@/lib/festive';

/**
 * What the booking-confirmed moment wears from 24 Dec to 3 Jan (BookingWelcome.tsx): a winter night with falling
 * snow for Christmas, a midnight sky with fireworks and paper confetti for New Year. Same joystick, same timing.
 * Pixel art on the joystick's own 1-unit grid. Motion: globals.css kj-*.
 */
export type Season = NonNullable<FestivePhase>;
type Rect = [x: number, y: number, w: number, h: number, fill: string];

const PAL: Record<string, string> = {
  k: '#18191E', r: '#D0463C', d: '#9E3029', w: '#FFFFFF', s: '#C9DAEA', y: '#FABE32', b: '#5B93CF', g: '#22B35E',
};

function pixels(rows: string[], ox: number, oy: number): Rect[] {
  return rows.flatMap((row, y) =>
    row.split('').flatMap((c, x): Rect[] => (c === '.' ? [] : [[ox + x, oy + y, 1, 1, PAL[c]]])),
  );
}

const draw = (rects: Rect[]) => rects.map(([x, y, w, h, fill], i) => <rect key={i} x={x} y={y} width={w} height={h} fill={fill} />);

const SANTA_HAT = pixels([
  '......kkkkk.......',
  '....kkrrrrrkk.....',
  '...krrrrrrrrrk....',
  '...krrrrrrrrrdk...',
  '..krrrrrrrdkddkkk.',
  '..krrrrrrrrdkkwwwk',
  '.kkkkkkkkkkkkkwwsk',
  'kwwwwwwwwwwwwwkkk.',
  'kwwwwwwwwwwwsswk..',
  '.kkkkkkkkkkkkkk...',
], 10, -6);

const PARTY_HAT = pixels([
  '......y.y......',
  '.....y.w.y.....',
  '......kyk......',
  '.....kbbbk.....',
  '.....kyybk.....',
  '....kbbyyyk....',
  '....kbbbbyk....',
  '...kyybbbbbk...',
  '...kbyyybbbk...',
  '..kbbbbyyybbk..',
  '..kkkkkkkkkkk..',
], 11, -9);

/** Worn by the knob, so it swings when the stick wiggles. */
export function KnobHat({ season }: { season: Season }) {
  return <>{draw(season === 'christmas' ? SANTA_HAT : PARTY_HAT)}</>;
}

const SNOW_ON_BASE: Rect[] = [
  [6, 21, 9, 1, '#FFFFFF'], [5, 22, 8, 1, '#FFFFFF'], [5, 23, 3, 1, '#FFFFFF'], [10, 23, 2, 1, '#C9DAEA'],
  [21, 21, 9, 1, '#FFFFFF'], [23, 22, 8, 1, '#FFFFFF'], [27, 23, 4, 1, '#FFFFFF'], [24, 23, 2, 1, '#C9DAEA'],
];
const BULBS = [PAL.r, PAL.y, PAL.g, PAL.b];

/** Snow on the shoulders (Christmas), and a row of lights above the KHEL-O plate for both. */
export function BaseTrim({ season }: { season: Season }) {
  return (
    <>
      {season === 'christmas' && draw(SNOW_ON_BASE)}
      {Array.from({ length: 9 }, (_, i) => (
        <rect key={i} x={5 + i * 3} y={24} width={2} height={2} fill={BULBS[i % 4]} className="kj-bulb" style={{ animationDelay: `${(i % 4) * 0.28}s` }} />
      ))}
    </>
  );
}

/* Fixed positions, so every phone draws the same sky. [x %, start delay s, seconds to fall, pixel size] */
const FALLING: [number, number, number, number][] = Array.from({ length: 34 }, (_, i) => {
  const x = (i * 37 + 5) % 100;
  const near = i % 4 === 0 && (x < 20 || x > 80); // big flakes stay off the words
  return [x, -((i * 1.31) % 7), near ? 4.6 + (i % 3) * 0.5 : 6.6 + (i % 5) * 0.6, near ? 9 : i % 2 ? 4 : 5];
});
const PAPER = [PAL.r, PAL.y, PAL.g, PAL.b, '#FFFFFF'];

/** One rocket: [x %, y %, delay s, colour, size px]. The first goes off as the tick lands. */
const ROCKETS: [number, number, number, string, number][] = [
  [20, 17, 1.3, PAL.y, 150], [81, 13, 1.6, '#FF7A6E', 170], [13, 47, 2.15, '#7FB6EC', 120],
  [88, 43, 2.5, '#7BE0A0', 130], [50, 8, 2.95, '#FFFFFF', 150],
];
const RAYS: [number, number][] = [[0, -1], [0.7, -0.7], [1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7]];

function Rocket({ x, y, delay, color, size }: { x: number; y: number; delay: number; color: string; size: number }) {
  return (
    <svg
      viewBox="-20 -20 40 40" width={size} height={size} shapeRendering="crispEdges" className="kj-rocket absolute"
      style={{ left: `calc(${x}% - ${size / 2}px)`, top: `calc(${y}% - ${size / 2}px)`, animationDelay: `${delay}s` }}
    >
      {RAYS.flatMap(([dx, dy], i) =>
        [7, 11, 15].map((r, k) => (
          <rect key={`${i}${k}`} x={Math.round(dx * r) - 1} y={Math.round(dy * r) - 1} width={k === 2 ? 1 : 2} height={k === 2 ? 1 : 2} fill={k === 1 ? '#FFFFFF' : color} />
        )),
      )}
    </svg>
  );
}

/** Everything behind the joystick: a pale moon that keeps its dark base readable, and the weather. */
export function SeasonSky({ season }: { season: Season }) {
  const snow = season === 'christmas';
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {FALLING.map(([x, delay, secs, size], i) =>
        !snow && i % 2 ? null : (
          <span
            key={i} className="kj-fall absolute top-0 block"
            style={{
              left: `${x}%`, width: size, height: snow ? size : Math.max(3, size - 2), animationDelay: `${delay}s`, animationDuration: `${secs}s`,
              background: snow ? '#FFFFFF' : PAPER[i % PAPER.length], opacity: size > 5 ? 1 : 0.5,
            }}
          />
        ),
      )}
      {!snow && ROCKETS.map(([x, y, delay, color, size]) => <Rocket key={x} x={x} y={y} delay={delay} color={color} size={size} />)}
    </div>
  );
}

/** Pixel moon behind the joystick, one row of the grid at a time. */
const MOON: Rect[] = Array.from({ length: 54 }, (_, i) => {
  const half = Math.round(Math.sqrt(27 * 27 - (i - 26.5) ** 2));
  return [18 - half, i - 10, half * 2, 1, '#F4F0E6'];
});
export const Moon = () => <>{draw(MOON)}</>;
