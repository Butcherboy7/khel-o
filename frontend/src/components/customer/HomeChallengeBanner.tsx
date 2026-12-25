'use client';

import { useEffect, useRef, useState } from 'react';
import type { Challenge } from '@/lib/api/challenges';
import { ChallengeTeaser } from '@/components/customer/ChallengeTeaser';
import { useChallengeToNudge } from '@/lib/challengeNudge';
import { BANNER_OPEN_MS, bannerDockedScript, isBannerDocked, markBannerDocked } from '@/lib/bannerDock';

const TICK = 200;
const CLOSE_MS = 620;

/**
 * The upcoming challenge at the top of Home. Open for 3 seconds, then it shrinks into the Challenges tab, where
 * the same challenge lives. The clock only runs while people can see it: not behind the holiday card, in a hidden
 * tab, or under a finger, a mouse or the keyboard. It never closes while someone is scrolled down the café list,
 * or within a moment of a tap, because that would move the list under their thumb. It comes with the page, so it
 * never pushes the page down on arrival.
 */
export function HomeChallengeBanner({ first = null }: { first?: Challenge | null }) {
  const slug = useChallengeToNudge(first)?.slug;
  const box = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const [state, setState] = useState<'open' | 'closed' | null>(first ? 'open' : null);

  useEffect(() => { if (slug) setState(isBannerDocked(slug) ? 'closed' : 'open'); }, [slug]);

  useEffect(() => {
    if (state !== 'open' || !slug) return;
    let seen = 0;
    let closing = 0;
    let touched = 0;
    const onTouch = () => { touched = performance.now(); };
    window.addEventListener('pointerdown', onTouch, { passive: true });
    const clock = window.setInterval(() => {
      const el = box.current;
      if (!el || document.visibilityState !== 'visible' || held.current || el.contains(document.activeElement)) return;
      if (document.querySelector('.festive-hello, [role="dialog"][aria-modal="true"]')) return;
      seen += TICK;
      if (seen < BANNER_OPEN_MS || window.scrollY > 40 || (touched && performance.now() - touched < 1500)) return;
      window.clearInterval(clock);
      const finish = () => { setState('closed'); markBannerDocked(slug); };
      const from = el.getBoundingClientRect();
      const tab = document.getElementById('home-tab-challenges')?.getBoundingClientRect();
      if (!tab || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return; }
      // The page closes up underneath while the card flies, so aim at where the tab will end up.
      const dx = tab.left + tab.width / 2 - (from.left + from.width / 2);
      const dy = tab.top - from.height + tab.height / 2 - (from.top + from.height / 2);
      const ease = 'cubic-bezier(.3,.7,.1,1)';
      // The space closes in one go, and everything below is held where it was and then glides up. Only transforms move,
      // so the phone does not lay out the whole café list again on every frame.
      const below: Element[] = [];
      for (let n = el.nextElementSibling; n; n = n.nextElementSibling) below.push(n);
      const top = below[0]?.getBoundingClientRect().top ?? 0;
      el.style.height = '0px';
      el.style.overflow = 'visible';
      el.style.pointerEvents = 'none';
      const gap = top - (below[0]?.getBoundingClientRect().top ?? 0);
      below.forEach((n) => n.animate([{ transform: `translateY(${gap}px)` }, { transform: 'none' }], { duration: CLOSE_MS, easing: ease }));
      (el.firstElementChild as HTMLElement | null)?.animate(
        [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.55 }, { transform: `translate(${dx}px, ${dy}px) scale(.12)`, opacity: 0 }],
        { duration: CLOSE_MS, easing: ease, fill: 'forwards' },
      );
      closing = window.setTimeout(finish, CLOSE_MS);
    }, TICK);
    return () => { window.clearInterval(clock); window.clearTimeout(closing); window.removeEventListener('pointerdown', onTouch); };
  }, [state, slug]);

  if (state !== 'open') return null;
  return (
    <>
    {first && <script dangerouslySetInnerHTML={{ __html: bannerDockedScript(first.slug) }} />}
    <div
      ref={box}
      data-challenge-banner
      className="relative z-10"
      onPointerEnter={() => { held.current = true; }}
      onPointerLeave={() => { held.current = false; }}
      onPointerCancel={() => { held.current = false; }}
    >
      <ChallengeTeaser where="home" first={first} className="mx-auto w-full max-w-6xl pb-3 pt-1" />
    </div>
    </>
  );
}
