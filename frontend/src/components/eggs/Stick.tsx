'use client';

import { useId, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { Push } from '@/lib/secrets';

const INK = '#1B1C22';
const BASE = 'M9.4 21.2H26.6Q28.9 21.2 30 23.2L33.1 28.6Q34 30.2 34 32V34.6Q34 37.8 30.8 37.8H5.2Q2 37.8 2 34.6V32Q2 30.2 2.9 28.6L6 23.2Q7.1 21.2 9.4 21.2Z';
const KEYS: Record<string, Push> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const LEAN: Record<Push, [number, number]> = { up: [0, -30], down: [0, 30], left: [-30, 0], right: [30, 0] };
/** How far a finger moves before it counts as a push. */
const PUSH_AT = 20;

/** The KHEL-O joystick, and this one moves: drag it, flick it, or use the arrow keys. */
export function Stick({ onPush, gold = false, className = '' }: { onPush: (p: Push) => void; gold?: boolean; className?: string }) {
  const id = useId().replace(/:/g, '');
  const knob = useRef<SVGGElement>(null);
  const from = useRef<{ x: number; y: number; done: boolean } | null>(null);
  const back = useRef(0);

  // Leaning left and right turns it; up and down makes the stick look shorter or longer, like tilting away from you.
  const lean = (dx: number, dy: number, held: boolean) => {
    const el = knob.current;
    if (!el) return;
    const x = Math.max(-34, Math.min(34, dx));
    const y = Math.max(-34, Math.min(34, dy));
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.style.transition = held || still ? 'none' : 'transform 420ms cubic-bezier(0.2, 0.9, 0.3, 1.5)';
    el.style.transform = `rotate(${x * 0.9}deg) scale(1, ${1 - y * 0.007})`;
  };
  const push = (p: Push) => { navigator.vibrate?.(8); onPush(p); };

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    from.current = { x: e.clientX, y: e.clientY, done: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const f = from.current;
    if (!f) return;
    const dx = e.clientX - f.x;
    const dy = e.clientY - f.y;
    lean(dx, dy, true);
    if (f.done || Math.max(Math.abs(dx), Math.abs(dy)) < PUSH_AT) return;
    f.done = true;
    push(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
  };
  const up = () => { from.current = null; lean(0, 0, false); };
  const key = (e: KeyboardEvent) => {
    const p = KEYS[e.key];
    if (!p) return;
    e.preventDefault();
    lean(...LEAN[p], true);
    window.clearTimeout(back.current);
    back.current = window.setTimeout(() => lean(0, 0, false), 90);
    push(p);
  };

  const ball = gold ? ['#FFE9A8', '#F5BE35', '#C98A12'] : ['#EE6A5D', '#D5483D', '#A93229'];
  return (
    <button
      type="button"
      aria-label="A joystick. Drag it, or use the arrow keys."
      data-no-swipe
      data-egg-stick
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
      className={`cursor-grab touch-none select-none rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:cursor-grabbing ${className}`}
    >
      <svg viewBox="-6 -4 48 46" className="pointer-events-none h-full w-full overflow-visible" aria-hidden>
        <defs>
          <radialGradient id={`b${id}`} cx=".36" cy=".3" r=".8"><stop offset="0" stopColor={ball[0]} /><stop offset=".5" stopColor={ball[1]} /><stop offset="1" stopColor={ball[2]} /></radialGradient>
          <linearGradient id={`s${id}`} x2="0" y2="1"><stop offset="0" stopColor="#454856" /><stop offset=".45" stopColor="#2E303A" /><stop offset="1" stopColor="#23242C" /></linearGradient>
        </defs>
        <ellipse cx="18" cy="38.8" rx="15.5" ry="1.3" fill={INK} opacity=".13" />
        <path d={BASE} fill={`url(#s${id})`} stroke={INK} strokeLinejoin="round" />
        <ellipse cx="10.4" cy="24.3" rx="1.7" ry="1.05" fill={ball[1]} stroke={INK} strokeWidth=".4" />
        <rect x="4.8" y="27.9" width="26.4" height="8" rx="2.2" fill="#FBF6EA" stroke={ball[1]} />
        <text x="18" y="33.95" textAnchor="middle" className="font-heading" fontWeight="700" fontSize="5.9" letterSpacing=".35" fill={gold ? '#8A5C06' : '#D5483D'}>KHEL-O</text>
        <g transform="translate(18 20.6)">
          <g ref={knob}>
            <rect x="-1.8" y="-10.1" width="3.6" height="10.4" rx="1.2" fill="#F1EADB" stroke={INK} strokeWidth=".9" />
            <circle cx="0" cy="-14.2" r="6.3" fill={`url(#b${id})`} stroke={INK} />
            <ellipse rx="1.7" ry="1.05" transform="translate(-2.5 -16.7) rotate(-32)" fill="#fff" opacity=".88" />
          </g>
        </g>
        <path d="M13.1 20.9A4.9 1.55 0 0 0 22.9 20.9A4.9 1.55 0 0 0 19.8 19.5V20.6H16.2V19.5A4.9 1.55 0 0 0 13.1 20.9Z" fill="#F1EADB" stroke={INK} strokeWidth=".9" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
