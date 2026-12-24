'use client';

import { useEffect, useRef } from 'react';
import type { FestivePhase } from '@/lib/festive';

interface Bit { x: number; y: number; z: number; r: number; vy: number; sway: number; rate: number; phase: number; spin: number; color: string; gone: boolean }

const CONFETTI = ['#d0453c', '#fabe32', '#269654', '#5b93cf'];
const SECONDS = 7;

/** One soft flake, drawn once and stamped many times: white middle, cool edge so it still shows on our cream pages. */
function flakeSprite(soft: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return c;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(soft ? 0.25 : 0.5, 'rgba(255,255,255,0.95)');
  grad.addColorStop(soft ? 0.6 : 0.74, 'rgba(158,186,217,0.55)');
  grad.addColorStop(1, 'rgba(158,186,217,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/**
 * Snow that behaves like snow: far flakes are small, faint and slow, near ones big, soft and quicker, and all of
 * them drift on the same slow wind. The air is already full when it starts, then it thins out and stops.
 * From 28 Dec it is paper confetti instead. Drawn on one canvas that never catches a tap.
 */
export function FestiveFall({ phase, heavy, onDone }: { phase: NonNullable<FestivePhase>; heavy?: boolean; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    g.scale(dpr, dpr);
    const snow = phase === 'christmas';
    const sprites = [flakeSprite(false), flakeSprite(true)];
    const count = Math.min(heavy ? 230 : 160, Math.round((w * h) / (heavy ? 2100 : 3000)));
    const bits: Bit[] = Array.from({ length: count }, (_, i) => {
      const z = Math.random() ** 1.9; // most flakes are far away
      return {
        x: Math.random() * (w + 80) - 40, y: snow ? Math.random() * h * 1.25 - h * 0.25 : -Math.random() * h * 0.9, z,
        r: snow ? 1.6 + z * 6.2 : 3 + z * 3, vy: snow ? 38 + z * 95 : 120 + z * 130, sway: 6 + Math.random() * 18, rate: 0.5 + Math.random() * 0.9,
        phase: Math.random() * 6.28, spin: 2 + Math.random() * 5, color: CONFETTI[i % CONFETTI.length], gone: false,
      };
    });
    const start = performance.now();
    let last = start;
    let frame = 0;
    const draw = (now: number) => {
      const t = (now - start) / 1000;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (t >= SECONDS) { done.current(); return; }
      g.clearRect(0, 0, w, h);
      const veil = Math.min(1, t / 0.7) * Math.min(1, (SECONDS - t) / 1.6);
      const wind = 14 * Math.sin(t * 0.55) + 9 * Math.sin(t * 1.3 + 1) + (heavy ? 24 : 0);
      for (const b of bits) {
        if (b.gone) continue;
        b.y += b.vy * dt;
        b.x += wind * (0.35 + b.z) * dt;
        if (b.y > h + 12) {
          if (!snow || t > SECONDS - 2.6) { b.gone = true; continue; }
          b.y = -12;
          b.x = Math.random() * w;
        }
        const x = b.x + Math.sin(t * b.rate * 2 + b.phase) * b.sway;
        if (snow) {
          g.globalAlpha = veil * (0.55 + b.z * 0.4);
          const s = b.r * 2;
          g.drawImage(sprites[b.z > 0.6 ? 1 : 0], x - s / 2, b.y - s / 2, s, s);
        } else {
          g.save();
          g.globalAlpha = veil;
          g.translate(x, b.y);
          g.rotate(b.phase + t * b.spin * 0.6);
          g.scale(1, Math.cos(t * b.spin + b.phase)); // a slip of paper turning over
          g.fillStyle = b.color;
          g.fillRect(-b.r, -b.r * 0.6, b.r * 2, b.r * 1.2);
          g.restore();
        }
      }
      g.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [phase, heavy]);

  return <canvas ref={ref} aria-hidden data-festive-fall className="pointer-events-none fixed inset-0 z-toast h-full w-full" />;
}
