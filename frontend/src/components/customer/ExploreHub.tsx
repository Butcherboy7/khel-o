'use client';

import { venueArea } from '@/lib/venueKind';
import { rewardsLine } from '@/lib/challengeRewards';
import { ScrollRow } from '@/components/ui/ScrollRow';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Gamepad2, MapPin, MessageCircle, Monitor, Swords, Trophy, Users } from 'lucide-react';
import { SearchBarWithSuggestions } from '@/components/customer/SearchBarWithSuggestions';
import { InstagramReels } from '@/components/customer/InstagramReels';
import { getChallenge, type Challenge } from '@/lib/api/challenges';
import type { ActivityFacet } from '@/types';
import { getThisWeek } from '@/lib/api/community';
import { listBookings } from '@/lib/api/bookings';
import { listActivities, listGameCafes, cafePath } from '@/lib/api/cafes';
import { GamePosterRow } from '@/components/customer/GamePosterRow';
import { QuickAsk } from '@/components/customer/QuickAsk';
import { gameArtFor } from '@/lib/gameArt';
import { UPCOMING_GAMES } from '@/constants/upcomingGames';
import { matchGames } from '@/lib/gameSearch';
import { GameResults } from '@/components/customer/GameResults';
import { COMMUNITY_MEMBERS_FLOOR, FEATURED_CHALLENGE_SLUG, challengePoster, challengeStage, isUpcoming, stageLine, teamPrices } from '@/lib/challenge';
import { trackAction } from '@/lib/api/analyticsEvents';
import { useAuthStore } from '@/store/authStore';
import { HostChallengeCard } from '@/components/challenge/HostChallengeCard';
import { VALORANT_RESULT } from '@/challenges/valorant-5v5-xqz-result';
import { NextTournamentBlock } from '@/components/challenge/NextTournamentBlock';
import type { CafeListItem } from '@/types';

const RECENT_KEY = 'khelo.explore.recent';

/** What people usually look for. Each chip goes straight there. */
const POPULAR: { label: string; href: string }[] = [
  { label: 'GTA 6', href: '/gta6' },
  { label: 'Valorant', href: '/valorant' },
  { label: 'PS5', href: '/?activity=console' },
  { label: 'Snooker', href: '/?activity=snooker' },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveRecent(q: string) {
  const t = q.trim();
  if (t.length < 3) return;
  try {
    const next = [t, ...readRecent().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* private window: skip */
  }
}

const TILES_FIRST = 12;
const TILES_MORE = 24;
/** How many were open when they left for a café, so coming back finds the same list. */
let openTiles = TILES_FIRST;

/** Instagram-style Explore: one search on top, what is happening as big
 *  picture tiles, browse by game, then every café as a photo grid. */
export function ExploreHub({ cafes, cities, first }: { cafes: CafeListItem[]; cities: string[]; first: { challenge: Challenge | null; activities: ActivityFacet[] } }) {
  const router = useRouter();
  const storeAuth = useAuthStore((s) => s.isAuthenticated);
  // The saved sign-in is only known in the browser; wait for it so the first paint matches the server.
  const [mounted, setMounted] = useState(false);
  const isAuthenticated = mounted && storeAuth;
  const [q, setQ] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  // The whole list stays in the page for search engines; people open it a screen or two at a time.
  const [visible, setVisible] = useState(openTiles);
  useEffect(() => { if (q) setVisible(TILES_FIRST); }, [q]);
  useEffect(() => {
    setMounted(true);
    setRecent(readRecent());
  }, []);

  // The nav may have fetched the same things before this part of the page wakes up; until then, use what the server drew.
  const { data: liveChallenge } = useQuery({ queryKey: ['challenges', FEATURED_CHALLENGE_SLUG], queryFn: () => getChallenge(FEATURED_CHALLENGE_SLUG), staleTime: 60_000, retry: false });
  const challenge = (mounted ? liveChallenge : undefined) ?? first.challenge ?? undefined;
  const { data: week } = useQuery({ queryKey: ['community-week', isAuthenticated], queryFn: getThisWeek, staleTime: 60_000, retry: false });
  const { data: liveActivities } = useQuery({ queryKey: ['activities', 'all'], queryFn: () => listActivities(), staleTime: 300_000, retry: false });
  const activities = (mounted ? liveActivities : undefined) ?? first.activities;
  const { data: myBookings } = useQuery({
    queryKey: ['explore', 'my-bookings'],
    queryFn: () => listBookings({ limit: 20 } as never),
    enabled: isAuthenticated,
    staleTime: 60_000,
    retry: false,
  });


  const yourCafes = useMemo(() => {
    const ids = Array.from(new Set((myBookings?.items ?? []).map((b) => b.cafeId)));
    return ids.map((id) => cafes.find((c) => c.id === id)).filter((c): c is CafeListItem => Boolean(c)).slice(0, 6);
  }, [myBookings, cafes]);

  const { data: liveGameCafes } = useQuery({ queryKey: ['cafes', 'games'], queryFn: listGameCafes, staleTime: 300_000, retry: false });
  const gameCafes = mounted ? liveGameCafes : undefined;
  const gameMatches = useMemo(() => (q.trim() ? matchGames(q, gameCafes ?? []) : []), [q, gameCafes]);

  const shown = useMemo(() => {
    const t = norm(q);
    if (!t) return cafes;
    // A game also brings in the cafés that list it, never a guess from PC / PS5.
    const withGame = new Set(gameMatches.flatMap((m) => m.cafes.map((c) => c.id)));
    return cafes.filter((c) => withGame.has(c.id) || norm(`${c.name} ${c.addressLine2 ?? ''} ${c.city}`).includes(t));
  }, [cafes, q, gameMatches]);

  // The next release someone will search for; the card goes away by itself once it is out.
  const nextGame = mounted ? UPCOMING_GAMES.filter((g) => Date.parse(`${g.date}T00:00:00+05:30`) > Date.now() && gameArtFor(g.name)).sort((a, b) => a.date.localeCompare(b.date))[0] : undefined;
  const members = Math.max((mounted ? week?.members : 0) ?? 0, COMMUNITY_MEMBERS_FLOOR);
  const challengeUpcoming = challenge ? isUpcoming(challenge) : false;

  return (
    <div className="flex flex-col gap-6">
      {/* Search: the one thing at the top. */}
      <div className="sticky top-[var(--back-bar,0px)] z-30 -mx-4 -mt-3 bg-background/95 px-4 pb-2 pt-2 backdrop-blur">
        <div className="relative flex h-[52px] items-center rounded-full border border-border bg-card px-4 shadow-card focus-within:border-primary">
          <SearchBarWithSuggestions
            value={q}
            onChange={setQ}
            onSelectCity={(c) => {
              saveRecent(c);
              router.push(`/?city=${encodeURIComponent(c)}`);
            }}
            onSelectTag={(key) => router.push(`/?activity=${encodeURIComponent(key)}`)}
            cities={cities}
            activities={activities}
          />
        </div>
        <div className="-mx-4 mt-2.5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" aria-label="Popular searches">
          {POPULAR.map((p) => (
            <Link
              key={p.label}
              href={p.href}
              onClick={() => trackAction('explore_chip_tap', { chip: p.label })}
              className="inline-flex min-h-[40px] flex-none items-center rounded-full border border-border bg-card px-4 text-caption font-bold text-text-primary transition-colors hover:border-primary/50"
            >
              {p.label}
            </Link>
          ))}
        </div>
      </div>

      {isAuthenticated && !q && (recent.length > 0 || yourCafes.length > 0) && (
        <section className="flex flex-col gap-3" aria-label="For you">
          {recent.length > 0 && (
            <div>
              <h2 className="mb-2 font-heading text-body-emphasis font-bold text-text-primary">Recent</h2>
              <div className="flex flex-wrap gap-2">
                {recent.map((r) => (
                  <button key={r} type="button" onClick={() => setQ(r)} className="inline-flex min-h-[40px] items-center rounded-full bg-surface px-3.5 text-caption font-semibold text-text-primary">
                    {r}
                  </button>
                ))}
              </div>
            </div>
          )}
          {yourCafes.length > 0 && (
            <div>
              <h2 className="mb-2 font-heading text-body-emphasis font-bold text-text-primary">Your cafés</h2>
              <ScrollRow>
                {yourCafes.map((c) => (
                  <CafeTile key={c.id} c={c} className="w-[44%] max-w-[200px] flex-none snap-start sm:w-[200px]" />
                ))}
              </ScrollRow>
            </div>
          )}
        </section>
      )}

      {!q && (
        <section className="flex flex-col gap-3" aria-label="Happening now">
          <h2 className="font-heading text-h3 font-bold text-text-primary">Happening now</h2>
          <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-4 lg:overflow-visible lg:px-0">
            <Link
              href={challengeUpcoming ? `/challenge/${FEATURED_CHALLENGE_SLUG}` : '/valorant'}
              onClick={() => trackAction('explore_happening_tap', { what: 'challenge' })}
              className="relative aspect-[4/5] w-[72%] max-w-[300px] flex-none lg:w-auto lg:max-w-none snap-start overflow-hidden rounded-3xl bg-[#0b0708] shadow-card sm:w-[280px] lg:w-auto"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={challengeUpcoming && challenge ? challengePoster(challenge, true) : VALORANT_RESULT.champions.small} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black via-black/85 via-[42%] to-transparent" />
              <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white backdrop-blur">
                {challengeUpcoming ? <Swords className="h-3 w-3" aria-hidden /> : <Trophy className="h-3 w-3" aria-hidden />}
                {challengeUpcoming ? (challengeStage(challenge) === 'live' ? 'Live now' : 'Next challenge') : 'Last challenge'}
              </span>
              <div className="absolute inset-x-0 bottom-0 p-3.5 text-white">
                <p className="font-heading text-h3 font-bold leading-tight">{challengeUpcoming ? (challenge?.title ?? 'Valorant 5v5 Challenge') : `${VALORANT_RESULT.champions.label} won the Valorant 5v5`}</p>
                <p className="mt-0.5 text-caption text-white/80">{challengeUpcoming ? (challenge && stageLine(challenge) ? stageLine(challenge) : teamPrices(challenge) ? `Team of 5 · ₹${Math.round(teamPrices(challenge)!.team / 5)} per person · ${rewardsLine(challenge, 'rewards')}` : 'Free to enter') : 'Team NHK took the crown · Code Esports 2nd'}</p>
                <span className="mt-2.5 inline-flex min-h-[40px] items-center rounded-full bg-white px-4 text-caption font-extrabold text-[#1c1c1e]">
                  {!challengeUpcoming ? 'See the champions' : challengeStage(challenge) === 'live' ? 'Follow the bracket' : challengeStage(challenge) === 'done' ? 'See the bracket' : 'Sign up'}
                </span>
              </div>
            </Link>
            <Link
              href="/community"
              onClick={() => trackAction('explore_happening_tap', { what: 'community' })}
              className="relative aspect-[4/5] w-[72%] max-w-[300px] flex-none lg:w-auto lg:max-w-none snap-start overflow-hidden rounded-3xl bg-[#13221A] shadow-card sm:w-[280px] lg:w-auto"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/community/the-crowd.webp" alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
              <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#25D366] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-[#06210F]">
                <Users className="h-3 w-3" aria-hidden /> Community
              </span>
              <div className="absolute inset-x-0 bottom-0 p-3.5 text-white">
                <p className="font-heading text-h3 font-bold leading-tight">{members >= 10 ? `${members}${members <= COMMUNITY_MEMBERS_FLOOR ? '+' : ''} gamers are in` : 'Play with people, not alone'}</p>
                <p className="mt-0.5 text-caption text-white/80">New drops and challenges land here first</p>
                <span className="mt-2.5 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#25D366] px-4 text-caption font-extrabold text-[#06210F]">
                  <MessageCircle className="h-4 w-4" aria-hidden /> Join
                </span>
              </div>
            </Link>
            {nextGame && (
              <Link
                href={`/play/${nextGame.slug}`}
                onClick={() => trackAction('explore_happening_tap', { what: 'upcoming-game', game: nextGame.slug })}
                className="relative aspect-[4/5] w-[72%] max-w-[300px] flex-none snap-start overflow-hidden rounded-3xl bg-[#14110F] shadow-card sm:w-[280px] lg:w-auto lg:max-w-none"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={gameArtFor(nextGame.name)!} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover object-top" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 via-40% to-transparent" />
                <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white backdrop-blur">
                  <Gamepad2 className="h-3 w-3" aria-hidden /> Coming soon
                </span>
                <div className="absolute inset-x-0 bottom-0 p-3.5 text-white">
                  <p className="font-heading text-h3 font-bold leading-tight">{nextGame.name}</p>
                  <p className="mt-0.5 text-caption text-white/80">{nextGame.dateLabel} on {nextGame.deviceName}</p>
                  <span className="mt-2.5 inline-flex min-h-[40px] items-center rounded-full bg-white px-4 text-caption font-extrabold text-[#1c1c1e]">I want to play it</span>
                </div>
              </Link>
            )}
          </div>
          {challenge && !challengeUpcoming && <NextTournamentBlock game="valorant" source="explore-recap" tone="light" />}
          {challenge && !challengeUpcoming && <HostChallengeCard />}
        </section>
      )}

      {!q && <InstagramReels where="explore" />}

      {!q && <GamePosterRow cafes={gameCafes} onPick={(g) => { setQ(g); window.scrollTo({ top: 0 }); }} />}

      {!q && activities.length > 0 && (
        <section className="flex flex-col gap-3" aria-label="Browse by setup">
          <h2 className="font-heading text-h3 font-bold text-text-primary">Browse by setup</h2>
          <div className="grid grid-cols-3 gap-2.5 md:[grid-template-columns:repeat(var(--n),minmax(0,1fr))]" style={{ '--n': Math.min(activities.length, 9) } as React.CSSProperties}>
            {activities.slice(0, 9).map((a) => (
              <Link
                key={a.key}
                href={`/?activity=${encodeURIComponent(a.key)}`}
                onClick={() => trackAction('explore_activity_tap', { activity: a.key })}
                className="flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-border bg-card px-1 py-3 text-center text-caption font-bold text-text-primary shadow-card transition-colors hover:border-primary/50"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  {/pc|computer/.test(a.key) ? <Monitor className="h-[18px] w-[18px]" aria-hidden /> : <Gamepad2 className="h-[18px] w-[18px]" aria-hidden />}
                </span>
                <span className="line-clamp-2">{a.label}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {q.trim() && gameMatches.length > 0 && <GameResults matches={gameMatches} />}

      <section className="flex flex-col gap-3" aria-label="Cafés">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-heading text-h3 font-bold text-text-primary">{q ? `Cafés for “${q.trim()}”` : 'Cafés'}</h2>
          <Link href="/" className="-my-2 inline-flex min-h-[44px] items-center gap-1 text-caption font-bold text-primary-dark">
            Filters and map view <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>
        {shown.length === 0 && gameMatches.length > 0 ? null : shown.length === 0 ? (
          <p className="rounded-2xl border border-border bg-card p-4 text-center text-body text-text-secondary">No café by that name yet. Try a city or a game.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 lg:gap-4 2xl:grid-cols-6" onClick={() => q && saveRecent(q)}>
            {shown.map((c, i) => (
              <CafeTile key={c.id} c={c} className={i >= visible ? 'hidden' : ''} />
            ))}
          </div>
        )}
        {!q && shown.length > 0 && <QuickAsk where="explore" />}
        {shown.length > visible && (
          <button
            type="button"
            onClick={() => { trackAction('explore_show_more', { visible }); openTiles = visible + TILES_MORE; setVisible(openTiles); }}
            className="min-h-[48px] w-full rounded-2xl border border-border bg-card text-body font-bold text-text-primary shadow-card transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Show {Math.min(TILES_MORE, shown.length - visible)} more <span className="font-normal text-text-secondary">({visible} of {shown.length})</span>
          </button>
        )}
      </section>
    </div>
  );
}

function CafeTile({ c, className = '' }: { c: CafeListItem; className?: string }) {
  const photo = c.photos?.[0];
  return (
    <Link
      href={cafePath(c)}
      className={`press group relative block aspect-square overflow-hidden rounded-2xl bg-surface shadow-card ${className}`}
      style={photo?.color ? { backgroundColor: photo.color } : undefined}
    >
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo.url} alt={`${c.name}, gaming café in ${c.city}`} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-[#5B1A2A] to-[#D0463C]" aria-hidden />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
      {c.freeNow ? (
        <span className="absolute left-2 top-2 rounded-full bg-success-dark px-2 py-0.5 text-[11px] font-extrabold text-white">{c.freeNow} free now</span>
      ) : c.isLeadListing ? (
        <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-extrabold text-white backdrop-blur">Booking soon</span>
      ) : null}
      <div className="absolute inset-x-0 bottom-0 p-2.5 text-white">
        <p className="truncate font-heading text-body font-bold leading-tight">{c.name}</p>
        <p className="flex items-center gap-1 truncate text-[11.5px] text-white/80">
          <MapPin className="h-3 w-3 flex-none" aria-hidden /> {venueArea(c.addressLine2) ?? c.city}
          {c.startingPrice ? ` · from ₹${Math.round(c.startingPrice)}` : ''}
        </p>
      </div>
    </Link>
  );
}
