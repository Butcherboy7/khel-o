'use client';

import { useEffect, useRef } from 'react';
import { trackAction } from '@/lib/api/analyticsEvents';

export interface BookingState {
  tier?: string | null; date?: string | null; time?: string | null; hours?: number | null; players?: number | null;
  total?: number | null; blocked?: string | null; error?: string | null; signedIn?: boolean; hasPhone?: boolean;
}

/**
 * Logs what the gamer actually sees on the booking screen (console, date, time, price, or why Pay is blocked),
 * after each change settles, and the last state when they leave without paying. Without this the funnel only
 * knows "opened the booking screen" and "opened payment", nothing in between. At most 15 snapshots per visit.
 */
export function BookingStateBeacon({ cafeId, state, paid }: { cafeId: string; state: BookingState; paid: boolean }) {
  const last = useRef<BookingState>(state);
  const sent = useRef(0);
  const key = JSON.stringify(state);
  last.current = state;

  useEffect(() => {
    const t = setTimeout(() => {
      if (sent.current >= 15) return;
      sent.current += 1;
      trackAction('bk_state', { ...state, n: sent.current }, cafeId);
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cafeId]);

  const paidRef = useRef(paid);
  paidRef.current = paid;
  useEffect(() => {
    let done = false;
    const left = () => {
      if (done || paidRef.current) return;
      done = true;
      trackAction('bk_left', { ...last.current, snapshots: sent.current }, cafeId);
    };
    const onHide = () => { if (document.visibilityState === 'hidden') left(); };
    window.addEventListener('pagehide', left);
    document.addEventListener('visibilitychange', onHide);
    return () => { left(); window.removeEventListener('pagehide', left); document.removeEventListener('visibilitychange', onHide); };
  }, [cafeId]);
  return null;
}
