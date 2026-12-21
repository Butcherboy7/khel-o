'use client';

import { useCallback, useEffect, useRef } from 'react';
import { fireAnalyticsEvent } from '@/lib/api/analyticsEvents';

const MIN_VISIBLE_MS = 700; // a card that merely flew past is not "seen"
const MAX_IDS = 20;

/**
 * Cafés a person scrolled past without opening. A card counts as seen once it
 * is at least half on screen for 700ms; tapping it removes it from the list.
 * One batched `cafe_skipped` event goes out when they leave the list or hide
 * the tab, never one per card.
 *
 *   const { watch, opened } = useSkippedCafes('explore');
 *   <div ref={watch(cafe.id)} onClickCapture={() => opened(cafe.id)}>
 */
export function useSkippedCafes(where: string) {
  const seen = useRef(new Set<string>());
  const timers = useRef(new Map<Element, ReturnType<typeof setTimeout>>());
  const ids = useRef(new Map<Element, string>());
  const observer = useRef<IntersectionObserver | null>(null);

  const flush = useCallback(() => {
    if (seen.current.size === 0) return;
    const cafeIds = Array.from(seen.current).slice(0, MAX_IDS);
    seen.current.clear();
    fireAnalyticsEvent('cafe_skipped', { metadata: { cafeIds, where } });
  }, [where]);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    observer.current = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = ids.current.get(e.target);
          if (!id) continue;
          if (e.isIntersecting) {
            if (!timers.current.has(e.target)) {
              timers.current.set(e.target, setTimeout(() => seen.current.add(id), MIN_VISIBLE_MS));
            }
          } else {
            const t = timers.current.get(e.target);
            if (t) clearTimeout(t);
            timers.current.delete(e.target);
          }
        }
      },
      { threshold: 0.5 }
    );
    ids.current.forEach((_, el) => observer.current?.observe(el));
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onHide);
    const timerMap = timers.current;
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      observer.current?.disconnect();
      timerMap.forEach((t) => clearTimeout(t));
      timerMap.clear();
      flush();
    };
  }, [flush]);

  const watch = useCallback(
    (cafeId: string) => (el: Element | null) => {
      if (!el) return;
      ids.current.set(el, cafeId);
      observer.current?.observe(el);
    },
    []
  );

  const opened = useCallback((cafeId: string) => { seen.current.delete(cafeId); }, []);

  return { watch, opened };
}
