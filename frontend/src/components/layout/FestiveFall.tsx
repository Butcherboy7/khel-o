'use client';

import { useEffect, useRef } from 'react';
import type { FestivePhase } from '@/lib/festive';

interface Bit { x: number; y: number; z: number; r: number; vy: number; sway: number; rate: number; phase: number; spin: number; color: string; gone: boolean; star: boolean }

const CONFETTI = ['#d0453c', '#fabe32', '#269654', '#5b93cf'];
const SECONDS = 7;

/** One soft tuft, drawn once and stamped many times. Icy blue fading out evenly: a white dot vanishes on our cream pages. */
function tuft(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return c;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(206,223,241,1)');
  grad.addColorStop(0.45, 'rgba(206,223,241,0.85)');
  grad.addColorStop(1, 'rgba(206,223,241,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** A six-armed crystal, for the few flakes close enough to see. */
function crystal(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d');
  if (!g) return c;
  g.translate(48, 48);
  g.lineCap = 'round';
  for (const [color, width] of [['rgba(140,174,212,0.9)', 7], ['#f4f9ff', 3.4]] as const) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    for (let k = 0; k < 6; k += 1) {
      const a = (k * Math.PI) / 3;
      const at = (r: number, off = 0): [number, number] => [Math.cos(a + off) * r, Math.sin(a + off) * r];
      g.moveTo(0, 0);
      g.lineTo(...at(40));
      for (const [from, to, off] of [[16, 25, 0.5], [27, 37, 0.32]] as const) {
        g.moveTo(...at(to, off));
        g.lineTo(...at(from));
        g.lineTo(...at(to, -off));
      }
    }
    g.stroke();
  }
  return c;
}

/**
 * Snow that behaves like snow: far flakes are small, faint and slow, near ones bigger and quicker, a few of them crystals, and all of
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
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5); // soft flakes: sharper only costs battery
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    g.scale(dpr, dpr);
    const snow = phase === 'christmas';
    const sprites = { tuft: tuft(), crystal: crystal() };
    const count = Math.min(heavy ? 360 : 260, Math.round((w * h) / (snow ? (heavy ? 1300 : 1900) : 3000)));
    const bits: Bit[] = Array.from({ length: count }, (_, i) => {
      const z = Math.random() ** 1.9; // most flakes are far away
      return {
        x: Math.random() * (w + 80) - 40, y: snow ? Math.random() * h * 1.25 - h * 0.25 : -Math.random() * h * 0.9, z,
        r: snow ? 1.8 + z * 5 : 3 + z * 3, vy: snow ? 38 + z * 95 : 120 + z * 130, sway: 6 + Math.random() * 18, rate: 0.5 + Math.random() * 0.9,
        phase: Math.random() * 6.28, spin: 2 + Math.random() * 5, color: CONFETTI[i % CONFETTI.length], gone: false, star: z > 0.42 && i % 2 === 0,
      };
    });
    const start = performance.now();
    let last = start;
    let frame = 0;
    let frames = 0;
    let slow = 0;
    const draw = (now: number) => {
      const t = (now - start) / 1000;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // A phone that can't keep up gets lighter snow, not a stuttering page.
      if ((frames += 1) > 5 && dt > 0.024 && (slow += 1) >= 8 && bits.length > 40) { bits.length = Math.ceil(bits.length / 2); slow = 0; }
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
          g.globalAlpha = veil * (b.star ? 0.95 : 0.7 + b.z * 0.25);
          if (b.star) {
            const s = 9 + b.z * 13;
            g.save();
            g.translate(x, b.y);
            g.rotate(b.phase + t * (b.spin - 4.5) * 0.22);
            g.drawImage(sprites.crystal, -s / 2, -s / 2, s, s);
            g.restore();
          } else {
            const s = b.r * 2;
            g.drawImage(sprites.tuft, x - s / 2, b.y - s / 2, s, s);
          }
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

  return <canvas ref={ref} aria-hidden data-festive-fall className="pointer-events-none fixed inset-0 z-[45] h-full w-full" />;
}
