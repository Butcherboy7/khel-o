'use client';

import { useState, Suspense, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import { Mail, Lock, Loader2 } from 'lucide-react';
import { z } from 'zod';
import { Button, Input, Card, CardContent } from '@/components/ui';
import { login } from '@/lib/api/auth';
import { useAuthStore } from '@/store/authStore';
import { ActivityNotice } from '@/components/legal/ActivityNotice';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { useBotGuard } from '@/components/auth/BotGuard';
import { getBookingIntent, clearBookingIntent } from '@/lib/bookingIntent';
import { returnTarget } from '@/lib/returnTo';
import { internLanding } from '@/lib/workHome';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  // A link made for café owners (…/owners/gta6) lands here with ?owner=1.
  const forOwners = searchParams.get('owner') === '1';
  // The explicit ?redirect=, else the page they were on before tapping Log in.
  const redirectPath = typeof window === 'undefined' ? redirectParam : returnTarget(redirectParam);

  const setAuth = useAuthStore((s) => s.setAuth);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<{ email?: string; password?: string }>({});
  const [isLoading, setIsLoading] = useState(false);
  const { guardFields, trap } = useBotGuard();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    
    const result = loginSchema.safeParse({ email, password });
    if (!result.success) {
      const fieldErrors: { email?: string; password?: string } = {};
      result.error.issues.forEach(err => {
        fieldErrors[err.path[0] as keyof typeof fieldErrors] = err.message;
      });
      setValidationErrors(fieldErrors);
      return;
    }
    
    setValidationErrors({});
    setError(null);
    setIsLoading(true);

    try {
      const res = await login({ email, password, ...(await guardFields()) });
      setAuth(res.user, res.accessToken, res.refreshToken);

      const desk = internLanding(res.user.roles, redirectPath);
      if (desk) {
        clearBookingIntent();
        router.push(desk);
      } else if (redirectPath) {
        clearBookingIntent();
        router.push(redirectPath);
      } else {
        // No ?redirect= — the app may have crashed mid-navigation before it
        // could attach one (see global-error.tsx). Fall back to a booking
        // intent persisted in localStorage, which survives a crash + reload.
        const intent = getBookingIntent();
        if (intent) {
          clearBookingIntent();
          router.push(intent.returnPath);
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
          case 'intern':
            router.push('/intern');
            break;
          default:
            router.push('/');
            break;
        }
      }
    } catch (err: unknown) {
      const errorObj = err as { message?: string };
      setError(errorObj?.message || 'Invalid email or password. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Card elevation="raised">
      <CardContent className="p-6 md:p-8">
        <form onSubmit={handleSubmit} className="relative flex flex-col gap-4">
          {trap}
          <div>
            <h2 className="font-heading text-h2 text-text-primary">{forOwners ? 'Café owner sign in' : 'Sign in'}</h2>
            <p className="text-body text-text-secondary mt-0.5">
              {forOwners ? 'Use the account you run your café with. Your guide opens right after.' : 'See your bookings and QR passes'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-error/10 border border-error/20 p-3 text-caption text-error"
            >
              {error}
            </div>
          )}

          {/* One tap is the fastest way in on a phone, so it leads. */}
          <GoogleSignInButton
            redirectPath={redirectPath}
            onError={(message) => setError(message)}
          />
          {/* Google can create the account here too, so the notice sits under it. */}
          <ActivityNotice className="-mt-2" />

          <div className="flex items-center gap-3 py-1">
            <div className="h-px flex-1 bg-border" />
            <span className="text-caption text-text-tertiary">or use your email</span>
            <div className="h-px flex-1 bg-border" />
          </div>

          <Input
            label="Email Address"
            type="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            leftIcon={<Mail className="h-4 w-4" />}
            required
            autoComplete="email"
            error={validationErrors.email}
          />

          <div>
            <Input
              label="Password"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              leftIcon={<Lock className="h-4 w-4" />}
              required
              autoComplete="current-password"
              error={validationErrors.password}
            />
            <div className="mt-1.5 text-right">
              <Link
                href="/forgot-password"
                className="hit-area text-caption font-semibold text-primary hover:underline transition-colors"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            isLoading={isLoading}
            loadingText="Signing in..."
            className="mt-2"
          >
            Sign In
          </Button>

        </form>
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div className="w-full max-w-md">
      {/* Brand Header */}
      <div className="flex flex-col items-center text-center mb-8">
        <Image
          src="/brand/khelo-logo-64.png"
          alt=""
          width={48}
          height={48}
          className="h-12 w-12 rounded-2xl shadow-float mb-3"
          priority
        />
        <h1 className="font-heading text-display text-text-primary">KHEL-O</h1>
        <p className="text-body text-text-secondary mt-1">
          Book gaming cafés &amp; game zones near you
        </p>
      </div>

      <Suspense
        fallback={
          <div className="flex min-h-[480px] items-center justify-center md:min-h-[496px]">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        }
      >
        <LoginForm />
      </Suspense>

      {/* Footer Link */}
      <p className="text-center text-body text-text-secondary mt-6">
        Don&apos;t have an account?{' '}
        <Link
          href="/register"
          className="hit-area font-semibold text-primary hover:underline transition-colors"
        >
          Create an account
        </Link>
      </p>
      {/* Many people arrive here from a link and leave: give them a way in without signing in. */}
      <p className="mt-3 text-center text-caption text-text-secondary">
        Just looking?{' '}
        <Link href="/gta6/near-me" className="hit-area font-semibold text-primary hover:underline">
          See GTA 6 cafés near you
        </Link>
      </p>
    </div>
  );
}
