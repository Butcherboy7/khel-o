'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { ChevronDown, CirclePlay, HelpCircle, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { GUIDES, type GuideId, type GuideStep } from '@/lib/acquisition/guides';

/* ------------------------------------------------------------------ start a walkthrough from anywhere */
export function startGuide(id: GuideId) {
  window.dispatchEvent(new CustomEvent('acq-guide', { detail: id }));
}
const SEEN = (id: GuideId) => `acq-guide-seen-${id}`;
/** The tour no longer starts by itself (it kept coming back at every login). People open it with the Tutorial button. */
export function useFirstVisitGuide(_id: GuideId, _ready: boolean) { /* intentionally does nothing */ }

/** Which tour fits the page the person is on. */
export function guideForPath(path: string): GuideId {
  if (/^\/intern\/cafes\/[^/]+/.test(path)) return 'cafe';
  if (path.startsWith('/intern/cafes')) return 'cafes';
  if (path.startsWith('/intern/follow-ups')) return 'followups';
  return 'welcome';
}

function visible(sel: string): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden') return el;
  }
  return null;
}

/* ------------------------------------------------------------------ the spotlight */
/**
 * Dims the page, cuts a window around the real control, and explains it in one or two lines.
 * The page underneath stays usable: people can tap the real button while the guide is open.
 */
export function GuideHost() {
  const [id, setId] = useState<GuideId | null>(null);
  const [steps, setSteps] = useState<GuideStep[]>([]);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [narrow, setNarrow] = useState(false);
  const target = useRef<HTMLElement | null>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    if (id) { try { localStorage.setItem(SEEN(id), '1'); } catch { /* ignore */ } }
    // A step that switched to another phone tab puts the person back where the work is.
    if (steps.some((x) => x.tab)) window.dispatchEvent(new CustomEvent('acq-tab', { detail: 'work' }));
    setId(null); setRect(null); target.current = null;
  }, [id, steps]);

  const pathname = usePathname();
  useEffect(() => {
    const on = (e: Event) => { const g = (e as CustomEvent<GuideId>).detail; if (GUIDES[g]) { document.getElementById(`sec-${g}`)?.dispatchEvent(new CustomEvent('acq-open')); setSteps(GUIDES[g].steps); setI(0); setId(g); } };
    window.addEventListener('acq-guide', on);
    return () => window.removeEventListener('acq-guide', on);
  }, []);
  // ?tour=<id> in the address opens a walkthrough once the page has drawn (the Help page links here).
  useEffect(() => {
    setId(null); setRect(null);
    const q = new URLSearchParams(window.location.search).get('tour') as GuideId | null;
    if (!q || !GUIDES[q]) return;
    const t = setTimeout(() => {
      startGuide(q);
      const u = new URL(window.location.href); u.searchParams.delete('tour'); window.history.replaceState(window.history.state, '', u.toString());
    }, 900);
    return () => clearTimeout(t);
  }, [pathname]);

  // Find the step's target (switching tabs on a phone if needed); skip steps with nothing to point at.
  useEffect(() => {
    if (!id) return;
    const s = steps[i];
    if (!s) { close(); return; }
    let cancelled = false;
    const find = (attempt: number) => {
      if (cancelled) return;
      const el = visible(s.target);
      if (!el) {
        if (attempt === 0 && s.tab) { window.dispatchEvent(new CustomEvent('acq-tab', { detail: s.tab })); setTimeout(() => find(1), 120); return; }
        if (attempt < 3) { setTimeout(() => find(attempt + 1), 150); return; }
        setI((n) => n + 1); // nothing to show on this screen: move on
        return;
      }
      target.current = el;
      // Clear the sticky header (and the tabs on a phone); on a phone keep the bottom free for the guide card.
      const r = el.getBoundingClientRect();
      const top = window.innerWidth < 1024 ? 128 : Math.max(24, (window.innerHeight - Math.min(r.height, window.innerHeight * 0.6)) / 2);
      if (getComputedStyle(el).position !== 'fixed') window.scrollTo({ top: Math.max(0, window.scrollY + r.top - top), behavior: 'smooth' });
      setTimeout(() => { if (!cancelled) setRect(el.getBoundingClientRect()); }, 380);
    };
    setRect(null);
    find(0);
    return () => { cancelled = true; };
  }, [id, i, steps, close]);

  // Follow the target while the page scrolls or resizes.
  useEffect(() => {
    if (!id) return;
    let raf = 0;
    const upd = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { setNarrow(window.innerWidth < 640); if (target.current) setRect(target.current.getBoundingClientRect()); }); };
    upd();
    window.addEventListener('scroll', upd, true);
    window.addEventListener('resize', upd);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') setI((n) => n + 1);
      if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener('keydown', key);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('scroll', upd, true); window.removeEventListener('resize', upd); window.removeEventListener('keydown', key); };
  }, [id, close]);

  useLayoutEffect(() => { if (rect) nextBtn.current?.focus({ preventScroll: true }); }, [rect, i]);

  if (!id || typeof document === 'undefined') return null;
  const s = steps[i];
  const last = i === steps.length - 1;
  const pad = 6;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cardW = Math.min(340, vw - 24);
  const below = rect ? rect.bottom + 12 + 190 < vh : true;
  const cardStyle: React.CSSProperties = narrow || !rect
    ? {}
    : { left: Math.min(Math.max(12, rect.left), vw - cardW - 12), top: below ? rect.bottom + pad + 10 : undefined, bottom: below ? undefined : vh - rect.top + pad + 10, width: cardW };

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[90]" role="dialog" aria-modal="false" aria-label={`How it works: ${GUIDES[id].title}`}>
      {rect ? (
        <div aria-hidden className="absolute rounded-xl ring-2 ring-white/90 transition-all duration-300 ease-out motion-reduce:transition-none"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: '0 0 0 9999px rgba(17,19,24,0.62)' }} />
      ) : <div aria-hidden className="absolute inset-0 bg-[rgba(17,19,24,0.62)]" />}

      {s && (
        <div style={cardStyle}
          className={cn('pointer-events-auto absolute rounded-2xl bg-card p-4 text-text-primary shadow-[0_12px_32px_rgba(17,19,24,0.28)]',
            (narrow || !rect) && 'inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))]')}>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-h3">{s.title}</p>
              <p className="mt-1 text-body text-text-secondary">{s.body}</p>
            </div>
            <button type="button" onClick={close} aria-label="Close the guide" className="-m-1 rounded-lg p-2 text-text-secondary hover:bg-surface"><X className="h-4 w-4" /></button>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <div className="flex flex-1 gap-1" aria-label={`Step ${i + 1} of ${steps.length}`}>
              {steps.map((_, k) => <span key={k} className={cn('h-1.5 rounded-full transition-all', k === i ? 'w-5 bg-primary' : 'w-1.5 bg-border')} />)}
            </div>
            {i > 0 && <button type="button" onClick={() => setI(i - 1)} className="h-10 rounded-xl px-3 text-body font-semibold text-text-secondary hover:bg-surface">Back</button>}
            <button ref={nextBtn} type="button" onClick={() => (last ? close() : setI(i + 1))} className="btn-depth h-10 rounded-xl bg-primary px-5 text-body font-semibold text-white">{last ? 'Got it' : 'Next'}</button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ the "?" next to every step */
/**
 * A small "?" that opens a short explanation, a "Show me how" walkthrough, and answers to common doubts.
 * Tap to open (works the same on a phone and a computer); tap outside or Esc to close.
 */
export function HelpTip({ id, className }: { id: GuideId; className?: string }) {
  const g = GUIDES[id];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <span className={cn('relative inline-flex', className)}>
      <button ref={btn} type="button" aria-expanded={open} aria-label={`Help: ${g.title}`} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
        className={cn('inline-flex h-9 w-9 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface hover:text-primary', open && 'bg-primary/10 text-primary')}>
        <HelpCircle className="h-[18px] w-[18px]" aria-hidden />
      </button>
      {open && (
        <>
          <div aria-hidden className="fixed inset-0 z-[84] bg-black/30 sm:hidden" />
          <div ref={box} role="dialog" aria-label={g.title} onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[85] max-h-[75vh] overflow-y-auto rounded-2xl border border-border bg-card p-4 text-left shadow-[0_12px_32px_rgba(17,19,24,0.22)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[340px]">
            <div className="flex items-start gap-2">
              <p className="flex-1 text-h3 text-text-primary">{g.title}</p>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close help" className="-m-1 rounded-lg p-2 text-text-secondary hover:bg-surface"><X className="h-4 w-4" /></button>
            </div>
            <p className="mt-1 text-body text-text-secondary">{g.tip}</p>
            <button type="button" onClick={() => { setOpen(false); startGuide(id); }} className="btn-depth mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-body font-semibold text-white">
              <CirclePlay className="h-4 w-4" aria-hidden /> Show me how
            </button>
            {g.doubts.length > 0 && (
              <div className="mt-4">
                <p className="mb-1 text-caption font-semibold text-text-primary">Common doubts</p>
                <ul className="divide-y divide-border">
                  {g.doubts.map((d, k) => (
                    <li key={d.q}>
                      <button type="button" aria-expanded={q === k} onClick={() => setQ(q === k ? null : k)} className="flex min-h-11 w-full items-center gap-2 py-2 text-left text-body text-text-primary">
                        <span className="flex-1">{d.q}</span>
                        <ChevronDown className={cn('h-4 w-4 flex-shrink-0 text-text-secondary transition-transform', q === k && 'rotate-180')} aria-hidden />
                      </button>
                      {q === k && <p className="pb-3 text-body text-text-secondary">{d.a}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </>
      )}
    </span>
  );
}
