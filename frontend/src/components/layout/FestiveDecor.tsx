'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { festivePhase, helloQuiet, type FestivePhase } from '@/lib/festive';
import { cn } from '@/lib/cn';

/** The season, known only after the page is up, so a page built in the holidays never shows them later. */
export function useFestive(): FestivePhase {
  const [phase, setPhase] = useState<FestivePhase>(null);
  useEffect(() => setPhase(festivePhase()), []);
  return phase;
}

const BULBS = ['#d0453c', '#f2b01e', '#269654', '#4a86c8'];

const DROPS = [9, 12, 10];
const LIGHTS = 36;

function LightString({ draw, className, delay }: { draw: (i: number) => ReactNode; className?: string; delay?: number }) {
  const w = LIGHTS * 46;
  return (
    <span className={cn('absolute left-1/2 top-0 block h-6 -translate-x-1/2', className)} style={{ width: w, animationDelay: delay ? `${delay}s` : undefined }}>
      <svg width={w} height="24" viewBox={`0 0 ${w} 24`} fill="none">{Array.from({ length: LIGHTS }, (_, i) => draw(i))}</svg>
    </span>
  );
}

/** A string of lights along the top of customer pages. It scrolls away with the page. Tap it: the lights go off, and on again. */
export function FairyLights() {
  const phase = useFestive();
  const pathname = usePathname();
  const [on, setOn] = useState(true);
  if (!phase || helloQuiet(pathname)) return null;
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden
      data-festive-lights={on ? 'on' : 'off'}
      onClick={() => setOn((v) => !v)}
      className="absolute inset-x-0 top-0 z-10 block h-6 cursor-default overflow-hidden"
    >
      <LightString draw={(i) => <path key={i} d={`M${i * 46} 0 q23 ${DROPS[i % 3]} 46 0`} stroke="#3f5a48" strokeWidth="1.2" />} />
      {/* One layer per colour, fading as a whole: 36 bulbs each fading alone made the phone redraw the page for 16 seconds. */}
      {BULBS.map((bulb, k) => {
        const color = on ? bulb : '#b9b5ad';
        return (
          <LightString
            key={bulb}
            className={on ? 'festive-bulb' : undefined}
            delay={k * 0.45}
            draw={(i) => (i % BULBS.length !== k ? null : (
              <g key={i} transform={`translate(${i * 46 + 23} ${DROPS[i % 3] / 2 - 0.4})`}>
                {on && <ellipse cx="0" cy="8" rx="7.5" ry="8" fill={color} opacity="0.2" />}
                <rect x="-1.8" y="0" width="3.6" height="3.4" rx="0.8" fill="#3f5a48" />
                <path d="M0 13.4C-3.4 10.6-3.6 7.4-2.7 5.2-2 3.6 2 3.6 2.7 5.2 3.6 7.4 3.4 10.6 0 13.4Z" fill={color} />
                {on && <path d="M-1.3 6.2C-1.7 7.4-1.6 8.4-1.2 9.4" stroke="#fff" strokeWidth="0.9" strokeLinecap="round" opacity="0.75" />}
              </g>
            ))}
          />
        );
      })}
    </button>
  );
}

/** Snow resting on the top edge of whatever it is put in (which must be `relative`). */
export function SnowCap({ className }: { className?: string }) {
  if (!useFestive()) return null;
  return (
    <svg aria-hidden viewBox="0 0 160 16" preserveAspectRatio="none" className={cn('pointer-events-none absolute z-[5] h-4', className)}>
      <path d="M0 9C5 4 14 3.6 22 4.4 34 5.4 40 1.6 54 1.4 68 1.2 74 4.4 88 3.6 102 2.8 108 .8 122 1.6 138 2.4 152 3.6 160 9 156 10.6 151 9.8 147 11 142 12.6 138 15 133 13.4 128 11.8 125 9.8 118 10.4 110 11.2 107 14 100 13 93 12 90 9.6 82 10.2 74 10.8 71 15.4 64 15 57 14.6 56 10.4 48 10.2 40 10 37 13 30 12.4 22 11.6 20 9.6 12 10.2 7 10.6 3 10.8 0 9Z" fill="#c3d5e8" />
      <path d="M0 9C5 4 14 3.6 22 4.4 34 5.4 40 1.6 54 1.4 68 1.2 74 4.4 88 3.6 102 2.8 108 .8 122 1.6 138 2.4 152 3.6 160 9 154 9.2 150 8.4 146 9.4 141 10.8 138 12.8 133 11.4 128 10 124 8.2 117 8.8 109 9.6 107 11.8 100 11 93 10.2 89 8 81 8.6 73 9.2 71 13.2 64 12.8 57 12.4 56 8.8 48 8.6 40 8.4 37 11 30 10.6 22 10 19 8 12 8.6 7 9 3 9.4 0 9Z" fill="#fff" />
    </svg>
  );
}

/** A small Santa hat for a round profile picture. */
export function SantaHat({ className }: { className?: string }) {
  if (!useFestive()) return null;
  return (
    <svg aria-hidden viewBox="0 0 32 24" className={cn('pointer-events-none absolute', className)}>
      <path d="M5 18C6 8 13 2.4 20 3.4 25 4.2 28.4 8 29 13.4 26.6 11.6 24.6 11.4 23.4 12 24.4 14 25 16 25 18Z" fill="#d0453c" />
      <path d="M20 3.4C25 4.2 28.4 8 29 13.4 26.6 11.6 24.6 11.4 23.4 12 23 9 22 6 20 3.4Z" fill="#a9322b" />
      <rect x="2.5" y="16" width="25" height="6.4" rx="3.2" fill="#fff" stroke="#c3d5e8" strokeWidth="0.8" />
      <circle cx="28.4" cy="14.2" r="3" fill="#fff" stroke="#c3d5e8" strokeWidth="0.8" />
    </svg>
  );
}

/** A present beside the Home tabs. Tapping it pops the lid; FestiveFx answers with a line and more snow. */
export function FestiveGift() {
  const phase = useFestive();
  const [pops, setPops] = useState(0);
  if (!phase) return null;
  return (
    <button type="button" data-festive-egg="gift" aria-label="Open a present" onClick={() => setPops((n) => n + 1)} className="flex h-11 w-11 flex-none items-center justify-center rounded-full">
      <svg key={pops} aria-hidden viewBox="0 0 32 32" className="h-7 w-7 overflow-visible">
        <rect x="5" y="14" width="22" height="14" rx="2" fill="#d0453c" />
        <rect x="14" y="14" width="4" height="14" fill="#f2b01e" />
        <g className={pops ? 'festive-lid' : undefined}>
          <rect x="3.5" y="9.5" width="25" height="6" rx="1.8" fill="#b93a32" />
          <rect x="14" y="9.5" width="4" height="6" fill="#f2b01e" />
          <path d="M16 9.5C11 9.5 8.6 7.4 9.6 5.2 10.8 2.8 15 4.6 16 9.5ZM16 9.5C21 9.5 23.4 7.4 22.4 5.2 21.2 2.8 17 4.6 16 9.5Z" fill="none" stroke="#f2b01e" strokeWidth="2.2" strokeLinejoin="round" />
        </g>
      </svg>
    </button>
  );
}
