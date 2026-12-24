import type { FestivePhase } from '@/lib/festive';
import { starPath } from '@/components/customer/BookingJoystick';

/** What moves behind the booking-confirmed joystick: quiet stars, or snow (24 to 27 Dec), or fireworks and paper confetti (28 Dec to 3 Jan). */
const DUST: [number, number, number][] = [[12, 16, 0.2], [87, 13, 0.9], [8, 64, 1.6], [90, 58, 0.5], [22, 90, 1.2], [78, 88, 2]];
const PAPER = ['#FF6A5C', '#FFC83D', '#3FD07E', '#6FB1F2', '#FFFFFF'];

/* Fixed positions, so every phone draws the same sky. Big pieces stay near the edges, off the words. */
const FALLING = Array.from({ length: 38 }, (_, i) => {
  const x = (i * 37 + 5) % 100;
  const near = (x < 20 || x > 80) && i % 3 !== 0;
  return { x, near, delay: -((i * 1.31) % 7), secs: near ? 5 + (i % 3) * 0.5 : 6.8 + (i % 5) * 0.6, size: near ? 6 + (i % 4) : 2.5 + (i % 3) * 0.7, turn: (i * 53) % 180 };
});

/** [x %, y %, delay s, colour, size px]. The first goes off as the tick lands. */
const ROCKETS: [number, number, number, string, number][] = [
  [17, 13, 1.3, '#FFC83D', 112], [84, 10, 1.6, '#FF7A6E', 124], [9, 49, 2.15, '#7FB6EC', 78], [92, 47, 2.5, '#7BE0A0', 88], [50, 6, 2.95, '#FFFFFF', 96],
  [18, 14, 3.3, '#FF7A6E', 108], [83, 12, 3.6, '#FFC83D', 118],
];

function Rocket({ x, y, delay, color, size }: { x: number; y: number; delay: number; color: string; size: number }) {
  return (
    <svg
      viewBox="-25 -25 50 50" width={size} height={size} className="kj-rocket absolute"
      style={{ left: `calc(${x}% - ${size / 2}px)`, top: `calc(${y}% - ${size / 2}px)`, animationDelay: `${delay}s` }}
    >
      {Array.from({ length: 12 }, (_, k) => (
        <g key={k} transform={`rotate(${k * 30})`}>
          <path d={k % 2 ? 'M8.5 0H16.5' : 'M8.5 0H12.5'} stroke={color} strokeWidth="1.15" strokeLinecap="round" />
          <circle cx={k % 2 ? 22 : 17} cy="0" r=".9" fill="#fff" />
        </g>
      ))}
    </svg>
  );
}

export function BookingWelcomeSky({ season }: { season: FestivePhase }) {
  const snow = season === 'christmas';
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {!season && DUST.map(([x, y, delay]) => (
        <svg key={x} viewBox="0 0 12 12" className="kj-dust absolute h-3 w-3" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${delay}s` }}>
          <path d={starPath(6, 6, 6)} fill="#D9D1BE" />
        </svg>
      ))}
      {season && FALLING.map(({ x, near, delay, secs, size, turn }, i) => (
        <span
          key={i} className="kj-fall absolute top-0 block rounded-full"
            style={{
              left: `${x}%`, width: size, height: size, animationDelay: `${delay}s`, animationDuration: `${secs}s`, opacity: near ? 0.92 : snow ? 0.45 : 0.55,
              background: snow ? '#FFFFFF' : PAPER[i % PAPER.length],
              ...(snow ? null : { width: size + 1, height: Math.max(2.5, size * 0.55), borderRadius: 2, rotate: `${turn}deg` }),
            }}
          />
      ))}
      {season === 'newyear' && ROCKETS.map(([x, y, delay, color, size]) => <Rocket key={delay} x={x} y={y} delay={delay} color={color} size={size} />)}
    </div>
  );
}
