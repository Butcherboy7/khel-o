'use client';

import Script from 'next/script';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { googleAuth } from '@/lib/api/auth';
import { useAuthStore } from '@/store/authStore';
import { getPublicEnv } from '@/lib/runtimeEnv';
import { fireAnalyticsEvent } from '@/lib/api/analyticsEvents';
import { InAppBrowserNotice } from '@/components/auth/InAppBrowserNotice';
import { returnTarget } from '@/lib/returnTo';
import { internLanding } from '@/lib/workHome';
// google-identity.d.ts is a global ambient type augmentation, picked up
// automatically via tsconfig.json's `include` -- it has no runtime module
// to import, so a value import of it breaks the production webpack build.

interface GoogleSignInButtonProps {
  redirectPath?: string | null;
  onError?: (message: string) => void;
  /** Stay on the page: called once signed in, instead of redirecting. */
  onSuccess?: () => void;
  /** Last line of the Instagram-browser note, e.g. what stays saved. */
  inAppKeeps?: string;
}

export function GoogleSignInButton({ redirectPath, onError, onSuccess, inAppKeeps }: GoogleSignInButtonProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  // Pages built ahead of time don't have the runtime client ID, so the server and the browser must start the same.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const handleCredentialResponse = useCallback(
    async (response: { credential: string }) => {
      try {
        const res = await googleAuth(response.credential);
        setAuth(res.user, res.accessToken, res.refreshToken);

        if (onSuccess) {
          onSuccess();
          return;
        }
        const asked = returnTarget(redirectPath);
        const back = internLanding(res.user.roles, asked) ?? asked;
        if (back) {
          router.push(back);
          return;
        }
        switch (res.user.role) {
          case 'cafe_owner':
          case 'staff':
            router.push('/owner/dashboard');
            break;
          case 'admin':
            router.push('/admin');
            break;
          default:
            router.push('/');
        }
      } catch (err: unknown) {
        const message =
          (err as { message?: string })?.message || 'Google sign-in failed. Please try again.';
        // Counted per browser (the server stamps Instagram/Facebook in-app
        // browsers), so the ad report shows whether sign-in breaks there.
        fireAnalyticsEvent('google_signin_failed', { metadata: { message: message.slice(0, 120) } });
        onError?.(message);
      }
    },
    [redirectPath, router, setAuth, onError, onSuccess],
  );

  const initialize = useCallback(() => {
    const clientId = getPublicEnv('NEXT_PUBLIC_GOOGLE_CLIENT_ID');
    // Checking `window.google` alone isn't enough: this app also loads the
    // Google Maps JS API, which shares the same `window.google` namespace.
    // If Maps sets `window.google = { maps: {...} }` before (or without)
    // Identity Services populating `.accounts.id`, `window.google` is truthy
    // but `.accounts` is undefined — `window.google.accounts.id.initialize`
    // then throws "Cannot read properties of undefined (reading 'id')",
    // which crashed the whole login page for every logged-out visitor.
    if (!clientId || !window.google?.accounts?.id || !containerRef.current) return;

    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: handleCredentialResponse,
    });

    const width = Math.min(400, Math.max(200, containerRef.current.clientWidth || 320));

    window.google.accounts.id.renderButton(containerRef.current, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'pill',
      width,
    });
  }, [handleCredentialResponse]);

  useEffect(() => {
    if (ready && window.google?.accounts?.id) initialize();
  }, [initialize, ready]);

  if (!ready) return <div className="h-10 w-full" aria-hidden />;
  if (!getPublicEnv('NEXT_PUBLIC_GOOGLE_CLIENT_ID')) return null;

  return (
    <>
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onLoad={initialize}
      />
      <InAppBrowserNotice className="mb-2 w-full" keeps={inAppKeeps} />
      <div ref={containerRef} className="flex h-10 w-full justify-center" />
    </>
  );
}
