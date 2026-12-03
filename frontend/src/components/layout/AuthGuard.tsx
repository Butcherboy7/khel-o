'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { roleSwitchInFlight, sanitizeActiveRole, useAuthStore } from '@/store/authStore';
import type { UserRole } from '@/types';
import { Loader2 } from 'lucide-react';

interface AuthGuardProps {
  allowedRoles: UserRole[];
  children: ReactNode;
  fallbackPath?: string;
}

/**
 * AuthGuard protects route groups by role.
 * - Unauthenticated users are redirected to /login.
 * - Authenticated users with wrong role are redirected to their portal.
 * - Renders a minimal loading state during hydration to prevent flash.
 */
export function AuthGuard({
  allowedRoles,
  children,
  fallbackPath,
}: AuthGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, activeRole, isAuthenticated, isHydrated, isLoading, setActiveRole } = useAuthStore();

  useEffect(() => {
    if (!isHydrated || isLoading) return;

    if (!isAuthenticated || !user) {
      // Save draft query if on booking wizard
      const search = typeof window !== 'undefined' ? window.location.search : '';
      const fullRedirect = `${pathname}${search}`;
      router.replace(`/login?redirect=${encodeURIComponent(fullRedirect)}`);
      return;
    }

    // Gate on activeRole (the role the switcher sets), not user.role — that's
    // the account's single legacy "primary" DB column and never changes when
    // switching roles, so gating on it made every route bounce a multi-role
    // account straight back out the moment it switched to any non-primary role.
    // activeRole is a client-persisted preference, not a permission — re-validate
    // it against the server-issued roles before trusting it to gate a route.
    const effectiveRole = sanitizeActiveRole(activeRole, user?.roles);
    if (roleSwitchInFlight()) return;
    if (!allowedRoles.includes(effectiveRole as UserRole)) {
      // A multi-role account (e.g. same account is both cafe_owner and admin)
      // landing on a route via bookmark/deep-link/fresh tab has activeRole
      // stuck on whatever workspace it was last in, even though the server-
      // issued user.roles already authorizes this route. Auto-switch the
      // workspace instead of silently bouncing to the other workspace's
      // dashboard — only redirect away when the account is genuinely
      // unauthorized for every allowed role on this route.
      const serverRoles = new Set(user?.roles ?? []);
      const authorizedRole = allowedRoles.find((r) => serverRoles.has(r));
      if (authorizedRole) {
        setActiveRole(authorizedRole);
        return;
      }
      const redirect = fallbackPath ?? getRoleDefaultPath(effectiveRole as UserRole);
      router.replace(redirect);
    }
  }, [isHydrated, isLoading, isAuthenticated, user, activeRole, allowedRoles, fallbackPath, router, pathname, setActiveRole]);

  // Show loading spinner during hydration
  if (!isHydrated || isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-surface">
        <Loader2
          className="h-8 w-8 animate-spin text-primary"
          aria-label="Loading application"
        />
      </div>
    );
  }

  // Not authenticated or wrong role — guard will redirect
  if (!isAuthenticated || !user || !allowedRoles.includes(sanitizeActiveRole(activeRole, user?.roles) as UserRole)) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-surface">
        <Loader2
          className="h-8 w-8 animate-spin text-primary"
          aria-label="Redirecting"
        />
      </div>
    );
  }

  return <>{children}</>;
}

function getRoleDefaultPath(role: UserRole): string {
  switch (role) {
    case 'gamer':
      return '/';
    case 'cafe_owner':
      return '/owner/dashboard';
    case 'staff':
      return '/owner/bookings';
    case 'admin':
      return '/admin';
    case 'intern':
      return '/intern';
    default:
      return '/';
  }
}
