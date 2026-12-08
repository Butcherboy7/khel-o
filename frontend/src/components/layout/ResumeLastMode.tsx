'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { markRoleSwitch, useAuthStore } from '@/store/authStore';

const KEY = 'khelo_last_mode';

/** Remember the mode the person chose last (admin, gamer...). Never throws: storage can be blocked. */
export function rememberMode(mode: string): void {
  try { localStorage.setItem(KEY, mode); } catch { /* ignore */ }
}

let resumed = false; // only the first page the app opens on, never later client-side visits to "/"

/**
 * An admin who opens the app (or the home screen icon) always lands on the Admin Panel, not the gamer home, even if
 * they were in Gamer mode last time (the Gamer switch is one tap away). Rendered inside the customer shell; does nothing for anyone else.
 */
export function ResumeLastMode() {
  const router = useRouter();
  const pathname = usePathname();
  const user = useAuthStore((s) => s.user);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const activeRole = useAuthStore((s) => s.activeRole);
  const switchActiveRole = useAuthStore((s) => s.switchActiveRole);

  useEffect(() => {
    if (resumed || !isHydrated) return;
    resumed = true;
    if (pathname !== '/' || !user || !(user.roles ?? []).includes('admin' as never)) return;
    void (async () => {
      if (activeRole !== 'admin') {
        markRoleSwitch();
        try { await switchActiveRole('admin'); } catch { return; }
      }
      router.replace('/admin');
    })();
  }, [isHydrated, pathname, user, activeRole, switchActiveRole, router]);

  return null;
}
