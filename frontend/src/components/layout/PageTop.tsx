'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { useGoBack } from '@/lib/goBack';
import { cn } from '@/lib/cn';

/** The one back arrow: same size, same corner, on every page that is not a main tab. */
export function BackArrow({ className, home }: { className?: string; home?: string }) {
  const back = useGoBack(home);
  return (
    <button
      type="button"
      aria-label="Go back"
      onClick={back}
      className={cn('press -ml-2.5 flex h-11 w-11 flex-none items-center justify-center rounded-full text-text-primary transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary', className)}
    >
      <ArrowLeft className="h-5 w-5" aria-hidden />
    </button>
  );
}

/** Slim top bar for pages that stand on their own (QR pages, legal pages, "not here"): back, and the logo to Home. */
export function PageTop({ children }: { children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-nav w-full border-b border-border bg-card pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-16 max-w-content items-center gap-1 px-4 md:px-6">
        <BackArrow />
        <Link href="/" aria-label="KHEL-O home" className="flex min-h-[44px] items-center gap-2 whitespace-nowrap">
          <BrandLogo size={36} className="h-9 w-9 rounded-xl shadow-card" />
          <span className="font-heading text-h2 font-bold tracking-tight text-text-primary">KHEL-O</span>
        </Link>
        {children && <div className="ml-auto flex items-center">{children}</div>}
      </div>
    </header>
  );
}
