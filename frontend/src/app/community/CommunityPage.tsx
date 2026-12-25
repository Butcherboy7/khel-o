'use client';

import { rewardsLine } from '@/lib/challengeRewards';
import { PlayGta6Cta } from '@/components/customer/PlayGta6Cta';
import { InviteCard } from '@/components/customer/InviteCard';
import Link from 'next/link';
import { ChampionsIntro } from '@/components/valorant/ChampionsIntro';
import { listSubjectReviews } from '@/lib/api/reviews';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, Copy, Flame, Lock, Trophy, Users, X } from 'lucide-react';
import { ThumbGrid, ValorantEventPhotos } from '@/components/community/EventPhotos';
import { PhoneCaptureCard } from '@/components/layout/PhoneNumberPrompt';
import { LATEST_RESULT_ID, VALORANT_RESULT } from '@/challenges/valorant-5v5-xqz-result';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { InstagramReels } from '@/components/customer/InstagramReels';
import { dropArt } from '@/components/customer/HomeTabs';
import { cn } from '@/lib/cn';
import { trackAction } from '@/lib/api/analyticsEvents';
import { listDrops, type DropListItem } from '@/lib/api/drops';
import { getBracket, getChallenge, type Challenge } from '@/lib/api/challenges';
import { QuickSignIn } from '@/components/auth/QuickSignIn';
import { useAuthStore } from '@/store/authStore';
import { DEFAULT_SETTINGS, getThisWeek, leaveContact, markSeen, removeVote, sendContribution, voteInPoll, type CommunityPost, type ThisWeek } from '@/lib/api/community';
import { TeamBracket } from '@/components/challenge/team/TeamBracket';
import { MISSION, milestone } from '@/lib/mission';
import { COMMUNITY_URL, FEATURED_CHALLENGE_SLUG, challengePoster, challengeDay, challengeStage, isUpcoming, openToAll, stageLine, teamPrices, COMMUNITY_MEMBERS_FLOOR } from '@/lib/challenge';
import {
  SEEN_POST_KEY,
  SEEN_RESULT_KEY,
  joinedHere,
  leadLeftHere,
  markLeadLeft,
  markSuggested,
  markVoted,
  recordJoin,
} from '@/lib/communityJoin';
import { isInAppBrowser } from '@/lib/campaign';
import { useSheetHabits } from '@/hooks/useDismiss';

type Tab = 'week' | 'vote' | 'next' | 'photos';

type Draft = { kind: 'cafe' | 'photos'; title: string; detail: string; showName: boolean };
type Pending = { type: 'vote'; pollId: string; option: number } | { type: 'suggest'; draft: Draft };
const PENDING_KEY = 'khelo.community.pending';

function savePending(p: Pending): void {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
  } catch {
    /* private window: the sheet still finishes it */
  }
}

function takePending(): Pending | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    return raw ? (JSON.parse(raw) as Pending) : null;
  } catch {
    return null;
  }
}

/** The finished challenge the photos are from. */
const RECAP_SLUG = 'tekken-01';
const TAB_LABEL: Record<Tab, string> = { week: 'This week', vote: 'Vote', next: 'Next up', photos: 'Photos' };
const TABS: { key: Tab; label: string }[] = [
  { key: 'week', label: 'This week' },
  { key: 'vote', label: 'Vote' },
  { key: 'next', label: 'Next up' },
  { key: 'photos', label: 'Photos' },
];

const WALL = ['full-house', 'the-crowd', 'prize', 'couch', 'locked-in', 'sofa', 'pit-lane', 'headset', 'hands'];

const card = 'rounded-2xl border border-border bg-card p-4 shadow-card';
const label = 'text-[11px] font-extrabold uppercase tracking-wider text-primary-dark';
const input = 'min-h-[46px] w-full rounded-xl border border-border bg-card px-3 text-body text-text-primary placeholder:text-text-secondary focus:border-primary focus:outline-none';

interface FirstLook { week: ThisWeek | null; challenge: Challenge | null; drops: DropListItem[] | null }

export function CommunityPage({ first }: { first: FirstLook }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('week');
  // What is known only in this browser (joined here, left a contact) waits for mount so the server and first paint agree.
  const [mounted, setMounted] = useState(false);
  const [joinedLocal, setJoinedLocal] = useState(false);
  const [leadDone, setLeadDone] = useState(false);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  // `first` came with the page: the same picture is on screen before and after the live numbers land.
  const { data } = useQuery({ queryKey: ['community-week', isAuthenticated], queryFn: getThisWeek, staleTime: 30_000, retry: false, placeholderData: first.week ?? undefined });
  const { data: recap } = useQuery({ queryKey: ['challenges', RECAP_SLUG, 'bracket'], queryFn: () => getBracket(RECAP_SLUG), staleTime: 300_000, retry: false });
  const { data: drops } = useQuery({ queryKey: ['home-drops'], queryFn: listDrops, staleTime: 60_000, retry: false, placeholderData: first.drops ?? undefined });
  const { data: challenge } = useQuery({
    queryKey: ['challenges', FEATURED_CHALLENGE_SLUG],
    queryFn: () => getChallenge(FEATURED_CHALLENGE_SLUG),
    staleTime: 60_000,
    retry: false,
    placeholderData: first.challenge ?? undefined,
  });

  const member = joinedLocal || Boolean(data?.isMember);
  const st = { ...DEFAULT_SETTINGS, ...(data?.settings ?? {}) };
  const tabs = st.tabs.map((k) => ({ key: k, label: TAB_LABEL[k] }));
  // The admin picks which tab opens first; a #tab in the link still wins.
  const chosen = useRef(false);
  useEffect(() => {
    if (!data?.settings || chosen.current) return;
    if (!st.tabs.includes(tab)) setTab(st.tabs[0]);
    else if (!window.location.hash) setTab(st.tabs[0]);
    chosen.current = true;
  }, [data?.settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveDrop = (drops ?? []).filter((d) => d.state === 'open' || d.state === 'early').sort((a, b) => Number(/gta\s*6/i.test(b.game)) - Number(/gta\s*6/i.test(a.game)))[0] ?? null;
  const nextChallenge = challenge && isUpcoming(challenge) ? challenge : null;

  useEffect(() => {
    setMounted(true);
    setJoinedLocal(joinedHere());
    setLeadDone(leadLeftHere());
    const fromHash = () => {
      const h = window.location.hash.replace('#', '') as Tab;
      if (TABS.some((t) => t.key === h)) {
        setTab(h);
        chosen.current = true;
      }
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    // One "landed" per visit; the server adds the ad and whether it was Instagram's browser.
    try {
      if (!sessionStorage.getItem('khelo.community.landed')) {
        sessionStorage.setItem('khelo.community.landed', '1');
        trackAction('community_landed', { inApp: isInAppBrowser(navigator.userAgent) });
      }
    } catch {
      trackAction('community_landed');
    }
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);

  // Seeing the page clears the red dot on the nav for this week's post.
  useEffect(() => {
    if (!data?.post) return;
    try {
      localStorage.setItem(SEEN_POST_KEY, data.post.id);
    } catch {
      /* private window */
    }
  }, [data?.post]);

  // Opening Community also clears the dot for a new result (the Valorant champions).
  useEffect(() => {
    try {
      localStorage.setItem(SEEN_RESULT_KEY, LATEST_RESULT_ID);
    } catch {
      /* private window */
    }
    if (isAuthenticated) markSeen(`${data?.post?.id ?? ''}|${LATEST_RESULT_ID}`).then(() => qc.invalidateQueries({ queryKey: ['community-week'] })).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, data?.post?.id]);

  const pick = useCallback((t: Tab) => {
    setTab(t);
    trackAction('community_tab', { tab: t });
    try {
      history.replaceState(null, '', `#${t}`);
    } catch {
      /* ignore */
    }
  }, []);

  const onJoin = (where: string) => {
    recordJoin(where);
    setJoinedLocal(true);
    qc.invalidateQueries({ queryKey: ['community-week'] });
  };

  // Same number everywhere: the real WhatsApp group size, or our join count once it is bigger.
  const members = Math.max(data?.members ?? 0, COMMUNITY_MEMBERS_FLOOR);
  const showMembers = st.showMemberCount && members >= 10;
  const goal = milestone(members);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 pb-36 md:pb-8">
      <ChampionsIntro />
      {/* Top: the reason, the real number, one button. */}
      <section className="relative isolate flex min-h-[220px] flex-col justify-end overflow-hidden rounded-3xl bg-secondary p-5 text-white md:min-h-[280px] md:p-8">
        {/* eslint-disable-next-line @next/next/no-img-element -- static photo from /public */}
        <img src={data?.heroUrl || '/community/full-house.webp'} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/90 via-black/40 to-black/10" />
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFB4AC]">{st.kicker}</p>
        <h1 className="mt-1 font-heading text-[30px] font-bold leading-[1.05] md:text-[44px]">{st.headline}</h1>
        <p className="mt-2 max-w-xl text-body text-white/85">
          {st.line}{' '}
          {showMembers ? <b className="text-white">{members}+ gamers are already in.</b> : 'Free to join, leave any time.'}
        </p>
        {showMembers && (
          <div className="mt-3 max-w-sm">
            <p className="text-caption font-bold text-white">{MISSION}</p>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/25" role="progressbar" aria-label="Gamers in the community" aria-valuemin={0} aria-valuemax={goal.next} aria-valuenow={members}>
              <div className="h-full rounded-full bg-[#F2C94C]" style={{ width: `${goal.percent}%` }} />
            </div>
            <p className="mt-1 text-caption text-white/85">Next stop: {goal.next.toLocaleString('en-IN')} gamers</p>
          </div>
        )}
        <div className="mt-4 hidden self-start md:block">{mounted && !member && <JoinButton where="community_page_top" onJoin={onJoin} label={st.joinLabel} />}</div>
      </section>

      {/* Joined: a short thanks and an optional contact. Not joined: the sticky button below. */}
      {mounted && member && (
        <section className={cn(card, 'flex flex-col gap-3 border-[#BFE9D4] bg-[#ECFAF3]')}>
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-success text-white"><Check className="h-5 w-5" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <p className="font-heading text-body-emphasis font-bold text-text-primary">You are in. Welcome.</p>
              <p className="text-caption text-text-secondary">If WhatsApp did not open, tap below. Then check the other tabs: a vote, the next drop, the photo wall.</p>
            </div>
            <a
              href={COMMUNITY_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackAction('community_join_tap', { where: 'community_page_again' })}
              className="inline-flex min-h-[40px] flex-shrink-0 items-center gap-1.5 rounded-full bg-[#25D366] px-3.5 text-caption font-bold text-[#06210F]"
            >
              <WhatsAppIcon className="h-4 w-4" aria-hidden /> Open
            </a>
          </div>
          {isAuthenticated ? <PhoneCaptureCard where="community_joined" /> : !leadDone && <LeadForm onDone={() => setLeadDone(true)} />}
        </section>
      )}

      {/* Tabs: each one fits a screen, so nothing is a long scroll. */}
      <div role="tablist" aria-label="Community" className="sticky top-[calc(4rem+var(--back-bar,0px))] z-20 -mx-1 flex gap-1 rounded-2xl bg-[#E9E6DF] p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            type="button"
            onClick={() => pick(t.key)}
            className={cn(
              'min-h-[44px] flex-1 whitespace-nowrap rounded-xl px-2 text-caption font-extrabold transition-colors',
              tab === t.key ? 'bg-card text-text-primary shadow-sm' : 'text-text-secondary',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'week' && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          {nextChallenge && (
            <Link
              href={challengeStage(nextChallenge) === 'open' ? `/challenge/${nextChallenge.slug}?join=1` : `/challenge/${nextChallenge.slug}`}
              onClick={() => trackAction('community_challenge_hero_tap', { challenge: nextChallenge.slug })}
              className="group relative isolate block overflow-hidden rounded-2xl bg-[#0b0708] shadow-card md:col-span-2"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={challengePoster(nextChallenge)} alt={`${nextChallenge.title}, in person at ${nextChallenge.cafe.name}`} className="aspect-[1200/630] w-full object-contain md:aspect-[16/7]" />
              <div className="flex items-center justify-between gap-3 bg-[#14110F] p-3.5 text-white">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#F2C94C]">
                    {challengeStage(nextChallenge) !== 'open' && <span className="vx-live-dot h-1.5 w-1.5 rounded-full bg-[#FF4A4A]" aria-hidden />}
                    {challengeStage(nextChallenge) === 'live' ? 'Live now' : 'Next challenge'} · {challengeDay(nextChallenge.startsAt)}
                  </p>
                  {stageLine(nextChallenge) && <p className="truncate text-caption font-semibold text-white/85">{stageLine(nextChallenge)}</p>}
                  <p className="truncate font-heading text-body-emphasis font-bold leading-tight">{nextChallenge.title}</p>
                </div>
                <span className="inline-flex min-h-[44px] flex-none items-center gap-1 rounded-full bg-[#D0463C] px-4 text-caption font-extrabold text-white">
                  {challengeStage(nextChallenge) === 'live' ? 'Follow' : challengeStage(nextChallenge) === 'done' ? 'Bracket' : 'Sign up'} <ArrowRight className="h-4 w-4" aria-hidden />
                </span>
              </div>
            </Link>
          )}
          {nextChallenge && challengeStage(nextChallenge) === 'live' && <LiveBracketCard slug={nextChallenge.slug} />}
          <ThisWeekStrip liveDrop={liveDrop} members={showMembers ? members : 0} poll={data?.poll?.question ?? null} />
          {data?.post && <WeekPost post={data.post} />}
          {st.showRecap ? (
            <>
              <ValorantResultCard />
              <div className="empty:hidden md:row-span-2 [&>*]:h-full"><ValorantReviewsCard /></div>
              <RecapCard recap={recap ?? null} />
            </>
          ) : !data?.post ? <QuietCard /> : null}
          {st.showMembersCode && <MembersCode code={data?.poll?.code ?? null} hasCode={Boolean(data?.poll?.hasCode)} note={data?.poll?.codeNote ?? null} member={member} />}
          {(data?.earlierPosts?.length ?? 0) > 0 && <EarlierPosts posts={data!.earlierPosts!} />}
          {st.showHappeningNow && <div className={cn(card, 'md:col-span-2')}>
            <p className={label}>Happening now</p>
            <div className="mt-2 flex flex-col divide-y divide-border">
              {liveDrop && (
                <Row href={`/drops/${liveDrop.slug}`} title={`${liveDrop.game} at ${liveDrop.cafe.name}`} line={liveDrop.seatsPerSlot ? `${liveDrop.seatsPerSlot} seats a night` : `${liveDrop.seatsLeft} of ${liveDrop.seatsTotal} seats left`} cta="Reserve" />
              )}
              {nextChallenge && (
                <Row href={challengeStage(nextChallenge) === 'open' ? `/challenge/${nextChallenge.slug}?join=1` : `/challenge/${nextChallenge.slug}`} title={nextChallenge.title} line={`${challengeDay(nextChallenge.startsAt)} · ${stageLine(nextChallenge) ?? (teamPrices(nextChallenge) ? rewardsLine(nextChallenge) : openToAll(nextChallenge.capacity) ? 'Free to play' : `${nextChallenge.spotsLeft} of ${nextChallenge.capacity} spots left`)}`} cta={challengeStage(nextChallenge) === 'live' ? 'Follow' : challengeStage(nextChallenge) === 'done' ? 'Bracket' : 'Sign up'} />
              )}
              {challenge && !nextChallenge && <Row href="/valorant" title="Valorant 5v5 champions" line="Team NHK won. See the photos and results." cta="See" />}
              {!liveDrop && !challenge && <p className="py-2 text-body text-text-secondary">Nothing live right now. The next one lands in the group first.</p>}
            </div>
          </div>}
        </div>
      )}

      {tab === 'vote' && <VoteTab poll={data?.poll ?? null} closed={data?.closedPolls ?? []} onVoted={() => qc.invalidateQueries({ queryKey: ['community-week'] })} />}
      {mounted && <PendingFinisher onTab={pick} />}

      {tab === 'next' && (
        <div className="grid gap-4 md:grid-cols-2">
          {liveDrop ? <DropCard d={liveDrop} /> : <div className={card}><p className={label}>Drops</p><p className="mt-1 text-body text-text-secondary">No drop open. The next one goes to the group first.</p></div>}
          {challenge ? (
            <Link href={nextChallenge ? `/challenge/${challenge.slug}${challengeStage(challenge) === 'open' ? '?join=1' : ''}` : '/valorant'} className={cn(card, 'flex flex-col gap-1 transition-colors hover:border-primary/50')}>
              <p className={label}>{nextChallenge ? 'Next challenge' : 'Last challenge'}</p>
              <p className="font-heading text-body-emphasis font-bold text-text-primary">{nextChallenge ? challenge.title : 'Valorant 5v5 champions: Team NHK'}</p>
              <p className="text-caption text-text-secondary">{nextChallenge ? `${challengeDay(challenge.startsAt)} · ${stageLine(challenge) ?? (teamPrices(challenge) ? rewardsLine(challenge) : openToAll(challenge.capacity) ? 'Free to play' : `${challenge.spotsLeft} spots left`)}` : 'See the photos and who won.'}</p>
              <span className="mt-1 inline-flex items-center gap-1 text-caption font-bold text-primary-dark">{nextChallenge ? 'Sign up to play' : 'See the champions'} <ArrowRight className="h-4 w-4" aria-hidden /></span>
            </Link>
          ) : null}
          <Link href="/browse" className={cn(card, 'flex flex-col gap-1 transition-colors hover:border-primary/50 md:col-span-2')}>
            <p className={label}>Cafés</p>
            <p className="font-heading text-body-emphasis font-bold text-text-primary">Book a session at a gaming café near you</p>
            <span className="inline-flex items-center gap-1 text-caption font-bold text-primary-dark">Explore cafés <ArrowRight className="h-4 w-4" aria-hidden /></span>
          </Link>
        </div>
      )}

      {tab === 'photos' && <PhotosTab contributors={data?.contributors ?? []} photos={data?.photos ?? WALL.map((n) => ({ url: `/community/${n}.webp`, caption: null }))} />}

      {/* Something to do today, and a reason to bring friends. */}
      <PlayGta6Cta from="community" />
      <InviteCard where="community" />

      {/* Our reels, under every tab: follow the journey on Instagram too. */}
      <InstagramReels where="community" className="mt-2 rounded-3xl border border-border bg-card p-4 md:p-5 [&>div:last-child]:mx-0 [&>div:last-child]:px-0 [&>div:last-child]:scroll-px-0" />

      {/* Not joined yet: one big button that follows you down the page on phones. */}
      {mounted && !member && (
        <div className="fixed inset-x-0 bottom-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom))] z-30 bg-gradient-to-t from-surface via-surface to-transparent px-4 pb-3 pt-6 md:hidden">
          <JoinButton where="community_page_sticky" onJoin={onJoin} label={st.joinLabel} />
          <p className="mt-1 text-center text-[11px] text-text-secondary">10 seconds. Free. Leave any time.</p>
        </div>
      )}
    </div>
  );
}

function JoinButton({ where, onJoin, label }: { where: string; onJoin: (where: string) => void; label: string }) {
  return (
    <a
      href={COMMUNITY_URL}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => onJoin(where)}
      className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-6 font-heading text-body-emphasis font-bold text-[#06210F] shadow-float transition-transform active:scale-[0.99] md:w-auto"
    >
      <WhatsAppIcon className="h-5 w-5" aria-hidden /> {label}
    </a>
  );
}

function Row({ href, title, line, cta }: { href: string; title: string; line: string; cta: string }) {
  return (
    <Link href={href} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <span className="min-w-0">
        <span className="block truncate font-heading text-body-emphasis font-bold text-text-primary">{title}</span>
        <span className="block truncate text-caption text-text-secondary">{line}</span>
      </span>
      <span className="flex-shrink-0 rounded-full bg-secondary px-3.5 py-1.5 text-caption font-bold text-white">{cta}</span>
    </Link>
  );
}

function DropCard({ d }: { d: NonNullable<Awaited<ReturnType<typeof listDrops>>>[number] }) {
  const art = dropArt(d);
  return (
    <Link href={`/drops/${d.slug}`} className="relative flex min-h-[190px] flex-col justify-end overflow-hidden rounded-2xl bg-gradient-to-br from-[#5B1A2A] to-[#D0463C] p-4 text-white shadow-card">
      {art && <div className="absolute inset-0" style={{ backgroundImage: `url(${art})`, backgroundSize: 'cover', backgroundPosition: 'center' }} aria-hidden />}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
      <p className="relative text-[11px] font-extrabold uppercase tracking-wider text-[#FFB4AC]">Drop · live</p>
      <p className="relative font-heading text-h3 font-bold leading-tight">{d.title}</p>
      <p className="relative text-caption text-white/85">{d.cafe.name} · {d.seatsPerSlot ? `${d.seatsPerSlot} seats a night` : `${d.seatsLeft} seats left`}</p>
    </Link>
  );
}

type Recap = Awaited<ReturnType<typeof getBracket>>;

/** Tekken #01 at AdamsDen: the real podium from its bracket, and the photos. */
/** No post, recap switched off: one quiet line instead of an empty box. */
function QuietCard() {
  return (
    <div className={card}>
      <p className={label}>This week</p>
      <p className="mt-1 font-heading text-body-emphasis font-bold text-text-primary">The next post lands in the group first.</p>
      <p className="text-caption text-text-secondary">Join so you do not miss it.</p>
    </div>
  );
}

/** The posts under the one on top (newest first, up to 3). */
function EarlierPosts({ posts }: { posts: CommunityPost[] }) {
  return (
    <div className={cn(card, 'md:col-span-2')}>
      <p className={label}>Earlier</p>
      <ul className="mt-2 flex flex-col divide-y divide-border">
        {posts.map((p) => {
          const inner = (
            <span className="flex items-center gap-3">
              {p.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- admin-supplied photo
                <img src={p.imageUrl} alt="" loading="lazy" className="h-12 w-16 flex-shrink-0 rounded-lg object-cover" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-heading text-body-emphasis font-bold text-text-primary">{p.headline}</span>
                {p.line && <span className="block truncate text-caption text-text-secondary">{p.line}</span>}
              </span>
              {p.buttonUrl && <ArrowRight className="h-4 w-4 flex-shrink-0 text-text-secondary" aria-hidden />}
            </span>
          );
          return (
            <li key={p.id} className="py-2.5 first:pt-0 last:pb-0">
              {p.buttonUrl ? (
                p.buttonUrl.startsWith('/') ? <Link href={p.buttonUrl}>{inner}</Link> : <a href={p.buttonUrl} target="_blank" rel="noopener noreferrer">{inner}</a>
              ) : inner}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A vote lands: the choice pops, "+1" rises, and pixel sparks fly out in KHEL-O colours. */
const SPARKS = [
  [-46, -30, '#D0463C'], [-30, -44, '#F2C94C'], [-8, -50, '#25D366'], [16, -46, '#D0463C'], [38, -34, '#F2C94C'],
  [50, -10, '#25D366'], [-52, -6, '#25D366'], [-38, 18, '#F2C94C'], [42, 20, '#D0463C'], [6, 30, '#F2C94C'],
] as const;

function VoteBurst() {
  return (
    <span className="pointer-events-none absolute right-10 top-1/2 z-10" aria-hidden>
      <span className="khelo-vote-ring absolute -left-5 -top-5 h-10 w-10 rounded-full border-2 border-primary" />
      {SPARKS.map(([x, y, c], n) => (
        <span
          key={n}
          className="khelo-vote-spark absolute h-1.5 w-1.5"
          style={{ background: c, ['--x' as string]: `${x}px`, ['--y' as string]: `${y}px`, animationDelay: `${n * 12}ms` }}
        />
      ))}
      <span className="khelo-vote-plus absolute -left-3 -top-4 font-heading text-body-emphasis font-bold text-primary">+1</span>
    </span>
  );
}

/** What happened this week, as tappable chips. Only chips with something real in them show. */
function ThisWeekStrip({ liveDrop, members, poll }: { liveDrop: { slug: string; game: string } | null; members: number; poll: string | null }) {
  const chip = 'inline-flex min-h-[44px] flex-none items-center gap-2 whitespace-nowrap rounded-full border border-border bg-card px-4 text-caption font-bold text-text-primary transition-colors hover:border-primary/50';
  return (
    <section aria-label="This week at KHEL-O" className="md:col-span-2">
      <p className={label}>This week at KHEL-O</p>
      <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:px-0">
        <Link href="/valorant" className={chip}><Trophy className="h-4 w-4 text-primary" aria-hidden /> NHK won the Valorant 5v5</Link>
        {liveDrop && <Link href={`/drops/${liveDrop.slug}`} className={chip}><Flame className="h-4 w-4 text-primary" aria-hidden /> {liveDrop.game} drop is open</Link>}
        {poll && <button type="button" onClick={() => { try { history.replaceState(null, '', '#vote'); window.dispatchEvent(new HashChangeEvent('hashchange')); } catch { /* ignore */ } }} className={chip}><Check className="h-4 w-4 text-primary" aria-hidden /> Poll: {poll.length > 34 ? `${poll.slice(0, 32)}…` : poll}</button>}
        {members > 0 && <span className={cn(chip, 'hover:border-border')}><Users className="h-4 w-4 text-primary" aria-hidden /> {members}+ gamers in the community</span>}
      </div>
    </section>
  );
}

/** The newest result: Valorant 5v5 at XQZ. The Tekken card below it is the one before. */
function ValorantReviewsCard() {
  const { data } = useQuery({ queryKey: ['subject-reviews', VALORANT_RESULT.slug], queryFn: () => listSubjectReviews(VALORANT_RESULT.slug, { limit: 4 }), staleTime: 60_000, retry: false });
  const items = (data?.items ?? []).slice(0, 3);
  return (
    <div className={cn(card, 'flex flex-col gap-3')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className={label}>What gamers said</p>
          <h3 className="font-heading text-h3 font-bold text-text-primary">Valorant 5v5 at XQZ</h3>
          {data && data.count > 0 && data.average != null && (
            <p className="text-caption text-text-secondary">{data.average.toFixed(1)} out of 5 from {data.count} gamer{data.count === 1 ? '' : 's'}</p>
          )}
        </div>
        <Link href={`/r/${VALORANT_RESULT.slug}`} className="btn-depth flex-none rounded-xl bg-primary px-4 py-2.5 text-caption font-bold text-white" onClick={() => trackAction('community_review_tap', { from: 'week' })}>Add yours</Link>
      </div>
      {items.length === 0 ? (
        <p className="text-body text-text-secondary">Played in it or came to watch? Tell us how the challenge and XQZ were. Your words show up right here.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((r) => (
            <li key={r.id} className="rounded-xl bg-surface p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-body-emphasis font-bold text-text-primary">{r.gamerName}</span>
                <span className="text-caption font-bold text-amber-500" aria-label={`${r.rating} out of 5 stars`}>{'★'.repeat(r.rating)}<span className="text-border">{'★'.repeat(5 - r.rating)}</span></span>
              </div>
              {r.comment && <p className="mt-0.5 text-body text-text-primary">{r.comment}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ValorantResultCard() {
  const R = VALORANT_RESULT;
  return (
    <div id="valorant-result-card" className={cn(card, 'overflow-hidden p-0 transition-all hover:border-primary/50')}>
    <Link href="/community/recap/valorant-5v5-xqz" className="block" onClick={() => trackAction('community_result_tap', { result: R.slug })}>
      <div className="grid h-40 grid-cols-[1.6fr_1fr] gap-0.5">
        <div className="relative overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- static photos from /public */}
          <img src={R.champions.small} alt={R.champions.alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        </div>
        <div className="relative overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- static photos from /public */}
          <img src={R.runnersUp.small} alt={R.runnersUp.alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        </div>
      </div>
      <div className="flex flex-col gap-1 p-4">
        <p className={label}>Latest · Valorant 5v5 · XQZ · 5 Dec</p>
        <p className="font-heading text-h3 font-bold leading-tight text-text-primary">Team NHK took the crown.</p>
        <p className="text-caption text-text-secondary">2nd Code Esports · photos from the day</p>
        <span className="mt-1 inline-flex items-center gap-1 text-caption font-bold text-primary-dark">See the photos <ArrowRight className="h-4 w-4" aria-hidden /></span>
      </div>
    </Link>
    {/* The champions are the best reason to sign up for the next one. */}
    <Link
      href={`/challenge/${FEATURED_CHALLENGE_SLUG}`}
      onClick={() => trackAction('community_dethrone_tap', { from: 'result_card' })}
      className="flex min-h-[56px] items-center justify-between gap-3 bg-[#0A0809] px-4 py-3 text-white hover:bg-[#1A1114]"
    >
      <span className="min-w-0">
        <span className="block text-[11px] font-bold uppercase tracking-[0.16em] text-[#FF4655]">VALO 2.0 · 16 &amp; 17 Jan · XQZ</span>
        <span className="block text-body font-bold leading-snug">Think you can dethrone Team NHK?</span>
      </span>
      <span className="flex flex-none items-center gap-1 rounded-full bg-[#D92B3A] px-3.5 py-2 text-caption font-bold">Sign up <ArrowRight className="h-4 w-4" aria-hidden /></span>
    </Link>
    </div>
  );
}

function RecapCard({ recap }: { recap: Recap | null }) {
  const done = recap?.challenge.status === 'finished' ? recap : null;
  const podium = done ? [1, 2, 3].map((n) => done.standings.find((x) => x.place === n)).filter(Boolean) : [];
  const players = done?.rounds[0]?.matches.reduce((n, m) => n + (m.a ? 1 : 0) + (m.b ? 1 : 0), 0) ?? 0;
  return (
    <Link href="/community/recap" className={cn(card, 'overflow-hidden p-0 transition-colors hover:border-primary/50')}>
      <div className="grid h-40 grid-cols-3 gap-0.5">
        {['full-house', 'prize', 'locked-in'].map((n) => (
          // eslint-disable-next-line @next/next/no-img-element -- static photos from /public
          <img key={n} src={`/community/${n}.webp`} alt="" className="h-full w-full object-cover" />
        ))}
      </div>
      <div className="flex flex-col gap-1 p-4">
        <p className={label}>Last challenge · Tekken #01 · AdamsDen · 1 Nov</p>
        <p className="font-heading text-h3 font-bold leading-tight text-text-primary">
          {podium[0] ? `${podium[0].name} took the crown.` : 'A full house at Tekken #01.'}
        </p>
        {podium.length > 1 && (
          <p className="text-caption text-text-secondary">
            {podium.slice(1).map((x, i) => `${i === 0 ? '2nd' : '3rd'} ${x!.name}`).join(' · ')}{players > 0 ? ` · ${players} players` : ''}
          </p>
        )}
        <span className="mt-1 inline-flex items-center gap-1 text-caption font-bold text-primary-dark">See all the photos <ArrowRight className="h-4 w-4" aria-hidden /></span>
      </div>
    </Link>
  );
}

/** After an email sign-in round trip: finish the vote, or reopen the half-written suggestion. */
function PendingFinisher({ onTab }: { onTab: (t: Tab) => void }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const qc = useQueryClient();
  useEffect(() => {
    if (!isAuthenticated) return;
    let p: Pending | null = null;
    try {
      p = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
    } catch {
      p = null;
    }
    if (!p) return;
    if (p.type === 'vote') {
      takePending();
      onTab('vote');
      voteInPoll(p.pollId, p.option)
        .then(() => {
          markVoted();
          trackAction('community_poll_vote', { poll: p!.type === 'vote' ? p!.pollId : '', after: 'sign_in' });
        })
        .catch(() => undefined)
        .finally(() => qc.invalidateQueries({ queryKey: ['community-week'] }));
    } else {
      onTab('photos');
    }
  }, [isAuthenticated, onTab, qc]);
  return null;
}

function WeekPost({ post }: { post: { headline: string; line: string | null; imageUrl: string | null; buttonLabel: string | null; buttonUrl: string | null; createdAt: string } }) {
  const internal = post.buttonUrl?.startsWith('/');
  const posted = new Date(post.createdAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  return (
    <div className={cn(card, 'overflow-hidden p-0')}>
      {post.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- admin-supplied photo link
        <img src={post.imageUrl} alt="" loading="lazy" className="h-40 w-full object-cover" />
      )}
      <div className="flex flex-col gap-1 p-4">
        <p className={label}>Weekly post · {posted}</p>
        <p className="font-heading text-h3 font-bold leading-tight text-text-primary">{post.headline}</p>
        {post.line && <p className="text-body text-text-secondary">{post.line}</p>}
        {post.buttonLabel && post.buttonUrl && (
          internal ? (
            <Link href={post.buttonUrl} className="btn-depth mt-2 inline-flex min-h-[44px] items-center gap-1.5 self-start rounded-full bg-primary px-5 text-caption font-bold text-white">{post.buttonLabel} <ArrowRight className="h-4 w-4" aria-hidden /></Link>
          ) : (
            <a href={post.buttonUrl} target="_blank" rel="noopener noreferrer" className="btn-depth mt-2 inline-flex min-h-[44px] items-center gap-1.5 self-start rounded-full bg-primary px-5 text-caption font-bold text-white">{post.buttonLabel} <ArrowRight className="h-4 w-4" aria-hidden /></a>
          )
        )}
      </div>
    </div>
  );
}

function MembersCode({ code, hasCode, note, member }: { code: string | null; hasCode: boolean; note: string | null; member: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!hasCode) return null;
  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: the code is on screen */
    }
  };
  return (
    <div className={card}>
      <div className="flex items-center justify-between gap-2">
        <p className={label}>Members-only code</p>
        {member && code ? (
          <button type="button" onClick={copy} className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-border px-3 text-caption font-bold text-text-primary">
            {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />} {copied ? 'Copied' : 'Copy'}
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-[11px] font-bold text-white"><Lock className="h-3 w-3" aria-hidden /> Locked</span>
        )}
      </div>
      <p className={cn('mt-1 font-heading text-[26px] font-bold tracking-[0.14em] text-text-primary', !(member && code) && 'select-none blur-[6px]')} aria-hidden={!(member && code)}>
        {member && code ? code : 'XXXXXXXXX'}
      </p>
      <p className="text-caption text-text-secondary">{member && code ? note || 'Use it at checkout. Only members see this.' : 'Tap Join and it unlocks right here. Members get new codes first.'}</p>
    </div>
  );
}

function VoteTab({ poll, closed, onVoted }: { poll: NonNullable<Awaited<ReturnType<typeof getThisWeek>>['poll']> | null; closed: { question: string; winner: string; votes: number }[]; onVoted: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState<number | null>(null);
  // The choice that just got a vote: it plays the burst once (key restarts it on every tap).
  const [burst, setBurst] = useState<{ i: number; key: number } | null>(null);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const vote = async (i: number, signedIn = isAuthenticated) => {
    if (!poll || poll.closed || poll.myVote === i) return;
    if (!signedIn) {
      savePending({ type: 'vote', pollId: poll.id, option: i });
      trackAction('community_sign_in_ask', { for: 'vote' });
      setAsk(i);
      return;
    }
    takePending();
    setErr('');
    setBusy(i);
    try {
      await voteInPoll(poll.id, i);
      markVoted();
      setBurst({ i, key: Date.now() });
      trackAction('community_poll_vote', { poll: poll.id, changed: poll.myVote !== null });
      onVoted();
    } catch (e) {
      setErr((e as { message?: string })?.message || 'Could not save your vote. Try again.');
    } finally {
      setBusy(null);
    }
  };
  const takeBack = async () => {
    if (!poll) return;
    setErr('');
    setBusy(-1);
    try {
      await removeVote(poll.id);
      setBurst(null);
      trackAction('community_poll_unvote', { poll: poll.id });
      onVoted();
    } catch (e) {
      setErr((e as { message?: string })?.message || 'Could not remove your vote. Try again.');
    } finally {
      setBusy(null);
    }
  };
  const closes = poll?.closesAt ? new Date(poll.closesAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className={card}>
        {poll ? (
          <div className="flex flex-col gap-2">
            <p className={label}>{poll.closed ? 'Closed' : `Open${closes ? ` · closes ${closes}` : ''}`}</p>
            <p className="font-heading text-h3 font-bold leading-tight text-text-primary">{poll.question}</p>
            {poll.options.map((o, i) => {
              const mine = poll.myVote === i;
              const showPct = poll.myVote !== null || poll.closed;
              return (
                <button
                  key={o.label}
                  type="button"
                  disabled={poll.closed || busy !== null}
                  onClick={() => vote(i)}
                  aria-pressed={mine}
                  className={cn(
                    'relative flex min-h-[48px] items-center justify-between rounded-xl border px-3 text-left text-body font-semibold transition-colors',
                    mine ? 'border-primary' : 'border-border hover:border-primary/50',
                    burst?.i === i && 'khelo-vote-pop',
                  )}
                >
                  <span className="absolute inset-0 overflow-hidden rounded-xl" aria-hidden>
                    {showPct && <span className={cn('khelo-vote-bar absolute inset-y-0 left-0', mine ? 'bg-primary/25' : 'bg-primary/10')} style={{ width: `${o.percent}%` }} />}
                  </span>
                  <span className="relative flex items-center gap-1.5">
                    {mine && <Check className="h-4 w-4 text-primary" aria-hidden />}
                    {o.label}
                    {mine ? <span className="text-caption font-bold text-primary-dark">your vote</span> : null}
                  </span>
                  {showPct && <span className="relative text-caption font-bold">{o.percent}%</span>}
                  {burst?.i === i && <VoteBurst key={burst.key} />}
                </button>
              );
            })}
            <p className="text-caption text-text-secondary">{poll.total} {poll.total === 1 ? 'vote' : 'votes'} · {poll.myVote === null ? 'tap a choice to vote' : 'tapped the wrong one? Tap another choice to move your vote'}</p>
            {poll.myVote !== null && !poll.closed && (
              <button type="button" onClick={takeBack} disabled={busy !== null} className="self-start text-caption font-bold text-text-secondary underline disabled:opacity-60">
                {busy === -1 ? 'Removing…' : 'Remove my vote'}
              </button>
            )}
            <p className="text-caption text-text-secondary">Most votes {closes ? `on ${closes}` : 'when it closes'} wins. The winner shows under Closed votes.</p>
            {err && <p role="alert" className="text-caption text-error">{err}</p>}
            {ask !== null && (
              <QuickSignIn
                title={`Vote for ${poll.options[ask]?.label ?? 'this'}`}
                line="One tap with Google and your vote is in. You stay right here."
                onClose={() => setAsk(null)}
                onSignedIn={() => {
                  const i = ask;
                  setAsk(null);
                  vote(i, true);
                }}
              />
            )}
          </div>
        ) : (
          <div>
            <p className={label}>Vote</p>
            <p className="mt-1 text-body text-text-secondary">No vote open right now. The next one is announced in the group.</p>
          </div>
        )}
      </div>
      {closed.length > 0 && (
        <div className={card}>
          <p className={label}>Closed votes</p>
          <div className="mt-2 flex flex-col divide-y divide-border">
            {closed.map((c) => (
              <div key={c.question} className="py-2 first:pt-0 last:pb-0">
                <p className="font-heading text-body-emphasis font-bold text-text-primary">{c.question}</p>
                <p className="text-caption text-text-secondary">Winner: {c.winner} · {c.votes} votes</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PhotosTab({ contributors, photos }: { contributors: string[]; photos: { url: string; caption: string | null }[] }) {
  const [sheet, setSheet] = useState<null | 'cafe' | 'photos'>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  // Back from an email sign-in with a half-written suggestion: open it again, filled in.
  useEffect(() => {
    try {
      const p = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null') as Pending | null;
      if (p?.type === 'suggest') {
        setDraft(p.draft);
        setSheet(p.draft.kind);
      }
    } catch {
      /* ignore */
    }
  }, []);
  const [thanks, setThanks] = useState('');
  return (
    <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
      <div className="flex flex-col gap-5">
        <section aria-label="Valorant 5v5 photos" className="flex flex-col gap-2">
          <p className={label}>Valorant 5v5 · XQZ · 5 Dec</p>
          <ValorantEventPhotos limit={9} />
        </section>
        <section aria-label="Photo wall" className="flex flex-col gap-2">
          <p className={label}>Tekken #01 and more</p>
          {photos.length === 0 && <p className="text-body text-text-secondary">Photos from the next challenge land here.</p>}
          <ThumbGrid photos={photos.map((ph) => ({ full: ph.url, thumb: ph.url, alt: ph.caption ?? 'KHEL-O community photo' }))} label="KHEL-O community" />
        </section>
      </div>
      <div className="flex flex-col gap-3">
        {thanks && <p role="status" className="rounded-xl bg-success/10 px-3 py-2 text-body text-text-primary">{thanks}</p>}
        <div className={cn(card, 'flex flex-col gap-2')}>
          <p className="font-heading text-body-emphasis font-bold text-text-primary">Know a café we are missing?</p>
          <p className="text-caption text-text-secondary">Tell us the name and area. We reach out to the owner.</p>
          <button type="button" onClick={() => { trackAction('community_tile_tap', { tile: 'suggest_cafe' }); setSheet('cafe'); }} className="btn-depth min-h-[46px] rounded-xl bg-primary font-bold text-white">Suggest a café</button>
        </div>
        <div className={cn(card, 'flex flex-col gap-2')}>
          <p className="font-heading text-body-emphasis font-bold text-text-primary">Got photos from a challenge?</p>
          <p className="text-caption text-text-secondary">Share a link. Good ones go on the wall.</p>
          <button type="button" onClick={() => { trackAction('community_tile_tap', { tile: 'share_photos' }); setSheet('photos'); }} className="min-h-[46px] rounded-xl border border-border bg-card font-bold text-text-primary">Share photos</button>
        </div>
        <Link href="/community/recap" className={cn(card, 'flex items-center justify-between gap-2 transition-colors hover:border-primary/50')}>
          <span className="font-heading text-body-emphasis font-bold text-text-primary">Tekken #01 recap</span>
          <ArrowRight className="h-4 w-4 text-text-secondary" aria-hidden />
        </Link>
        {contributors.length > 0 && <p className="text-caption text-text-secondary">Thanks to {contributors.join(', ')}.</p>}
      </div>
      {sheet && <ContributeSheet kind={sheet} draft={draft} onClose={() => { setSheet(null); setDraft(null); takePending(); }} onDone={(m) => { setSheet(null); setDraft(null); setThanks(m); }} />}
    </div>
  );
}

function ContributeSheet({ kind, draft, onClose, onDone }: { kind: 'cafe' | 'photos'; draft: Draft | null; onClose: () => void; onDone: (msg: string) => void }) {
  const cafe = kind === 'cafe';
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [title, setTitle] = useState(draft?.title ?? '');
  const [detail, setDetail] = useState(draft?.detail ?? '');
  const [showName, setShowName] = useState(draft?.showName ?? true);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const panel = useRef<HTMLDivElement>(null);
  useSheetHabits(panel, true, onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (signedIn = isAuthenticated) => {
    if (title.trim().length < 2) {
      setError(cafe ? 'Add the café name.' : 'Say which event the photos are from.');
      return;
    }
    if (!signedIn) {
      savePending({ type: 'suggest', draft: { kind, title, detail, showName } });
      trackAction('community_sign_in_ask', { for: kind });
      setAsk(true);
      return;
    }
    takePending();
    setBusy(true);
    setError('');
    try {
      await sendContribution({ kind, title: title.trim(), detail: detail.trim() || undefined, showName });
      markSuggested();
      trackAction('community_contribution', { kind });
      onDone(cafe ? 'Thanks. We will check it out and reach out if it goes live.' : 'Thanks. We will look at it and add it to the wall.');
    } catch (e) {
      setError((e as { message?: string })?.message || 'Could not send. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 md:items-center" role="dialog" aria-modal="true" aria-label={cafe ? 'Suggest a café' : 'Share your photos'} onClick={onClose}>
      <div ref={panel} className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-card p-5 pb-7 md:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-heading text-h3 font-bold text-text-primary">{cafe ? 'Suggest a café' : 'Share your photos'}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-full bg-surface"><X className="h-4 w-4" aria-hidden /></button>
        </div>
        <div className="mt-3 flex flex-col gap-3">
          <label className="text-caption font-bold text-text-secondary">
            {cafe ? 'Café name' : 'Which event or café?'}
            <input className={cn(input, 'mt-1')} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={cafe ? 'e.g. Pixel Arena' : 'e.g. Tekken #01 at AdamsDen'} />
          </label>
          <label className="text-caption font-bold text-text-secondary">
            {cafe ? 'Where is it, and why should we add it?' : 'A link to the photos (Drive, Instagram, anything)'}
            <textarea className={cn(input, 'mt-1 min-h-[84px] py-2')} value={detail} maxLength={1000} onChange={(e) => setDetail(e.target.value)} placeholder={cafe ? 'Area, what they have, what you like' : 'Paste a link'} />
          </label>
          <label className="flex items-center gap-2 text-body text-text-primary">
            <input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} className="h-4 w-4 accent-primary" />
            Put my first name on the contributors list
          </label>
          {error && <p role="alert" className="text-caption text-error">{error}</p>}
          <button type="button" onClick={() => submit()} disabled={busy} className="btn-depth min-h-[48px] rounded-xl bg-primary font-extrabold text-white disabled:opacity-60">{busy ? 'Sending…' : 'Send'}</button>
        </div>
      </div>
      {ask && (
        <QuickSignIn
          title="Sign in to send"
          line="One tap with Google. What you typed stays here and goes out right after."
          onClose={() => setAsk(false)}
          onSignedIn={() => {
            setAsk(false);
            submit(true);
          }}
        />
      )}
    </div>
  );
}

/** After joining: an optional email or number, so we can send drop alerts and offers. Promotions only with the ticked box. */
function LeadForm({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [ok, setOk] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    if (!email.trim() && !phone.trim()) {
      setErr('Add an email or a number, or skip.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await leaveContact({ email: email.trim() || undefined, phone: phone.trim() || undefined, marketingOk: ok });
      markLeadLeft();
      trackAction('community_lead', { email: Boolean(email.trim()), phone: Boolean(phone.trim()) });
      onDone();
    } catch (e) {
      setErr((e as { message?: string })?.message || 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 border-t border-[#BFE9D4] pt-3">
      <p className="text-caption font-bold text-text-primary">Want a heads-up when a drop opens? (optional)</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <input className={input} type="email" inputMode="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
        <input className={input} type="tel" inputMode="tel" autoComplete="tel" placeholder="WhatsApp number" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="WhatsApp number" />
      </div>
      <label className="flex items-start gap-2 text-caption text-text-secondary">
        <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
        <span>Send me drops, challenges and offers by email. One tap to stop any time.</span>
      </label>
      {err && <p role="alert" className="text-caption text-error">{err}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={busy} className="min-h-[44px] flex-1 rounded-xl bg-secondary font-bold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={() => { markLeadLeft(); onDone(); }} className="min-h-[44px] rounded-xl border border-border px-4 font-bold text-text-secondary">Skip</button>
      </div>
    </div>
  );
}


/** The real bracket, with every match time, right in the community. Refreshes on its own. */
function LiveBracketCard({ slug }: { slug: string }) {
  const { data } = useQuery({ queryKey: ['challenge', slug, 'bracket'], queryFn: () => getBracket(slug), refetchInterval: 15_000, retry: 1 });
  if (!data?.drawn) return null;
  return (
    <div className={cn(card, 'md:col-span-2')}>
      <p className={label}>The bracket is live</p>
      <p className="mt-1 text-body text-text-primary">Every match and its time. Tap “Whole bracket” on a phone to see all of it.</p>
      <div className="mt-3"><TeamBracket b={data} tone="light" /></div>
      <Link href={`/challenge/${slug}/bracket`} className="mt-3 inline-flex min-h-[44px] items-center text-body font-semibold text-primary underline underline-offset-4">Open the full bracket page</Link>
    </div>
  );
}
