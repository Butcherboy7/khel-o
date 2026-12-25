'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { openLayer } from '@/lib/dismiss';

/** While `open`, the phone's back gesture, back button and the browser's back close this instead of leaving the page. */
export function useBackCloses(open: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => (open ? openLayer(() => close.current()) : undefined), [open]);
}

/** Drag further than this, or flick faster than this (px per ms), and it closes. */
const CLOSE_AT = 96;
const FLICK = 0.5;
const SPRING = 'translate 320ms cubic-bezier(0.32, 0.72, 0, 1)';

/** Is the finger inside something that can still scroll up? Then the drag is a scroll, not a close. */
function scrolledInside(from: HTMLElement | null, panel: HTMLElement): boolean {
  for (let el = from; el; el = el.parentElement) {
    if (el.scrollTop > 0) return true;
    if (el === panel) return false;
  }
  return false;
}

/**
 * Pull a bottom sheet down to close it. It follows the finger, resists when pulled up, and springs back if let go
 * early. Uses the CSS `translate` property, which stacks with whatever animation already moves the sheet.
 */
export function useSwipeDown(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
  opts: { /** Also for full-screen things (photos), not only sheets at the bottom. */ anywhere?: boolean; /** The sheet has its own leaving animation. */ ownExit?: boolean } = {},
): void {
  const close = useRef(onClose);
  close.current = onClose;
  const { anywhere = false, ownExit = false } = opts;

  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    let start: { x: number; y: number; t: number } | null = null;
    let dragging = false;
    let dy = 0;
    let timer = 0;

    const set = (y: number, animate: boolean) => {
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.style.transition = animate && !still ? SPRING : 'none';
      el.style.translate = y ? `0 ${y}px` : '';
    };
    const down = (e: TouchEvent) => {
      const t = e.touches[0];
      const target = e.target as HTMLElement;
      start = null;
      dragging = false;
      if (e.touches.length !== 1 || !t || target.closest('input, textarea, select, [data-no-swipe]')) return;
      // A box in the middle of a big screen is not a sheet: it has nowhere to go down to.
      if (!anywhere && el.getBoundingClientRect().bottom < window.innerHeight - 32) return;
      // Zoomed in: the finger is moving around the picture.
      if ((window.visualViewport?.scale ?? 1) > 1.05 || scrolledInside(target, el)) return;
      start = { x: t.clientX, y: t.clientY, t: e.timeStamp };
      dy = 0;
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t || e.touches.length !== 1) { if (dragging) set(0, true); start = null; dragging = false; return; }
      dy = t.clientY - start.y;
      if (!dragging) {
        const dx = Math.abs(t.clientX - start.x);
        if (Math.abs(dy) < 8 && dx < 8) return;
        if (dy <= 0 || dx > dy) { start = null; return; } // scrolling up, or a sideways swipe
        dragging = true;
        start = { x: t.clientX, y: t.clientY, t: e.timeStamp };
        dy = 0;
      }
      if (e.cancelable) e.preventDefault();
      set(dy > 0 ? dy : -Math.min(16, Math.sqrt(-dy) * 2), false);
    };
    const up = (e: TouchEvent) => {
      if (!dragging || !start) { start = null; return; }
      const speed = dy / Math.max(1, e.timeStamp - start.t);
      start = null;
      dragging = false;
      if (e.type === 'touchcancel' || !(dy > CLOSE_AT || (dy > 16 && speed > FLICK))) { set(0, true); return; }
      if (ownExit) { close.current(); return; }
      set(el.offsetHeight + 40, true);
      close.current();
      // Still here (it refused to close, e.g. mid-save): bring it back.
      timer = window.setTimeout(() => { if (el.isConnected) set(0, true); }, 700);
    };

    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
    };
  }, [open, ref, anywhere, ownExit]);
}

/** Both habits at once: back closes it, and so does pulling it down. */
export function useSheetHabits(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, opts?: Parameters<typeof useSwipeDown>[3]): void {
  useBackCloses(open, onClose);
  useSwipeDown(ref, open, onClose, opts);
}
