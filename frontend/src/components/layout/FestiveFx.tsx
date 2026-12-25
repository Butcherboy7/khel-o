'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { type FestivePhase, festiveGreetings, festiveHello, festivePhase, helloPlain, helloQuiet } from '@/lib/festive';
import { FestiveFall } from '@/components/layout/FestiveFall';
import { SnowCap } from '@/components/layout/FestiveDecor';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { afterPageLoad } from '@/lib/afterPageLoad';
import { trackAction } from '@/lib/api/analyticsEvents';

const SEEN = 'khelo-festive-hello';
/** Where the hello card goes when tapped (founder's pick for the holidays). */
const HELLO_CAFE = { name: 'XQZ, Gachibowli', href: '/cafe/xqz-hyderabad-gachibowli' };
const CARD = 'festive-hello relative flex items-center gap-3 rounded-2xl border border-border bg-card py-3 pl-3 pr-5 shadow-overlay';

interface Burst {
  id: number;
  phase: NonNullable<FestivePhase>;
  heavy: boolean;
}

/**
 * 24 Dec to 3 Jan. Opening the site shows a hello with a few seconds of snow (confetti from 28 Dec), once
 * per visit; the card opens a café when tapped, and the challenge sheet waits for it to leave. Tapping the logo or the present on Home drops more with a greeting. Never blocks a tap, never moves anything on the page,
 * and stays off for people who ask their phone for less motion (they still get the greeting).
 */
export function FestiveFx() {
  const pathname = usePathname();
  const [burst, setBurst] = useState<Burst | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [hello, setHello] = useState<ReturnType<typeof festiveHello>>(null);
  const taps = useRef(0);
  const timers = useRef<number[]>([]);
  const later = useCallback((fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); }, []);

  const fall = useCallback((heavy = false) => {
    const phase = festivePhase();
    if (!phase || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setBurst({ id: Date.now(), phase, heavy });
  }, []);

  useEffect(() => {
    const held = timers.current;
    return () => held.forEach((t) => window.clearTimeout(t));
  }, []);

  // Browser tab icon. Swapped here, not in the page's HTML, so Google keeps the normal one in search results.
  useEffect(() => {
    if (!festivePhase()) return;
    const swap = () => document.querySelector('link[rel="icon"]')?.setAttribute('href', '/icons/xmas/icon-192x192.png');
    swap();
    const again = [1500, 5000].map((ms) => window.setTimeout(swap, ms)); // some pages send their icon tag late
    return () => again.forEach((t) => window.clearTimeout(t));
  }, [pathname]);

  useEffect(() => {
    const words = festiveHello();
    // A booking page may be playing the booking-confirmed moment, which has its own festive look.
    if (!words || helloQuiet(pathname) || /^\/bookings\/./.test(pathname)) return;
    let gone = false;
    // The snow waits until the page itself is ready, so it never slows down the first screen.
    afterPageLoad().then(() => gone || later(() => {
      if (gone) return;
      // Marked as seen only once it is on screen: a slow first load can swap the page before that.
      try {
        if (sessionStorage.getItem(SEEN)) return;
        sessionStorage.setItem(SEEN, '1');
      } catch { return; }
      fall();
      setHello(words);
      later(() => setHello(null), 3500);
    }, 200));
    return () => { gone = true; };
  }, [pathname, fall, later]);

  useEffect(() => {
    if (pathname !== '/' || !festivePhase()) return;
    const onTap = (e: MouseEvent) => {
      if (!(e.target as Element | null)?.closest?.('[data-brand-home],[data-festive-egg]')) return;
      const lines = festiveGreetings();
      if (!lines.length) return;
      fall(true);
      setNote(lines[Math.min(taps.current, lines.length - 1)]);
      if (taps.current === 0) trackAction('festive_logo_tapped', { phase: festivePhase() ?? '' });
      taps.current += 1;
      const mine = taps.current;
      later(() => { if (taps.current === mine) setNote(null); }, 4000);
    };
    // Capture: the present redraws itself when tapped, and by the bubble phase the tapped shape is already gone.
    document.addEventListener('click', onTap, true);
    return () => document.removeEventListener('click', onTap, true);
  }, [pathname, fall, later]);

  const plain = helloPlain(pathname);
  const inside = (h: NonNullable<typeof hello>) => (
    <>
      <SnowCap className="-top-[7px] left-4 w-[70%]" />
      <BrandLogo size={56} className="h-14 w-14 flex-none rounded-xl" />
      <span>
        <span className="block font-heading text-h2 font-bold text-primary">{h.title}</span>
        <span className="block text-body text-text-primary">{h.line}</span>
        {!plain && <span className="mt-1 flex items-center gap-0.5 text-body font-bold text-text-primary">Play at {HELLO_CAFE.name}<ChevronRight className="h-4 w-4" aria-hidden /></span>}
      </span>
    </>
  );

  return (
    <>
      {burst && <FestiveFall key={burst.id} phase={burst.phase} heavy={burst.heavy} onDone={() => setBurst(null)} />}
      <div role="status" className="pointer-events-none fixed inset-x-0 top-20 z-toast flex justify-center px-4">
        {hello && !note && (
          plain ? (
            <div className={CARD}>{inside(hello)}</div>
          ) : (
            <Link
              href={HELLO_CAFE.href}
              onClick={() => { trackAction('festive_hello_tapped', { phase: festivePhase() ?? '' }); setHello(null); }}
              className={`${CARD} pointer-events-auto`}
            >
              {inside(hello)}
            </Link>
          )
        )}
        {note && <p className="rounded-xl bg-text-primary px-4 py-3 text-center text-body font-semibold text-white shadow-float">{note}</p>}
      </div>
    </>
  );
}
