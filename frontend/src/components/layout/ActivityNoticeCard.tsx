'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuthStore } from '@/store/authStore';
import { acknowledgeConsent, getConsent } from '@/lib/api/trackingConsent';

const SEEN_KEY = 'khelo-activity-card-seen';

/**
 * One small, dismissible card for people who signed up before the sign-up
 * notice existed. Not a modal: nothing is blocked and tracking is not paused
 * while it is on screen. "Got it" (or Settings) records that they were told.
 */
export function ActivityNoticeCard() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.user?.role);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || role !== 'gamer') return;
    try {
      if (localStorage.getItem(SEEN_KEY)) return;
    } catch {}
    let cancelled = false;
    getConsent()
      .then((c) => {
        if (cancelled) return;
        if (c.informed) {
          try { localStorage.setItem(SEEN_KEY, '1'); } catch {}
        } else {
          setShow(true);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [isAuthenticated, role]);

  if (!show) return null;

  const done = () => {
    setShow(false);
    try { localStorage.setItem(SEEN_KEY, '1'); } catch {}
    acknowledgeConsent().catch(() => {});
  };

  return (
    <div
      role="status"
      className="fixed inset-x-3 z-nav mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-border bg-card p-3 shadow-card bottom-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom,0px)+0.75rem)]"
    >
      <p className="flex-1 text-caption text-text-primary">
        <span className="font-bold">We now personalise your café picks</span>
        <br />
        <span className="text-text-secondary">Based on your activity on KHEL-O.</span>
      </p>
      <Link
        href="/profile#privacy"
        onClick={done}
        className="flex min-h-[44px] items-center rounded-xl px-2 text-caption font-semibold text-text-secondary"
      >
        Settings
      </Link>
      <button
        type="button"
        onClick={done}
        className="min-h-[44px] rounded-xl bg-primary px-3 text-caption font-bold text-white"
      >
        Got it
      </button>
    </div>
  );
}
