'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { findSecret } from '@/lib/secrets';

const H = 236;
const R = 25;
const BEST = 'khelo.keepup.best';
/** Taps needed for the secret. */
const GOAL = 10;

/**
 * For the pages nobody wants to land on (wrong link, no internet): keep the joystick's ball off the floor.
 * Nothing runs until the first tap, and it works with no connection.
 */
export function KeepItUp({ line }: { line: string }) {
  const area = useRef<HTMLButtonElement>(null);
  const ball = useRef<HTMLSpanElement>(null);
  const shadow = useRef<HTMLSpanElement>(null);
  const g = useRef({ x: 0, y: 0, vx: 0, vy: 0, turn: 0, on: false, frame: 0, score: 0, ended: 0 });
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [phase, setPhase] = useState<'ready' | 'play' | 'over'>('ready');

  const place = useCallback(() => {
    const s = g.current;
    if (ball.current) ball.current.style.transform = `translate(${s.x - R}px, ${s.y - R}px) rotate(${s.turn}deg)`;
    if (shadow.current) {
      const near = Math.max(0.25, s.y / H);
      shadow.current.style.transform = `translateX(${s.x - R}px) scaleX(${near})`;
      shadow.current.style.opacity = String(near * 0.35);
    }
  }, []);

  useEffect(() => {
    try { setBest(Number(localStorage.getItem(BEST)) || 0); } catch { /* private window */ }
    const s = g.current;
    s.x = (area.current?.clientWidth ?? 320) / 2;
    s.y = H - R - 10;
    place();
    return () => cancelAnimationFrame(s.frame);
  }, [place]);

  const over = useCallback(() => {
    const s = g.current;
    s.on = false;
    s.ended = performance.now();
    setPhase('over');
    setBest((b) => {
      const top = Math.max(b, s.score);
      try { localStorage.setItem(BEST, String(top)); } catch { /* private window */ }
      return top;
    });
  }, []);

  const run = useCallback(() => {
    const s = g.current;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0, now - last) / 1000);
      last = now;
      const w = area.current?.clientWidth ?? 320;
      s.vy += 900 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.turn += s.vx * dt * 1.6;
      if (s.x < R || s.x > w - R) { s.x = Math.max(R, Math.min(w - R, s.x)); s.vx *= -0.8; }
      if (s.y < R) { s.y = R; s.vy = Math.abs(s.vy) * 0.4; }
      if (s.y > H - R - 10) { s.y = H - R - 10; place(); over(); return; }
      place();
      s.frame = requestAnimationFrame(step);
    };
    s.frame = requestAnimationFrame(step);
  }, [over, place]);

  const kick = (tapX: number, tapY: number) => {
    const s = g.current;
    if (!s.on) {
      if (performance.now() - s.ended < 350) return; // the tap that just missed is not "again"
      s.on = true;
      s.score = 1;
      s.vx = (Math.random() - 0.5) * 120;
      s.vy = -520;
      setPhase('play');
      setScore(1);
      run();
      return;
    }
    // A generous reach: thumbs are bigger than the ball.
    if (Math.hypot(tapX - s.x, tapY - s.y) > 74) return;
    // Hit it off-centre and it flies the other way, and it gets a little livelier as you go.
    s.vx = s.vx * 0.3 + (s.x - tapX) * 5 + (Math.random() - 0.5) * 60;
    s.vy = -(440 + Math.min(120, s.score * 5));
    s.score += 1;
    setScore(s.score);
    navigator.vibrate?.(6);
    if (s.score === GOAL) findSecret('lost');
  };

  return (
    <button
      ref={area}
      type="button"
      data-keep-up
      aria-label="Keep the ball up. Tap the ball, or press the space bar, before it lands."
      style={{ height: H }}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        kick(e.clientX - r.left, e.clientY - r.top);
      }}
      onKeyDown={(e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        if (!e.repeat) kick(g.current.x + (Math.random() - 0.5) * 20, g.current.y);
      }}
      className="relative block w-full touch-manipulation select-none overflow-hidden rounded-3xl bg-secondary text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
    >
      <span aria-hidden className={`absolute inset-x-0 top-6 font-data text-[64px] font-extrabold leading-none tabular-nums text-white/20 ${phase === 'ready' ? 'opacity-0' : ''}`}>{score}</span>
      <span ref={shadow} aria-hidden className="absolute bottom-1.5 left-0 h-2 w-[50px] rounded-full bg-black" />
      <span ref={ball} aria-hidden className="absolute left-0 top-0 h-[50px] w-[50px] rounded-full will-change-transform" style={{ background: 'radial-gradient(circle at 36% 30%, #EE6A5D 0 8%, #D5483D 52%, #A93229 100%)' }}>
        <span className="absolute left-[11px] top-[8px] h-[7px] w-[13px] -rotate-[32deg] rounded-full bg-white/85" />
      </span>
      {phase !== 'play' && (
        <span className="absolute inset-x-4 top-[100px] text-body font-semibold">
          {phase === 'ready' ? line : score >= best ? `${score}. Your best yet. Again?` : `${score}. Your best is ${best}. Again?`}
        </span>
      )}
    </button>
  );
}
