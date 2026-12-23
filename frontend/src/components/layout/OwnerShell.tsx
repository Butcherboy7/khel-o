'use client';

import { useState, useEffect, Suspense, type ReactNode } from 'react';
import { OwnerAlertProvider } from '@/components/owner/OwnerAlertProvider';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Store,
  Monitor,
  CalendarDays,
  CalendarClock,
  Tag,
  Users,
  Wallet,
  LogOut,
  BarChart3,
  QrCode,
  Settings,
  X,
  Menu,
  ChevronRight,
  LifeBuoy,
  Bell,
  Swords,
  Ticket,
  Search,
  type LucideIcon,
  Banknote,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { useAuthStore } from '@/store/authStore';
import { useGuideSession } from '@/hooks/useOwnerGuide';
import { OwnerFixGate } from '@/components/owner/OwnerFixStrip';
import { OwnerTour } from '@/components/owner/OwnerTour';
import { RoleSwitcher } from '@/components/layout/RoleSwitcher';
import { NavSheet, initialsOf, useBarLifted, BAR_ABOVE_SHEET } from '@/components/layout/NavSheet';
import { PlatformReconfirmModal } from '@/components/owner/PlatformReconfirmModal';
import { apiClient } from '@/lib/api/client';
import { getHostingChallenges } from '@/lib/api/challenges';
import type { User } from '@/types';
import { QuickFindProvider, useQuickFind, useShortcutLabel, SearchHint } from '@/components/owner/quickfind/QuickFind';
import { QuickFindSpotlight } from '@/components/owner/quickfind/QuickFindSpotlight';

/* ── Navigation Items ────────────────────────────────────────────── */

interface NavSection {
  heading: string;
  items: NavItem[];
}

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Shown under the label in the drawer, where there is room to teach. */
  hint?: string;
}

// Labels are the words a café owner already uses, not ours. "Pass Scanner"
// and "Hardware Tiers" are KHEL-O vocabulary that a first-time owner has no
// way to decode; "Scan & Check-in" and "Setups & prices" describe the task.
// Section headings say what the group is FOR, in the second person.
const ownerNavSections: NavSection[] = [
  {
    // Day-to-day operating tasks first: this is what an owner opens the
    // portal to do (check the dashboard, scan a pass, look at a booking).
    heading: 'Today',
    items: [
      {
        label: 'Dashboard',
        href: '/owner/dashboard',
        icon: LayoutDashboard,
        hint: "Today's takings and arrivals",
      },
      {
        label: 'Counter',
        href: '/owner/counter',
        icon: Banknote,
        hint: 'Start, end and collect for walk-ins',
      },
      {
        label: 'Scan & check in',
        href: '/owner/scanner',
        icon: QrCode,
        hint: "Scan a customer's booking pass",
      },
      {
        label: 'Bookings',
        href: '/owner/bookings',
        icon: CalendarDays,
        hint: 'Every booking, past and upcoming',
      },
      {
        label: 'Free slots',
        href: '/owner/availability',
        icon: CalendarClock,
        hint: "What's free right now",
      },
    ],
  },
  {
    heading: 'Your café',
    items: [
      {
        label: 'Setups & prices',
        href: '/owner/tiers',
        icon: Monitor,
        hint: 'What customers can book, and the price per hour',
      },
      { label: 'Offers', href: '/owner/offers', icon: Tag, hint: 'Discounts and happy hours' },
      { label: 'Launch drops', href: '/owner/drops', icon: Ticket, hint: 'Pre-sold seats for a big game launch' },
      { label: 'Reviews', href: '/owner/reviews', icon: Store, hint: 'What customers said' },
      { label: 'Insights', href: '/owner/analytics', icon: BarChart3, hint: 'Busy hours and trends' },
      { label: 'Alerts', href: '/owner/notifications', icon: Bell, hint: 'Updates from KHEL-O' },
    ],
  },
  {
    heading: 'Money & account',
    items: [
      { label: 'Payouts', href: '/owner/payouts', icon: Wallet, hint: 'What you have been paid' },
      { label: 'Your team', href: '/owner/staff', icon: Users, hint: 'Give staff their own login' },
      { label: 'Café settings', href: '/owner/settings', icon: Settings, hint: 'Details, hours and pausing' },
      { label: 'Help & Support', href: '/owner/support', icon: LifeBuoy, hint: 'Ask KHEL-O, or replay the tutorial' },
    ],
  },
];

// Only for owners whose café is hosting a KHEL-O challenge.
const challengesNavItem: NavItem = {
  label: 'Challenges',
  href: '/owner/challenges',
  icon: Swords,
  hint: 'The challenge at your café: players and the day',
};

/** The owner's menu, with Challenges under Today while they host one. */
function useOwnerSections(isStaff: boolean): NavSection[] {
  const { data: hosting } = useQuery({
    queryKey: ['owner', 'hosting-challenges'],
    queryFn: getHostingChallenges,
    enabled: !isStaff,
    staleTime: 5 * 60_000,
  });
  if (isStaff) return [{ heading: 'Operations', items: staffNavItems }];
  if (!hosting?.length) return ownerNavSections;
  return ownerNavSections.map((section, i) =>
    i === 0 ? { ...section, items: [...section.items, challengesNavItem] } : section,
  );
}

// Staff sees a dedicated operational view
const staffNavItems: NavItem[] = [
  { label: 'Dashboard', href: '/owner/dashboard', icon: LayoutDashboard, hint: "Today's arrivals" },
  { label: 'Counter', href: '/owner/counter', icon: Banknote, hint: 'Start, end and collect for walk-ins' },
  { label: 'Scan & check in', href: '/owner/scanner', icon: QrCode, hint: "Scan a customer's booking pass" },
  { label: 'Bookings', href: '/owner/bookings', icon: CalendarDays, hint: 'Every booking, past and upcoming' },
  { label: 'Free slots', href: '/owner/availability', icon: CalendarClock, hint: "What's free right now" },
];

/** Resolves the current route to its nav label, for the mobile title bar. */
function useCurrentSectionLabel(isStaff: boolean): string {
  const pathname = usePathname();
  const all = isStaff
    ? staffNavItems
    : [...ownerNavSections.flatMap((section) => section.items), challengesNavItem];
  // Longest match wins so /owner/settings never resolves to a shorter sibling.
  const match = all
    .filter((item) => pathname.startsWith(item.href))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match?.label ?? (isStaff ? 'Staff Desk' : 'Owner Portal');
}

/* ── Desktop Sidebar ─────────────────────────────────────────────── */

function OwnerSidebar({ isStaff }: { isStaff: boolean }) {
  const pathname = usePathname();
  const { user, logout } = useAuthStore();
  const [cachedUser, setCachedUser] = useState<Partial<User> | null>(null);

  useEffect(() => {
    if (!user && typeof window !== 'undefined') {
      const stored = localStorage.getItem('user');
      if (stored) {
        try {
          setCachedUser(JSON.parse(stored));
        } catch {
          // ignore
        }
      }
    }
  }, [user]);

  const activeUser = user || cachedUser;

  const initials = activeUser?.fullName
    ? activeUser.fullName
        .split(' ')
        .map((n: string) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : activeUser?.email
    ? activeUser.email[0].toUpperCase()
    : 'O';

  const sections = useOwnerSections(isStaff);

  return (
    <aside className="fixed left-0 top-0 z-nav hidden h-screen w-owner-sidebar flex-col border-r border-border bg-secondary lg:flex">
      {/* Brand + Venue */}
      <div className="border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/khelo-logo-64.png" width={32} height={32} alt="" className="h-8 w-8 rounded-xl" />
          <span className="font-heading text-h3 text-white">KHEL-O</span>
        </div>
        <div className="mt-2">
          <p className="text-caption text-white/50 uppercase tracking-wide">
            {isStaff ? 'Staff Portal' : 'Owner Portal'}
          </p>
        </div>
      </div>

      {/* Nav Sections */}
      <nav
        className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-4"
        aria-label="Owner navigation"
      >
        {sections.map((section) => (
          <div key={section.heading} className="mb-4">
            <p className="mb-1 px-3 text-overline text-white/40 uppercase tracking-widest">
              {section.heading}
            </p>
            {section.items.map((item) => {
              const isActive = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  data-tour={`nav:${item.href}`}
                  className={cn(
                    'flex min-h-[40px] items-center gap-3 rounded-xl px-3 py-2.5 text-body-emphasis transition-colors duration-fast',
                    isActive
                      ? 'bg-white/15 text-white font-bold'
                      : 'text-white/60 hover:bg-white/10 hover:text-white',
                  )}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <item.icon className="h-4 w-4 flex-shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* User Footer */}
      <div className="border-t border-white/10 px-4 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-caption font-semibold text-white">
              {initials}
            </div>
            <div className="flex flex-col">
              <span className="truncate text-body-emphasis text-white">
                {activeUser?.fullName || activeUser?.email || 'Café Owner'}
              </span>
              <span className="truncate text-caption text-white/50">
                {isStaff ? 'Staff' : 'Owner'}
              </span>
            </div>
          </div>
          <button
            onClick={logout}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white/40 transition-colors duration-fast hover:bg-white/10 hover:text-white"
            aria-label="Log out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}

/* ── Mobile Navigation Drawer & Bottom Bar ────────────────────────────────────────── */

function OwnerMobileMenu({
  isOpen,
  onClose,
  isStaff,
}: {
  isOpen: boolean;
  onClose: () => void;
  isStaff: boolean;
}) {
  const pathname = usePathname();
  const { user, logout } = useAuthStore();
  const sections = useOwnerSections(isStaff);
  const { open: openFind } = useQuickFind();

  return (
    <NavSheet
      open={isOpen}
      onClose={onClose}
      label="Menu"
      header={
        <div className="flex items-center gap-2 px-4 pb-3 pt-1">
          {/* The sheet is the one place with room to say what a screen is FOR;
              owners who already know what they want can just search. */}
          <button
            type="button"
            onClick={() => {
              onClose();
              openFind();
            }}
            className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 rounded-2xl bg-card px-4 text-left text-body text-text-secondary shadow-sm ring-1 ring-border transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Search className="h-5 w-5 flex-shrink-0" aria-hidden />
            <span className="truncate">Search anything or do something…</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="flex h-12 w-12 flex-none items-center justify-center rounded-full bg-card text-text-secondary shadow-sm ring-1 ring-border transition-transform hover:text-text-primary active:scale-95"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
      }
    >
      <nav className="flex flex-col gap-4" aria-label="Owner menu">
        {sections.map((section) => (
          <section key={section.heading} aria-label={section.heading}>
            <p className="mb-1.5 px-1 text-overline uppercase tracking-widest text-text-tertiary">{section.heading}</p>
            <ul className="divide-y divide-border overflow-hidden rounded-2xl bg-card shadow-sm ring-1 ring-border">
              {section.items.map((item) => {
                const isActive = pathname.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      data-tour={`nav:${item.href}`}
                      onClick={onClose}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'flex min-h-[60px] items-center gap-3 px-3.5 py-2.5 transition-colors',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                        isActive ? 'bg-primary/[0.06]' : 'hover:bg-surface active:bg-surface',
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-10 w-10 flex-none items-center justify-center rounded-xl',
                          isActive ? 'bg-primary text-white' : 'bg-primary/10 text-primary',
                        )}
                      >
                        <item.icon className="h-5 w-5" aria-hidden />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className={cn('text-body-emphasis text-text-primary', isActive && 'font-bold')}>
                          {item.label}
                        </span>
                        {item.hint && (
                          <span className="truncate text-caption leading-snug text-text-tertiary">{item.hint}</span>
                        )}
                      </span>
                      {isActive ? (
                        <span className="flex-none rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                          Here
                        </span>
                      ) : (
                        <ChevronRight className="h-4 w-4 flex-none text-text-tertiary" aria-hidden />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {/* You: on its own card, with log out last and apart from the menu. */}
        <div className="flex flex-col gap-3 rounded-2xl bg-secondary p-4 text-white">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-accent text-caption font-bold">
              {initialsOf(user?.fullName, user?.email, 'O')}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-body-emphasis font-semibold">
                {user?.fullName || user?.email || 'Café Owner'}
              </span>
              <span className="text-caption text-white/55">{isStaff ? 'Staff' : 'Owner'}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                logout();
              }}
              className="flex min-h-[44px] flex-none items-center gap-1.5 rounded-xl px-3 text-body font-semibold text-rose-300 ring-1 ring-inset ring-rose-300/30 transition-colors hover:bg-rose-400/10"
            >
              <LogOut className="h-4 w-4" aria-hidden />
              Log out
            </button>
          </div>
          <RoleSwitcher />
        </div>
      </nav>
    </NavSheet>
  );
}

/** Paid bookings still waiting for their check-in time. Polled so the number
 *  shrinks by itself as start times pass, and refreshed at once on a new booking. */
function useUpcomingBookings(): number {
  const { data } = useQuery<{ count: number }>({
    queryKey: ['owner-upcoming-count'],
    queryFn: async () => {
      const response = await apiClient.get('/api/v1/owner/upcoming-bookings-count');
      return response.data;
    },
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  return data?.count ?? 0;
}

function CountDot({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        'absolute flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1 text-badge font-bold text-white',
        className,
      )}
      aria-hidden
    >
      {count > 9 ? '9+' : count}
    </span>
  );
}

function OwnerNotificationBell() {
  const upcoming = useUpcomingBookings();
  const { data } = useQuery<{ unreadCount: number }>({
    queryKey: ['unread-count'],
    queryFn: async () => {
      const response = await apiClient.get('/api/v1/notifications/unread-count');
      return response.data;
    },
    staleTime: 60_000,
    refetchInterval: 30_000,
  });
  // Upcoming bookings are what the owner has to act on, so they win; the bell
  // falls back to the unread count once none are waiting.
  const unreadCount = upcoming > 0 ? upcoming : data?.unreadCount || 0;

  return (
    <Link
      href="/owner/notifications"
      className="relative flex h-9 w-9 items-center justify-center rounded-full bg-surface text-text-secondary transition-all hover:bg-border/60 hover:text-text-primary active:scale-95 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
      aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} new` : 'Notifications'}
    >
      <Bell className="h-4 w-4" />
      <CountDot count={unreadCount} className="-right-1 -top-1" />
    </Link>
  );
}

function OwnerTopBar({ isStaff }: { isStaff: boolean }) {
  const sectionLabel = useCurrentSectionLabel(isStaff);

  return (
    <header className="sticky top-0 z-nav flex h-14 items-center justify-between gap-2 border-b border-border bg-card px-4 lg:px-8">
      {/* Mobile: the name of where you are. The menu is More in the bottom bar
          and rises from there; a second menu button up here opened a drawer
          from the opposite corner. */}
      <div className="flex min-w-0 items-center gap-1 lg:hidden">
        <span className="truncate font-heading text-h3 text-text-primary">{sectionLabel}</span>
      </div>

      {/* Desktop: say where you are, in the same words as the menu. */}
      <div className="hidden min-w-0 items-center gap-2 lg:flex">
        <span className="truncate font-heading text-h3 text-text-primary">{sectionLabel}</span>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <QuickFindTrigger />
        <OwnerNotificationBell />
        {/* One small icon on phones (a full-width pill squeezed the page name down to "Launch d…");
            the full pills on desktop. Both switch in a single tap. */}
        <div className="lg:hidden">
          <RoleSwitcher compact />
        </div>
        <div className="hidden lg:block">
          <RoleSwitcher />
        </div>
      </div>
    </header>
  );
}

function OwnerBottomNav({
  isStaff,
  menuOpen,
  onToggleMenu,
}: {
  isStaff: boolean;
  menuOpen: boolean;
  onToggleMenu: (open: boolean) => void;
}) {
  const pathname = usePathname();
  const lifted = useBarLifted(menuOpen);
  const upcoming = useUpcomingBookings();
  const sectionLabel = useCurrentSectionLabel(isStaff);

  // Same four destinations, same order, for owner and staff — the desk phone is
  // often shared, and muscle memory shouldn't depend on who is logged in.
  // "Scan" sits centre: it is the one thing done dozens of times a shift.
  const quickItems: (NavItem & { isMenu?: boolean })[] = [
    { label: 'Dashboard', href: '/owner/dashboard', icon: LayoutDashboard },
    { label: 'Bookings', href: '/owner/bookings', icon: CalendarDays },
    { label: 'Scan', href: '/owner/scanner', icon: QrCode },
    { label: 'Counter', href: '/owner/counter', icon: Banknote },
    // Not a grid: Dashboard already wears one, two doors in the same bar.
    { label: 'More', href: '#menu', icon: Menu, isMenu: true },
  ];

  const items = quickItems;
  // On a page that lives in the menu (Offers, Payouts…), More is "where you are".
  const inMenu = !items.some((i) => !i.isMenu && pathname.startsWith(i.href)) && pathname.startsWith('/owner/');

  return (
    <nav
      className={cn(
        'safe-bottom fixed bottom-0 left-0 right-0 flex min-h-bottom-nav items-stretch justify-around border-t border-border bg-card lg:hidden',
        lifted ? BAR_ABOVE_SHEET : 'z-nav',
      )}
      aria-label="Owner bottom navigation"
      // Any tap on the bar while the menu is up also puts the menu away.
      // (More itself toggles; React re-renders between this and its onClick.)
      onClickCapture={(e) => {
        if (menuOpen && !(e.target as Element).closest('[aria-haspopup="dialog"]')) onToggleMenu(false);
      }}
    >
      {items.map((item) => {
        if (item.isMenu) {
          const lit = menuOpen || inMenu;
          return (
            <button
              key="mobile-more-menu"
              type="button"
              onClick={() => onToggleMenu(!menuOpen)}
              aria-label={inMenu ? `More: you are on ${sectionLabel}` : 'More: the full menu'}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              data-tour="nav-more"
              className={cn(
                'flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 transition-colors duration-fast',
                lit ? 'text-primary' : 'text-text-secondary hover:text-text-primary',
              )}
            >
              <span className={cn('flex items-center justify-center rounded-full px-3.5 py-1 transition-all duration-fast', lit && 'bg-primary/12')}>
                <item.icon className="h-5 w-5" aria-hidden />
              </span>
              <span className={cn('text-caption', inMenu ? 'font-bold' : 'font-medium')}>{item.label}</span>
            </button>
          );
        }

        const isActive = pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            data-tour={`nav:${item.href}`}
            className={cn(
              // flex-1 + a 48px floor: every tab owns an equal, thumb-sized slab
              // of the bar instead of only the width its own label happens to need.
              'flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 transition-colors duration-fast',
              isActive ? 'text-primary' : 'text-text-secondary hover:text-text-primary',
            )}
            aria-current={isActive ? 'page' : undefined}
          >
            <span
              className={cn(
                'relative flex items-center justify-center rounded-full px-3.5 py-1 transition-all duration-fast',
                isActive && 'bg-primary/12',
              )}
            >
              <item.icon className="h-5 w-5" />
              {item.href === '/owner/bookings' && <CountDot count={upcoming} className="-right-1 -top-1.5" />}
            </span>
            <span className={cn('text-caption', isActive ? 'font-bold' : 'font-medium')}>
              {item.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

/* ── Quick Find entry points ─────────────────────────────────────── */

/** Desktop: a search field in the top bar. Phone: one icon next to the bell. */
function QuickFindTrigger() {
  const { open } = useQuickFind();
  const shortcut = useShortcutLabel();
  return (
    <>
      <button
        type="button"
        onClick={() => open()}
        data-tour="quick-find"
        className="hidden h-10 w-[min(360px,32vw)] items-center gap-2.5 rounded-xl border border-border bg-surface px-3 text-left text-body text-text-secondary transition-colors hover:border-text-secondary/40 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:flex"
        aria-label="Quick Find: search anything or do something"
        aria-keyshortcuts="Control+K Meta+K"
      >
        <Search className="h-4 w-4 flex-shrink-0" aria-hidden />
        <SearchHint />
        {shortcut && (
          <kbd className="flex-shrink-0 rounded-md border border-border bg-card px-1.5 py-0.5 font-sans text-[11px] font-semibold text-text-secondary">
            {shortcut}
          </kbd>
        )}
      </button>
      <button
        type="button"
        onClick={() => open()}
        data-tour="quick-find-mobile"
        className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-text-primary transition-all hover:bg-border/60 active:scale-95 lg:hidden"
        aria-label="Quick Find: search anything or do something"
      >
        <Search className="h-[18px] w-[18px]" />
      </button>
    </>
  );
}

/* ── Exported Shell ──────────────────────────────────────────────── */

export function OwnerShell({
  children,
  isStaff = false,
}: {
  children: ReactNode;
  isStaff?: boolean;
}) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  useGuideSession();
  const pathname = usePathname();
  useEffect(() => setIsMobileMenuOpen(false), [pathname]);

  return (
    <OwnerAlertProvider>
    <QuickFindProvider isStaff={isStaff}>
    <div className="min-h-screen bg-surface">
      <Suspense fallback={null}>
        <QuickFindSpotlight />
      </Suspense>
      {/* Owner-only: confirms platform/model on tiers that pre-date this
          redesign. Not shown to staff — the backing endpoint requires a
          cafe_owner (or admin) role and always 403s for a staff-only
          account, and platform identity isn't staff's call to make. */}
      {!isStaff && <PlatformReconfirmModal />}
      {!isStaff && <OwnerTour />}
      {!isStaff && <OwnerFixGate />}

      <OwnerSidebar isStaff={isStaff} />

      {/* Main content — offset by owner sidebar on desktop */}
      <div className="lg:pl-owner-sidebar">
        <OwnerTopBar isStaff={isStaff} />
        {/* pb clears the bottom nav (64px) plus the home indicator plus a
            breath of space, so the last control on a page is never sitting
            under the bar. Pages must NOT add their own px-* or max-w-* — the
            content column is decided once, here. */}
        <main className="mx-auto w-full max-w-owner px-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] pt-4 lg:px-8 lg:pb-10 lg:pt-8">
          {children}
        </main>
      </div>

      <OwnerBottomNav
        isStaff={isStaff}
        menuOpen={isMobileMenuOpen}
        onToggleMenu={setIsMobileMenuOpen}
      />

      <OwnerMobileMenu
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        isStaff={isStaff}
      />
    </div>
    </QuickFindProvider>
    </OwnerAlertProvider>
  );
}
