'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, CirclePlay, HelpCircle, Home, ListChecks, LogOut, MessageCircle, Search, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { useAuthStore } from '@/store/authStore';
import { RoleSwitcher } from '@/components/layout/RoleSwitcher';
import { getToday } from '@/lib/api/acquisition';
import { GuideHost, guideForPath, startGuide } from '@/components/acquisition/Guide';
import { needsHer, useOwnerJobs } from '@/components/acquisition/OwnerJobs';
import { QuickFind, openQuickFind } from '@/components/acquisition/QuickFind';

const NAV: { label: string; href: string; icon: LucideIcon; match: (p: string) => boolean }[] = [
  { label: 'Today', href: '/intern', icon: Home, match: (p) => p === '/intern' },
  { label: 'Owners', href: '/intern/owners', icon: MessageCircle, match: (p) => p.startsWith('/intern/owners') },
  { label: 'My cafés', href: '/intern/cafes', icon: ListChecks, match: (p) => p.startsWith('/intern/cafes') },
  { label: 'Follow-ups', href: '/intern/follow-ups', icon: CalendarClock, match: (p) => p.startsWith('/intern/follow-ups') },
  { label: 'Help', href: '/intern/help', icon: HelpCircle, match: (p) => p.startsWith('/intern/help') },
];

export function InternShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, logout } = useAuthStore();
  const today = useQuery({ queryKey: ['acq', 'today'], queryFn: getToday, staleTime: 30_000, refetchInterval: 60_000 });
  const due = (today.data?.dueCount ?? 0);
  const owners = (useOwnerJobs().data?.items ?? []).filter(needsHer).length;
  const count = (href: string) => (href === '/intern/follow-ups' ? due : href === '/intern/owners' ? owners : 0);

  return (
    <div className="min-h-screen bg-surface text-text-primary lg:flex">
      <aside className="hidden w-60 flex-shrink-0 flex-col border-r border-border bg-card lg:flex">
        <div className="px-5 py-5">
          <div className="flex items-center gap-2.5"><Image src="/brand/khelo-logo-64.png" alt="" width={36} height={36} className="h-9 w-9 rounded-xl shadow-card" /><div className="leading-tight"><p className="font-heading text-h2 font-bold">KHEL-O</p><p className="text-caption text-text-secondary">Intern desk</p></div></div>
        </div>
        <div className="px-3 pb-3">
          <button type="button" onClick={openQuickFind} data-tour="find" className="flex h-11 w-full items-center gap-2 rounded-xl border border-border bg-surface px-3 text-body text-text-secondary hover:border-primary">
            <Search className="h-4 w-4" aria-hidden /><span className="flex-1 text-left">Find a café</span><kbd className="rounded border border-border bg-card px-1.5 text-[11px] font-semibold">Ctrl K</kbd>
          </button>
        </div>
        <nav className="flex-1 space-y-1 px-3" aria-label="Intern sections" data-tour="nav">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={n.match(pathname) ? 'page' : undefined}
              className={cn('flex h-11 items-center gap-3 rounded-xl px-3 text-body font-semibold', n.match(pathname) ? 'bg-primary/10 text-primary' : 'text-text-secondary hover:bg-surface')}>
              <n.icon className="h-5 w-5" aria-hidden />
              <span className="flex-1">{n.label}</span>
              {count(n.href) > 0 && <span className="rounded-full bg-error px-1.5 text-[11px] font-bold leading-5 text-white">{count(n.href)}</span>}
            </Link>
          ))}
        </nav>
        <div className="space-y-2 border-t border-border p-3">
          <button type="button" onClick={() => startGuide(guideForPath(pathname))} className="flex h-11 w-full items-center gap-2 rounded-xl bg-primary/10 px-3 text-body font-semibold text-primary"><CirclePlay className="h-5 w-5" aria-hidden />Tutorial</button>
          <RoleSwitcher />
          <div className="flex items-center gap-2 px-2 text-caption text-text-secondary">
            <span className="min-w-0 flex-1 truncate">{user?.fullName}</span>
            <button type="button" onClick={() => logout()} aria-label="Log out" className="rounded-lg p-2 hover:bg-surface"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1 pb-24 lg:pb-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card/95 px-4 backdrop-blur lg:hidden">
          <Image src="/brand/khelo-logo-64.png" alt="" width={32} height={32} className="-mr-1 h-8 w-8 flex-none rounded-lg" />
          <p className="flex-1 whitespace-nowrap font-heading text-h3">KHEL-O<span className="hidden text-text-secondary sm:inline"> · Intern</span></p>
          <button type="button" onClick={openQuickFind} aria-label="Find a café" data-tour="find-m" className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-surface"><Search className="h-5 w-5" /></button>
          <button type="button" onClick={() => startGuide(guideForPath(pathname))} className="flex h-10 items-center gap-1 rounded-xl bg-primary/10 px-3 text-caption font-semibold text-primary"><CirclePlay className="h-4 w-4" aria-hidden />Tutorial</button>
          <RoleSwitcher compact />
          <button type="button" onClick={() => logout()} aria-label="Log out" className="rounded-lg p-2"><LogOut className="h-5 w-5" /></button>
        </header>
        <main id="intern-main" className="mx-auto w-full max-w-[1320px] px-4 py-5 lg:px-8 lg:py-8">{children}</main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Intern sections" data-tour="nav">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} aria-current={n.match(pathname) ? 'page' : undefined}
            className={cn('relative flex h-16 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold', n.match(pathname) ? 'text-primary' : 'text-text-secondary')}>
            <n.icon className="h-5 w-5" aria-hidden />
            {n.label}
            {count(n.href) > 0 && <span className="absolute right-[20%] top-2 rounded-full bg-error px-1.5 text-[10px] font-bold leading-4 text-white">{count(n.href)}</span>}
          </Link>
        ))}
      </nav>
      <GuideHost />
      <QuickFind />
    </div>
  );
}
