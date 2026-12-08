'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Home,
  Compass,
  CalendarDays,
  UserCircle,
  Users,
  Bell,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { useAuthStore } from '@/store/authStore';
import { usePageLoaded } from '@/hooks/usePageLoaded';
import { RoleSwitcher } from '@/components/layout/RoleSwitcher';
import { RedBadge } from '@/components/customer/RedBadge';
import { CampaignBadgeClaimer } from '@/components/customer/CampaignBadgeClaimer';
import { ChallengePopup } from '@/components/customer/ChallengePopup';
import { markChallengeSeen, useChallengeNudge } from '@/lib/challengeNudge';
import { apiClient } from '@/lib/api/client';
import { getThisWeek } from '@/lib/api/community';
import { SEEN_POST_KEY, SEEN_RESULT_KEY } from '@/lib/communityJoin';
import { LATEST_RESULT_ID } from '@/challenges/valorant-5v5-xqz-result';

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  matchPrefix?: boolean;
  /** Other sections this tab owns (the GTA 6 search pages open inside Explore). */
  alsoMatch?: string[];
}

function isNavActive(item: NavItem, pathname: string): boolean {
  if (item.alsoMatch?.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;
  return item.matchPrefix ? pathname.startsWith(item.href) && item.href !== '/' : pathname === item.href;
}

const customerNavItems: NavItem[] = [
  { label: 'Home', href: '/', icon: Home, matchPrefix: false },
  { label: 'Explore', href: '/browse', icon: Compass, matchPrefix: true, alsoMatch: ['/gta6'] },
  { label: 'Bookings', href: '/bookings', icon: CalendarDays, matchPrefix: true },
  { label: 'Community', href: '/community', icon: Users, matchPrefix: true },
  { label: 'Me', href: '/profile', icon: UserCircle, matchPrefix: false },
];

/** Profile is where the challenge pop-up tucks itself away. While its "New"
 *  tag is on, signed-out visitors go straight to My challenges (Profile would
 *  only ask them to log in). */
function useProfileNav() {
  // The upcoming-challenge nudge now lives on Community (red dot), not Profile.
  return { showNew: false, href: (item: NavItem) => item.href };
}

/** Red dot on Community while this week's post has not been opened on this phone. */
function useCommunityDot(): boolean {
  const { data } = useQuery({ queryKey: ['community-week'], queryFn: getThisWeek, staleTime: 300_000, retry: false });
  const { challenge, unseen } = useChallengeNudge();
  const pathnameNow = usePathname();
  // Opening Community is how you see the upcoming challenge: that clears the dot (and the pop-up).
  useEffect(() => {
    if (challenge && pathnameNow.startsWith('/community')) markChallengeSeen(challenge.slug);
  }, [challenge, pathnameNow]);
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  const [seenResult, setSeenResult] = useState<string | null | undefined>(undefined);
  const pathname = usePathname();
  useEffect(() => {
    try {
      setSeen(localStorage.getItem(SEEN_POST_KEY));
      setSeenResult(localStorage.getItem(SEEN_RESULT_KEY));
    } catch {
      setSeen(null);
      setSeenResult(null);
    }
  }, [pathname]);
  // Logged in: the account remembers what was shown, so a second phone stays quiet.
  const [serverPost, serverResult] = (data?.seen ?? '').split('|');
  const newPost = Boolean(data?.post && seen !== undefined && seen !== data.post.id && serverPost !== data.post.id);
  // A new result (the Valorant champions) lights the dot until Community is opened.
  const newResult = seenResult !== undefined && seenResult !== LATEST_RESULT_ID && serverResult !== LATEST_RESULT_ID;
  return (newPost || newResult || unseen) && !pathname.startsWith('/community');
}

function Dot({ className }: { className?: string }) {
  return <span aria-label="New" className={cn('h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-card', className)} />;
}

function NewTag({ className }: { className?: string }) {
  return (
    <span className={cn('rounded-full bg-accent px-1.5 py-px text-[9px] font-bold uppercase leading-[14px] tracking-wide text-white', className)}>
      New
    </span>
  );
}

function CustomerHeader() {
  const pathname = usePathname();
  // Prefetch these pages after the first screen, not during it.
  const prefetch = usePageLoaded() ? undefined : false;
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const communityDot = useCommunityDot();

  const { data: unreadData } = useQuery<{ unreadCount: number }>({
    queryKey: ['unread-count'],
    queryFn: async () => {
      const response = await apiClient.get('/api/v1/notifications/unread-count');
      return response.data;
    },
    enabled: isAuthenticated,
    staleTime: 60_000,
    refetchInterval: 30_000,
  });

  const profileNav = useProfileNav();
  const initial = user?.fullName ? user.fullName[0].toUpperCase() : 'A';
  const unreadCount = unreadData?.unreadCount || 0;

  return (
    <header className="sticky top-0 z-nav w-full border-b border-border bg-card">
      <div className="mx-auto flex h-16 max-w-wide items-center justify-between px-4 md:px-6">
        {/* Brand Logo */}
        <Link prefetch={prefetch} href="/" className="flex items-center gap-2">
          <Image
            src="/brand/khelo-logo-64.png"
            alt=""
            width={36}
            height={36}
            className="h-9 w-9 rounded-xl shadow-card"
            priority
          />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="font-heading text-h2 font-bold tracking-tight text-text-primary">KHEL-O</span>
            {/* Says what the site is on every visit, beside the Log in button.
                Signed in, it greets by name instead. */}
            {pathname === '/' && (
              <span className="max-w-[calc(100vw-150px)] truncate text-[11px] font-semibold text-text-secondary sm:max-w-none md:text-caption">
                {isAuthenticated && user?.fullName ? `Hey ${user.fullName.split(' ')[0]}` : 'Book gaming cafés & game zones near you'}
              </span>
            )}
          </span>
        </Link>

        {/* Center Navigation Links with Active State Highlighting */}
        <nav className="hidden items-center gap-1 md:flex" aria-label="Desktop navigation">
          {customerNavItems.map((item) => {
            const isActive = isNavActive(item, pathname);

            return (
              <Link
                prefetch={prefetch}
                key={item.href}
                href={profileNav.href(item)}
                data-challenge-dock={item.href === '/community' ? '' : undefined}
                onClick={item.href === '/community' ? () => { try { sessionStorage.setItem('khelo.tab-click', '1'); } catch { /* ignore */ } } : undefined}
                className={cn(
                  'relative rounded-full px-4 py-2 text-body font-medium transition duration-fast',
                  isActive
                    ? 'bg-primary/10 font-bold text-primary shadow-sm'
                    : 'text-text-secondary hover:bg-surface hover:text-text-primary',
                )}
                aria-current={isActive ? 'page' : undefined}
              >
                {item.label}
                {item.href === '/profile' && profileNav.showNew && <NewTag className="absolute -right-1 -top-1" />}
                {item.href === '/community' && communityDot && <Dot className="absolute right-1 top-1" />}
                {isActive && (
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 h-0.5 w-4 rounded-full bg-primary" />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-3">
          {isAuthenticated ? (
            <>
              <RoleSwitcher compact />
              <Link
                prefetch={prefetch}
                href="/notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-full bg-surface text-text-secondary transition hover:bg-border/60 hover:text-text-primary active:scale-95"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                <RedBadge count={unreadCount} className="absolute -right-1 -top-1" />
              </Link>

              <Link prefetch={prefetch} href="/profile">
                <div className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-secondary font-heading text-caption font-semibold text-white shadow-card transition-transform hover:scale-105">
                  {initial}
                  {user?.avatarUrl && (
                    // The photo covers the letter; if it fails to load it hides itself and the letter shows.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={user.avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 h-full w-full object-cover"
                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    />
                  )}
                </div>
              </Link>
            </>
          ) : (
            <Link
              prefetch={prefetch}
              href={`/login?redirect=${encodeURIComponent(pathname)}`}
              className="btn-depth inline-flex min-h-[36px] items-center rounded-full bg-primary px-4 text-caption font-semibold text-white transition-colors hover:bg-primary-dark"
            >
              Log in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

function CustomerBottomNav() {
  const pathname = usePathname();
  const prefetch = usePageLoaded() ? undefined : false;
  const profileNav = useProfileNav();
  const communityDot = useCommunityDot();

  return (
    <nav
      // min-h, not h: `safe-bottom` adds the home-indicator inset as padding,
      // and with border-box a fixed height would absorb it and squash the
      // icons into the remaining ~30px instead of growing the bar.
      className="fixed bottom-0 left-0 right-0 z-nav grid min-h-bottom-nav grid-cols-5 items-center border-t border-border bg-card safe-bottom md:hidden shadow-overlay"
      aria-label="Mobile navigation"
    >
      {customerNavItems.map((item) => {
        const isActive = isNavActive(item, pathname);

        return (
          <Link
            prefetch={prefetch}
            key={item.href}
            href={profileNav.href(item)}
            data-challenge-dock={item.href === '/community' ? '' : undefined}
                onClick={item.href === '/community' ? () => { try { sessionStorage.setItem('khelo.tab-click', '1'); } catch { /* ignore */ } } : undefined}
            className={cn(
              // Equal 1fr column per tab; min-w-0 so a long label can never widen its column.
              'flex min-w-0 flex-col items-center gap-0.5 px-1 py-1.5 transition duration-fast',
              isActive ? 'text-primary-dark font-bold' : 'text-text-secondary hover:text-text-primary',
            )}
            aria-current={isActive ? 'page' : undefined}
          >
            <span
              className={cn(
                // Fixed-size pill so every icon sits dead-centre of its column, active or not.
                'relative flex h-7 w-12 items-center justify-center rounded-full transition duration-fast',
                isActive && 'bg-primary/12',
              )}
            >
              <item.icon className="h-5 w-5" />
              {item.href === '/profile' && profileNav.showNew && <NewTag className="absolute -right-1 -top-1" />}
              {item.href === '/community' && communityDot && <Dot className="absolute right-1.5 top-0.5" />}
            </span>
            <span className="max-w-full truncate text-badge">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

// Café detail and the booking wizard carry their own compact, contextual
// header (← café name / city) so the global brand header — logo, nav,
// login — doesn't repeat once a customer has already picked a café from
// discovery. It stays for every other route, including discovery itself.
function hasContextualHeader(pathname: string): boolean {
  return pathname.startsWith('/cafe/') || pathname === '/bookings/new';
}

// An admin who opens the app (a fresh tab or a cold start of the installed app) lands in the Admin Panel, not on the
// gamer Home. Switching to Gamer Mode on purpose sets the same flag, so that choice is never overridden.
function useAdminLanding() {
  const router = useRouter();
  const pathname = usePathname();
  const user = useAuthStore((s) => s.user);
  useEffect(() => {
    if (!user) return;
    let seen = false;
    try { seen = sessionStorage.getItem('khelo_landed') === '1'; sessionStorage.setItem('khelo_landed', '1'); } catch { /* private mode: still land once per page load */ }
    if (seen || pathname !== '/') return;
    if ((user.roles || []).includes('admin')) router.replace('/admin');
  }, [user, pathname, router]);
}

export function CustomerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  useAdminLanding();
  const skipGlobalHeader = hasContextualHeader(pathname);

  return (
    <div className="min-h-screen bg-surface/40">
      {!skipGlobalHeader && <CustomerHeader />}

      <main
        className={cn(
          // Mobile: clear the fixed bottom bar (64px + the phone's home-indicator space) and leave breathing room.
          'mx-auto w-full max-w-wide px-4 md:px-6 pb-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom,0px)+2.5rem)] md:pb-12',
          skipGlobalHeader ? 'py-3 md:py-4' : 'py-6 md:py-8'
        )}
      >
        {children}
      </main>

      {/* Checkout is one focused screen with its own pay bar: no tab bar. */}
      {pathname !== '/bookings/new' && !pathname.startsWith('/drops/') && <CustomerBottomNav />}
      <CampaignBadgeClaimer />
      <ChallengePopup />
    </div>
  );
}
