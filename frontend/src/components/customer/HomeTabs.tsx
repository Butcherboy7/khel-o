'use client';

import { Gta6ArtRotator } from '@/components/gta6/Gta6ArtRotator';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, MessageCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { DOCK_EVENT, isBannerDocked } from '@/lib/bannerDock';
import { rewardsLine } from '@/lib/challengeRewards';
import { useChallengeToNudge } from '@/lib/challengeNudge';
import { ChallengeGlyph } from '@/components/icons/ValorantIcon';
import { FestiveGift } from '@/components/layout/FestiveDecor';
import { customerPrice } from '@/lib/format';
import { listDrops, type DropListItem } from '@/lib/api/drops';
import { dropDestination, gameKey } from '@/lib/drops';
import { getChallenge, type Challenge } from '@/lib/api/challenges';
import { recordJoin } from '@/lib/communityJoin';
import { getThisWeek } from '@/lib/api/community';
import { NextTournamentBlock } from '@/components/challenge/NextTournamentBlock';
import { VALORANT_PHOTOS } from '@/challenges/valorant-5v5-xqz-result';
import { trackAction } from '@/lib/api/analyticsEvents';
import { COMMUNITY_MEMBERS_FLOOR, COMMUNITY_URL, FEATURED_CHALLENGE_SLUG, challengeDay, challengeStage, isUpcoming, openToAll, challengePoster, stageLine, teamPrices, teamSpots } from '@/lib/challenge';
import { useAuthStore } from '@/store/authStore';
import { useHomeBadges, type BadgeTab } from '@/lib/homeBadges';
import { RedBadge } from '@/components/customer/RedBadge';
import { PastChallenges } from '@/components/challenge/PastChallenges';
import { HostChallengeCard } from '@/components/challenge/HostChallengeCard';
import { PhoneCaptureCard } from '@/components/layout/PhoneNumberPrompt';

export type HomeTab = 'cafes' | 'drops' | 'challenges' | 'community';

const TABS: { key: HomeTab; label: string; badge?: BadgeTab }[] = [
  { key: 'cafes', label: 'Cafés' },
  { key: 'challenges', label: 'Challenges', badge: 'challenges' },
  { key: 'community', label: 'Community', badge: 'community' },
];

/** Cafés | Challenges | Community, with the red numbers. The tab you
 *  are on never shows its own number: opening a tab clears it. */
export function HomeTabRow({ tab, onTab, joinPill }: { tab: HomeTab; onTab: (t: HomeTab) => void; joinPill?: React.ReactNode }) {
  const { counts, markSeen } = useHomeBadges();
  // The Home banner closes into the Challenges tab: the tab then says which challenge is in it.
  const next = useChallengeToNudge();
  const [docked, setDocked] = useState<'no' | 'yes' | 'just now'>('no');
  const nextSlug = next?.slug;
  useEffect(() => {
    if (!nextSlug) return;
    if (isBannerDocked(nextSlug)) setDocked('yes');
    const land = () => setDocked('just now');
    window.addEventListener(DOCK_EVENT, land);
    return () => window.removeEventListener(DOCK_EVENT, land);
  }, [nextSlug]);

  // Being on a tab is what clears its number.
  useEffect(() => {
    const b = TABS.find((t) => t.key === tab)?.badge;
    if (b) markSeen(b);
  }, [tab, markSeen]);

  return (
    <div className="flex items-center gap-2 border-b border-border">
      <div role="tablist" aria-label="Home sections" className="-mb-px flex min-w-0 flex-1 overflow-x-auto scrollbar-hide">
        {TABS.map((t) => {
          const on = t.key === tab;
          const n = t.badge && !on ? counts[t.badge] : 0;
          const tag = t.key === 'challenges' && !on && next && docked !== 'no';
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`home-tab-${t.key}`}
              aria-selected={on}
              aria-controls="home-panel"
              onClick={() => onTab(t.key)}
              className={cn(
                'relative inline-flex flex-none items-center gap-1 px-2 pb-2.5 pt-2 text-[13px] transition-colors md:gap-1.5 md:px-4 md:text-body',
                on ? 'font-extrabold text-text-primary' : 'font-semibold text-text-secondary hover:text-text-primary',
              )}
            >
              {t.label}
              {tag ? (
                <span className={cn('inline-flex items-center gap-1 rounded-full bg-[#0A0809] px-1.5 py-0.5 text-[11px] font-bold text-[#FF6B77]', docked === 'just now' && 'dock-land')}>
                  <ChallengeGlyph game={next.game} className="h-3 w-3" /> {/valorant/i.test(next.game) ? 'Valorant' : 'New'}
                </span>
              ) : n > 0 && <RedBadge dot />}
              {on && <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-full bg-primary" />}
            </button>
          );
        })}
      </div>
      <FestiveGift />
      {joinPill}
    </div>
  );
}

// ------------------------------------------------------------------ Drops

const STATE_LABEL: Record<string, { text: string; cls: string }> = {
  early: { text: 'Live · early access', cls: 'text-error' },
  open: { text: 'Open to everyone', cls: 'text-success-dark' },
  soon: { text: 'Coming soon', cls: 'text-secondary' },
};

/** The official GTA VI art (Rockstar-approved) stands in as the cover for GTA drops. */
export const dropArt = (d: { game: string; coverImageUrl: string | null }) =>
  d.coverImageUrl || (/gta/i.test(d.game) ? '/drops/gta6-landscape-900.webp' : null);

function dropWhen(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}

function DropCard({ d }: { d: DropListItem }) {
  const meta = STATE_LABEL[d.state] ?? STATE_LABEL.soon;
  const soon = d.state === 'soon';
  return (
    <Link
      href={`/drops/${d.slug}`}
      className="flex gap-3 rounded-2xl border border-border bg-card p-3 shadow-card transition hover:border-primary/40 md:flex-col"
    >
      <div
        className="h-[88px] w-[88px] flex-none overflow-hidden rounded-xl bg-gradient-to-br from-[#5B1A2A] to-[#D0463C] md:h-36 md:w-full"
        style={dropArt(d) ? { backgroundImage: `url(${dropArt(d)})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <p className={cn('text-[11px] font-extrabold uppercase tracking-wider', meta.cls)}>{meta.text}</p>
        <h3 className="font-heading text-body-emphasis font-bold text-text-primary">{d.title}</h3>
        <p className="truncate text-caption text-text-secondary">
          {d.cafe.name} · {dropWhen(d.nextStartsAt)}
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          <span className="text-caption font-bold text-error">{soon ? 'Not open yet' : d.seatsPerSlot ? `${d.seatsPerSlot} seats a night` : `${d.seatsLeft} of ${d.seatsTotal} left`}</span>
          <span className="rounded-full bg-primary px-3.5 py-1.5 text-caption font-bold text-white">
            {d.iHold ? 'You are in' : soon ? 'Tell me' : 'Reserve'}
          </span>
        </div>
      </div>
    </Link>
  );
}

export function DropsPanel() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const user = useAuthStore((s) => s.user);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['home-drops'], queryFn: listDrops, staleTime: 60_000, retry: false });
  const needPhone = isAuthenticated && user && !user.phoneNumber;

  return (
    <div className="flex flex-col gap-3">
      {needPhone && <PhoneCaptureCard where="drops_tab" />}
      {isLoading && <div className="h-28 animate-pulse rounded-2xl bg-border/50" aria-label="Loading drops" />}
      {isError && (
        <div className="rounded-2xl border border-border bg-card p-4 text-center">
          <p className="text-body text-text-secondary">Could not load drops.</p>
          <button type="button" onClick={() => refetch()} className="mt-2 text-caption font-bold text-primary-dark">Try again</button>
        </div>
      )}
      {data && data.length === 0 && (
        <div className="rounded-2xl border border-border bg-card p-5 text-center">
          <p className="font-heading text-body-emphasis font-bold text-text-primary">No drops open right now</p>
          <p className="mt-1 text-caption text-text-secondary">The next one goes to the community first.</p>
          <Link href="/community" className="btn-depth mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-primary px-4 text-caption font-bold text-white">
            Hear about it first <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      )}
      {data && data.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {data.map((d) => (
            <DropCard key={d.id} d={d} />
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------- Challenges

function ChallengeCard({ c }: { c: Challenge }) {
  const upcoming = isUpcoming(c);
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
      <Link href={upcoming ? `/challenge/${c.slug}` : c.slug === 'valorant-5v5-xqz' ? '/valorant' : `/challenge/${c.slug}`} className="relative block aspect-[16/10] overflow-hidden bg-[#0b0708]">
        {/* eslint-disable-next-line @next/next/no-img-element -- static photo from /public */}
        <img src={challengePoster(c)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
        <span className={cn('absolute left-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider', upcoming ? 'bg-error text-white' : 'bg-black/60 text-white backdrop-blur')}>
          {upcoming ? 'Next challenge' : 'Last challenge'}
        </span>
        <span className="absolute inset-x-3 bottom-3 text-white">
          <span className="block font-heading text-h3 font-bold leading-tight">{c.title}</span>
          <span className="block text-caption text-white/80">
            {c.cafe.name} · {challengeDay(c.startsAt)} · {upcoming ? (stageLine(c) ? stageLine(c) : teamSpots(c) ? `${teamSpots(c)!.left} of ${teamSpots(c)!.max} team spots left` : teamPrices(c) ? rewardsLine(c) : openToAll(c.capacity) ? 'Free to play' : `${c.spotsLeft} of ${c.capacity} spots left`) : `${c.confirmed} players`}
          </span>
        </span>
      </Link>
      <div className="flex flex-wrap gap-2 p-3">
        {upcoming && challengeStage(c) !== 'open' ? (
          <Link href={`/challenge/${c.slug}`} onClick={() => trackAction('challenge_teaser_click', { challenge: c.slug, where: 'home_tab' })} className="btn-depth inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-primary px-5 text-caption font-bold text-white">
            {challengeStage(c) === 'live' ? 'Follow the live bracket' : 'See the bracket and join the waitlist'} <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        ) : upcoming ? (
          <Link
            href={teamPrices(c) ? `/challenge/${c.slug}/join?kind=team` : `/challenge/${c.slug}?join=1`}
            onClick={() => trackAction('challenge_teaser_click', { challenge: c.slug, where: 'home_tab' })}
            className="btn-depth inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-primary px-5 text-caption font-bold text-white"
          >
            {teamPrices(c) ? `Sign up your team · ₹${Math.round(teamPrices(c)!.team / 5)} per person` : 'Sign up to play'} <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        ) : (
          <Link href={c.slug === 'valorant-5v5-xqz' ? '/valorant' : `/challenge/${c.slug}`} className="btn-depth inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-primary px-5 text-caption font-bold text-white">
            {c.slug === 'valorant-5v5-xqz' ? 'See the champions' : 'See the photos and results'} <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
        {upcoming && challengeStage(c) === 'open' && teamPrices(c) ? (
          <Link href={`/challenge/${c.slug}/join?kind=solo`} onClick={() => trackAction('challenge_teaser_click', { challenge: c.slug, where: 'home_tab', kind: 'solo' })} className="inline-flex min-h-[44px] items-center rounded-full border border-border px-4 text-caption font-bold text-text-primary">
            Join solo · ₹{teamPrices(c)!.solo}
          </Link>
        ) : (
          <Link href="/community" className="inline-flex min-h-[44px] items-center rounded-full border border-border px-4 text-caption font-bold text-text-primary">
            Community
          </Link>
        )}
      </div>
    </div>
  );
}

export function ChallengesPanel() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['challenges', FEATURED_CHALLENGE_SLUG],
    queryFn: () => getChallenge(FEATURED_CHALLENGE_SLUG),
    staleTime: 60_000,
    retry: false,
  });
  const upcoming = data ? isUpcoming(data) : false;
  return (
    <div className="flex flex-col gap-4">
      {isLoading && <div className="h-28 animate-pulse rounded-2xl bg-border/50" aria-label="Loading challenges" />}
      {isError && <p className="rounded-2xl border border-border bg-card p-4 text-center text-body text-text-secondary">Could not load challenges.</p>}
      {data && upcoming && <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3"><ChallengeCard c={data} /></div>}
      {data && !upcoming && <NextTournamentBlock game="valorant" source="home-challenges" tone="light" />}
      <PastChallenges />
      <HostChallengeCard />
    </div>
  );
}

// -------------------------------------------------------------- Community

export function CommunityPanel() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { data } = useQuery({ queryKey: ['community-week', isAuthenticated], queryFn: getThisWeek, staleTime: 60_000, retry: false });
  const poll = data?.poll;
  const top = poll ? [...poll.options].sort((a, b) => b.votes - a.votes)[0] : null;
  const members = Math.max(data?.members ?? 0, COMMUNITY_MEMBERS_FLOOR);
  const onJoin = () => {
    recordJoin('home_tab');
  };
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {/* The latest result: always something to see. */}
      <Link href="/community/recap/valorant-5v5-xqz" className="group relative flex min-h-[260px] flex-col justify-end gap-1 overflow-hidden rounded-2xl bg-[#18191E] p-4 text-[#F4F1EC] shadow-card md:row-span-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- static photo from /public */}
        <img src="/challenges/valorant-5v5-xqz/champions-900.webp" alt="Team NHK, Valorant 5v5 champions, with their prize" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b0708] via-[#0b0708]/55 to-transparent" />
        <p className="relative text-[11px] font-extrabold uppercase tracking-wider text-[#F2C94C]">Latest · Valorant 5v5 · XQZ · 5 Dec</p>
        <p className="relative font-heading text-h2 font-bold leading-tight">Team NHK took the crown.</p>
        <p className="relative text-caption text-[#E3E5EA]">Code Esports were second. Photos from the day inside.</p>
        <span className="relative mt-1 inline-flex min-h-[40px] w-fit items-center gap-1.5 rounded-full bg-white px-4 text-caption font-extrabold text-[#1c1c1e]">See the photos <ArrowRight className="h-4 w-4" aria-hidden /></span>
      </Link>

      {/* Latest photos: open full screen on the community page. */}
      <Link href="/community#photos" aria-label="Open the community photos" className="grid grid-cols-3 gap-1 overflow-hidden rounded-2xl">
        {VALORANT_PHOTOS.slice(0, 3).map((p) => (
          // eslint-disable-next-line @next/next/no-img-element -- static photos from /public
          <img key={p.thumb} src={p.thumb} alt={p.alt} loading="lazy" width={640} height={640} className="aspect-square w-full object-cover" />
        ))}
      </Link>

      <Link href="/community" className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-4 shadow-card">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-primary-dark">This week</p>
        <p className="font-heading text-body-emphasis font-bold text-text-primary">{poll ? poll.question : 'Vote, get the members-only code, and help us build KHEL-O.'}</p>
        <p className="text-caption text-text-secondary">
          {poll && poll.total > 0 && top ? `${top.label} leads with ${top.percent}% · ${poll.total} votes` : `${members}+ gamers are in the community.`}
        </p>
        <span className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-caption font-bold text-primary-dark">
          Open Community <ArrowRight className="h-4 w-4" aria-hidden />
        </span>
      </Link>

      <NextTournamentBlock game="valorant" source="home-community" tone="light" />

      <div className="relative flex flex-col justify-end gap-2 overflow-hidden rounded-2xl border border-[#3B6B4A] bg-[#13221A] p-4 text-[#F4F1EC]">
        <p className="font-heading text-h3 font-bold">{members}+ gamers are in</p>
        <p className="text-caption text-[#E3E5EA]">New drops and challenges land in the WhatsApp group first. Free, leave any time.</p>
        <a
          href={COMMUNITY_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onJoin}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 font-bold text-[#06210F]"
        >
          <MessageCircle className="h-4 w-4" aria-hidden /> Join the WhatsApp group
        </a>
      </div>
    </div>
  );
}


// -------------------------------------------------------- Booking spotlight

/** The first thing on the home screen: the drop people can book right now, with its
 *  art, a live seat count and one big button. Hidden when nothing is open. */
export function DropSpotlight() {
  const { data } = useQuery({ queryKey: ['home-drops'], queryFn: listDrops, staleTime: 60_000, retry: false });
  const live = data?.filter((x) => x.state === 'open' || x.state === 'early') ?? [];
  const d = live.find((x) => /gta\s*6/i.test(x.game)) ?? live[0] ?? null;
  if (!d) return null;
  const art = dropArt(d);
  // Several cafés have this game: the banner opens the pick-your-café screen, nearest first.
  // Game is out: the banner always opens the café list, where each café goes to its normal booking page.
  const casual = !!d.casual;
  const to = casual ? { href: `/drops?game=${gameKey(d.game)}`, count: live.length } : dropDestination(live, d.game);
  const many = to.count > 1;
  const gta = /gta\s*6/i.test(d.game);
  const fromPrice = gta ? Math.min(...live.filter((x) => /gta\s*6/i.test(x.game)).map((x) => customerPrice(Math.round(x.pricePerHour)))) : null;
  return (
    <Link
      href={to.href}
      onClick={() => trackAction('home_spotlight_tap', { drop: many ? null : d.slug, cafes: to.count })}
      className="group relative block overflow-hidden rounded-2xl border border-border/70 shadow-card"
    >
      {!d.coverImageUrl && /gta/i.test(d.game) ? (
        <Gta6ArtRotator className="aspect-[2/1] w-full md:aspect-[3/1]" alt={`${d.game} artwork`} />
      ) : art ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={art} alt={`${d.game} artwork`} className="aspect-[2/1] w-full object-cover transition-transform duration-500 group-hover:scale-[1.02] md:aspect-[3/1]" />
      ) : (
        <div className="aspect-[2/1] w-full bg-gradient-to-br from-[#5B1A2A] to-[#D0463C] md:aspect-[3/1]" aria-hidden />
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-3 pt-14 text-white md:p-4">
        <span className="min-w-0">
          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-[#FFB4AC]">
            {casual
              ? `${d.game} is out now${many ? ` · ${to.count} cafés` : ''}`
              : `Live now · ${many ? 'few seats a night' : d.seatsPerSlot ? `only ${d.seatsPerSlot} seats a night` : `${d.seatsLeft} ${d.seatsLeft === 1 ? 'seat' : 'seats'} left`}`}
          </span>
          <span className="block truncate font-heading text-body-emphasis font-bold md:text-h3">
            {fromPrice ? `Play GTA 6 from ₹${fromPrice}/hr` : many ? `Play ${d.game} at ${to.count} cafés` : `Play ${d.game} at ${d.cafe.name}`}
          </span>
        </span>
        <span className="btn-depth tap-cue inline-flex flex-shrink-0 items-center gap-1.5 rounded-full bg-primary py-2.5 pl-4 pr-3 text-body font-extrabold">
          {many || casual ? 'Pick a café' : 'Reserve now'}
          <ArrowRight className="tap-cue-arrow h-4 w-4" aria-hidden />
        </span>
      </div>
    </Link>
  );
}
