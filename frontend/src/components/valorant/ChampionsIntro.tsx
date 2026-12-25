'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { listSubjectReviews } from '@/lib/api/reviews';
import { VALORANT_RESULT as R } from '@/challenges/valorant-5v5-xqz-result';
import { ChampionsReveal } from './ChampionsReveal';
import { anton } from './fonts';
import reveal from './reveal.module.css';
import { cn } from '@/lib/cn';
import Link from 'next/link';
import { FEATURED_CHALLENGE_SLUG } from '@/lib/challenge';
import { useBackCloses } from '@/hooks/useDismiss';

const SEEN = 'khelo.champions-intro.v1';
const TAB_CLICK = 'khelo.tab-click';
export const RESULT_CARD_ID = 'valorant-result-card';

/**
 * The first time someone taps Community, the Valorant champions play full screen with the tournament's
 * comments floating up, then the whole thing collapses into the result card on the community page.
 * Once per device. Not shown for reduced motion, or to people who land on /community from a link.
 */
export function ChampionsIntro() {
  const [show, setShow] = useState(false);
  const [closing, setClosing] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const fromTab = sessionStorage.getItem(TAB_CLICK) === '1';
      sessionStorage.removeItem(TAB_CLICK);
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (fromTab && !reduced && !localStorage.getItem(SEEN)) {
        localStorage.setItem(SEEN, '1');
        setShow(true);
      }
    } catch { /* private window: no intro */ }
  }, []);

  const { data } = useQuery({ queryKey: ['subject-reviews', R.slug, 'intro'], queryFn: () => listSubjectReviews(R.slug, { limit: 12 }), enabled: show, staleTime: 60_000, retry: false });

  function collapse() {
    if (closing) return;
    const card = document.getElementById(RESULT_CARD_ID);
    const el = root.current;
    if (el && card) {
      const r = card.getBoundingClientRect();
      el.style.transformOrigin = `${r.left + r.width / 2}px ${r.top + r.height / 2 + window.scrollY * 0}px`;
    }
    setClosing(true);
    window.setTimeout(() => {
      setShow(false);
      card?.classList.add('ring-4', 'ring-[#F2C94C]');
      window.setTimeout(() => card?.classList.remove('ring-4', 'ring-[#F2C94C]'), 1400);
    }, 680);
  }

  useBackCloses(show && !closing, collapse);

  useEffect(() => {
    if (!show) return;
    const t = window.setTimeout(collapse, 13000);
    return () => window.clearTimeout(t);
  }, [show]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!show) return null;
  return (
    <div ref={root} role="dialog" aria-label="Valorant 5v5 champions" className={cn('fixed inset-0 z-[200] overflow-y-auto bg-[#0b0708]', anton.variable, closing && reveal.collapse)}>
      <ChampionsReveal reviews={(data?.items ?? []).map((r) => ({ id: r.id, name: r.gamerName, rating: r.rating, comment: r.comment }))} />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-black/70 to-transparent px-4 pb-6 pt-16">
        <div className="pointer-events-auto flex flex-col items-center gap-2">
          <Link href={`/challenge/${FEATURED_CHALLENGE_SLUG}`} className="btn-depth inline-flex min-h-[52px] items-center gap-2 rounded-full bg-primary px-6 font-bold text-white">
            Dethrone them at VALO 2.0 <ArrowRight className="h-5 w-5" aria-hidden />
          </Link>
          <button type="button" onClick={collapse} className="min-h-[44px] px-4 text-[15px] font-semibold text-white/85 underline underline-offset-4">
            Go to the community
          </button>
        </div>
      </div>
    </div>
  );
}
