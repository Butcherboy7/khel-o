'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, X } from 'lucide-react';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { trackAction } from '@/lib/api/analyticsEvents';
import { adSource, joinedHere, recordJoin, suggestedHere, votedHere } from '@/lib/communityJoin';
import { getThisWeek } from '@/lib/api/community';
import { COMMUNITY_MEMBERS_FLOOR, COMMUNITY_URL } from '@/lib/challenge';
import { cn } from '@/lib/cn';
import { COOKIE_NOTICE_KEY } from '@/components/layout/CookieConsentBanner';

/** One next step after a win. Not in the group yet: the invite. In it: the first thing still undone
 *  (vote, suggest a café), else nothing. Same card on every confirmation screen. */
export function CommunityInviteCard({ where }: { where: string }) {
  // The real member count, only once it is big enough to mean something.
  const { data } = useQuery({ queryKey: ['community-week'], queryFn: getThisWeek, staleTime: 120_000, retry: false });
  const members = Math.max(data?.members ?? 0, COMMUNITY_MEMBERS_FLOOR);
  const [step, setStep] = useState<'join' | 'vote' | 'suggest' | 'done' | null>(null);
  useEffect(() => {
    setStep(!joinedHere() ? 'join' : !votedHere() && data?.poll && !data.poll.closed ? 'vote' : !suggestedHere() ? 'suggest' : 'done');
  }, [data?.poll]);
  if (step === null || step === 'done') return null;
  if (step !== 'join') {
    const vote = step === 'vote';
    return (
      <Link
        href={vote ? '/community#vote' : '/community#photos'}
        onClick={() => trackAction('community_next_step_tap', { where, step })}
        className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 text-text-primary transition-colors hover:border-primary/50"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-primary-dark">Your next step</span>
          <span className="block font-heading text-body-emphasis font-bold">{vote ? 'Help pick the next challenge' : 'Know a café we are missing?'}</span>
          <span className="block text-caption text-text-secondary">{vote ? 'One tap. Your vote counts.' : 'Tell us the name. We reach out to the owner.'}</span>
        </span>
        <ArrowRight className="h-4 w-4 flex-shrink-0 text-text-secondary" aria-hidden />
      </Link>
    );
  }
  return (
    <a
      href={COMMUNITY_URL}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => recordJoin(where)}
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#3B6B4A] bg-[#13221A] p-4 text-[#F4F1EC] transition-colors hover:border-[#7FE0A0] sm:flex-nowrap"
    >
      <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-[#25D366] text-[#0B1F12]">
        <WhatsAppIcon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-heading text-body-emphasis font-bold">{members}+ gamers are already in</span>
        <span className="block text-caption text-[#C9CBD3]">
          GTA 6 seat alerts, challenge drops and café news land in the KHEL-O WhatsApp Community first. Not in yet? You hear last.
        </span>
      </span>
      <span className="inline-flex min-h-[44px] w-full flex-none items-center justify-center gap-1.5 rounded-full bg-[#25D366] px-4 text-caption font-bold text-[#0B1F12] sm:w-auto">Join free</span>
    </a>
  );
}

/** Small green button for footers. */
export function CommunityButton({ where, className }: { where: string; className?: string }) {
  return (
    <a
      href={COMMUNITY_URL}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => recordJoin(where)}
      className={cn(
        'inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#25D366] px-4 text-caption font-bold text-[#0B1F12] transition-colors hover:bg-[#2EE073]',
        className,
      )}
    >
      <WhatsAppIcon className="h-4 w-4" aria-hidden />
      Join our WhatsApp Community
    </a>
  );
}

/** After a booking: where the last challenge's photos and results are. */
export function LastChallengeLink({ where }: { where: string }) {
  return (
    <Link
      href="/valorant"
      onClick={() => trackAction('community_page_tap', { where })}
      className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3 text-text-primary transition-colors hover:border-primary/50"
    >
      <span className="flex flex-shrink-0 -space-x-3" aria-hidden>
        {['/challenges/valorant-5v5-xqz/champions-900.webp', '/challenges/valorant-5v5-xqz/runners-up-900.webp', '/community/prize.webp'].map((src) => (
          // eslint-disable-next-line @next/next/no-img-element -- small static photos from /public
          <img key={src} src={src} alt="" loading="lazy" className="h-11 w-11 rounded-full border-2 border-card object-cover" />
        ))}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-heading text-body-emphasis font-bold">See the last challenge</span>
        <span className="block text-caption text-text-secondary">Valorant 5v5 at XQZ. Team NHK took the crown.</span>
      </span>
      <ArrowRight className="h-4 w-4 flex-shrink-0 text-text-secondary" aria-hidden />
    </Link>
  );
}

const STRIP_DISMISS_KEY = 'khelo.drops.strip.dismissed';

/** For people who came from one ad and are browsing without reserving: a slim bar that appears
 *  after they have scrolled or lingered. Only for that campaign, never once joined or dismissed. */
export function CampaignJoinStrip({ campaign, where }: { campaign: string; where: string }) {
  const [show, setShow] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem(STRIP_DISMISS_KEY) === '1';
    } catch {
      /* private window */
    }
    if (dismissed || joinedHere()) return;
    const cookieDone = () => {
      try {
        return !!localStorage.getItem(COOKIE_NOTICE_KEY);
      } catch {
        return true;
      }
    };
    let ready = false;
    const tryReveal = () => {
      // Wait for the cookie notice to go (it sits in the same spot) and the ad tag to be known.
      if (!ready || !cookieDone() || adSource() !== campaign) return;
      setShow(true);
      trackAction('drops_join_strip_shown', { campaign });
      cleanup();
    };
    const onScroll = () => {
      if (window.scrollY > 260) {
        ready = true;
        tryReveal();
      }
    };
    const timer = window.setTimeout(() => {
      ready = true;
    }, 5000);
    const poll = window.setInterval(tryReveal, 1000);
    function cleanup() {
      window.clearTimeout(timer);
      window.clearInterval(poll);
      window.removeEventListener('scroll', onScroll);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return cleanup;
  }, [campaign]);

  if (!show || gone) return null;
  const close = () => {
    setGone(true);
    trackAction('drops_join_strip_dismissed', { campaign });
    try {
      sessionStorage.setItem(STRIP_DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  };
  return (
    <div
      role="region"
      aria-label="WhatsApp alerts"
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+72px)] z-40 mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-[#3B6B4A] bg-[#13221A] p-2.5 pl-3.5 text-[#F4F1EC] shadow-lg"
    >
      <p className="min-w-0 flex-1 text-caption leading-snug">
        <span className="font-bold">{COMMUNITY_MEMBERS_FLOOR}+ gamers get seat alerts first.</span> Join before they fill.
      </p>
      <a
        href={COMMUNITY_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => {
          recordJoin(where);
          setGone(true);
        }}
        className="inline-flex min-h-[44px] flex-none items-center gap-1.5 rounded-full bg-[#25D366] px-4 text-caption font-bold text-[#0B1F12]"
      >
        <WhatsAppIcon className="h-4 w-4" aria-hidden /> Join
      </a>
      <button type="button" onClick={close} aria-label="Dismiss" className="inline-flex h-11 w-9 flex-none items-center justify-center text-[#F4F1EC]/70">
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
