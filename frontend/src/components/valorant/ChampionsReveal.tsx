'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, RotateCcw, SkipForward } from 'lucide-react';
import { FloatingReviews, type FloatReview } from './FloatingReviews';
import reveal from './reveal.module.css';
import { VALORANT_RESULT as R } from '@/challenges/valorant-5v5-xqz-result';
import { cn } from '@/lib/cn';
import css from './champions.module.css';

const COLORS = ['#D0463C', '#F2C94C', '#25D366', '#F4F1EC'];

/** One short confetti burst on a canvas; removes itself when done. Skipped for reduced motion. */
function useConfetti(run: number, enabled: boolean) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !enabled) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = (canvas.width = canvas.offsetWidth);
    const h = (canvas.height = canvas.offsetHeight);
    const bits = Array.from({ length: 40 }, () => ({
      x: w / 2 + (Math.random() - 0.5) * 80,
      y: h * 0.38,
      vx: (Math.random() - 0.5) * 12,
      vy: -Math.random() * 11 - 4,
      s: 5 + Math.random() * 6,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.4,
      c: COLORS[Math.floor(Math.random() * COLORS.length)],
    }));
    let raf = 0;
    const start = performance.now();
    const delay = window.setTimeout(function loop() {
      const t = performance.now() - start - 1100;
      ctx.clearRect(0, 0, w, h);
      if (t > 1400) return;
      for (const b of bits) {
        b.vy += 0.32;
        b.x += b.vx;
        b.y += b.vy;
        b.r += b.vr;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.r);
        ctx.fillStyle = b.c;
        ctx.globalAlpha = Math.max(0, 1 - t / 1400);
        ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
        ctx.restore();
      }
      raf = requestAnimationFrame(loop);
    }, 1100);
    return () => {
      window.clearTimeout(delay);
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, w, h);
    };
  }, [run, enabled]);
  return ref;
}

/**
 * The reveal. The whole final page is in the server HTML (Google reads it, reduced motion sees it);
 * CSS animations stagger it in. Skip shows the end state straight away; Replay plays it again.
 */
export function ChampionsReveal({ reviews = [], showBack = false }: { reviews?: FloatReview[]; showBack?: boolean }) {
  const router = useRouter();
  const [closing, setClosing] = useState(false);
  const [run, setRun] = useState(0);
  const [still, setStill] = useState(false);
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    setReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);
  const canvas = useConfetti(run, !still && !reduced);
  const letters = Array.from(R.champions.label.toUpperCase());

  return (
    <header className={cn(css.stage, still && css.still, closing && reveal.collapse)} style={closing ? { transformOrigin: '50% 100%' } : undefined}>
      <div className={css.grain} aria-hidden />
      <div key={run} className="relative mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 pb-10 pt-16 lg:flex-row lg:items-center lg:gap-10 lg:py-12">
        <div className="flex min-w-0 flex-1 flex-col gap-4 lg:flex-[1.15]">
          <p className={cn(css.anim, css.fadeUp, 'font-data text-caption font-bold uppercase tracking-[0.16em] text-[#F2C94C]')}>
            Valorant 5v5 · {R.venue} · {R.dateLabel}
          </p>
          <p className={cn(css.title, css.champ, css.anim, css.spray, 'text-[clamp(2.4rem,11vw,4.2rem)]')} style={{ ['--d' as string]: '0s' }}>
            Champions
          </p>
          <h1 className={cn(css.title, css.team, css.shake, 'flex flex-wrap text-[clamp(3.6rem,19vw,8.5rem)]')} aria-label={`${R.champions.label}, Valorant 5v5 champions`}>
            {letters.map((ch, i) => (
              <span key={i} aria-hidden className={cn(css.anim, css.slam)} style={{ ['--d' as string]: `${0.35 + i * 0.07}s`, whiteSpace: 'pre' }}>
                {ch}
              </span>
            ))}
          </h1>
          <div className={cn(css.card, css.anim, css.dropIn, 'w-full max-w-xl')} style={{ ['--tilt' as string]: '-2deg', ['--d' as string]: '0.9s' }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- static event photo */}
            <img src={R.champions.photo} alt={R.champions.alt} width={1600} height={900} className="aspect-video w-full object-cover" />
            <span className={css.cap}>Champions · {R.champions.name}</span>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-3 lg:flex-[0.85]">
          <p className={cn(css.anim, css.fadeUp, 'font-data text-caption font-bold uppercase tracking-[0.16em] text-white/70')} style={{ ['--d' as string]: '1.8s' }}>
            Runners-up
          </p>
          <p className={cn(css.title, css.anim, css.riseIn, 'text-[clamp(2rem,9vw,3.4rem)] text-white')} style={{ ['--d' as string]: '1.9s', ['--tilt' as string]: '0deg' }}>
            {R.runnersUp.label}
          </p>
          <div className={cn(css.card, css.anim, css.riseIn, 'w-full max-w-sm')} style={{ ['--tilt' as string]: '1.5deg', ['--d' as string]: '2.1s' }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- static event photo */}
            <img src={R.runnersUp.photo} alt={R.runnersUp.alt} width={1000} height={1000} className="aspect-square w-full object-cover" />
            <span className={css.cap}>Runners-up · {R.runnersUp.name}</span>
          </div>
        </div>
      </div>
      {!still && !reduced && <FloatingReviews key={run} reviews={reviews} />}
      <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />

      {showBack && (
        <button
          type="button"
          onClick={() => {
            // Collapse into the community, then go there; the card lights up when it lands.
            try { sessionStorage.setItem('khelo.landed', '1'); } catch { /* ignore */ }
            if (reduced) { router.push('/community'); return; }
            setClosing(true);
            window.setTimeout(() => router.push('/community'), 650);
          }}
          className="absolute left-3 top-3 inline-flex min-h-[44px] items-center gap-1 rounded-full bg-white/10 pl-2 pr-4 text-caption font-bold text-white hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F2C94C]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden /> Community
        </button>
      )}
      <div className="absolute right-3 top-3 flex gap-2">
        {!still && !reduced && (
          <button type="button" onClick={() => setStill(true)} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/10 px-4 text-caption font-bold text-white hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F2C94C]">
            <SkipForward className="h-4 w-4" aria-hidden /> Skip
          </button>
        )}
        {still && !reduced && (
          <button type="button" onClick={() => { setStill(false); setRun((n) => n + 1); }} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/10 px-4 text-caption font-bold text-white hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F2C94C]">
            <RotateCcw className="h-4 w-4" aria-hidden /> Replay
          </button>
        )}
      </div>
    </header>
  );
}
