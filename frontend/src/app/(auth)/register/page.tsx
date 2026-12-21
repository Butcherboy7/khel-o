'use client';

import { useState, useEffect, Suspense, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import { Mail, Lock, User, Phone, Loader2 } from 'lucide-react';
import { z } from 'zod';
import { Button, Input, Card, CardContent } from '@/components/ui';
import { register } from '@/lib/api/auth';
import { useBotGuard } from '@/components/auth/BotGuard';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useAnalyticsStore } from '@/store/analyticsStore';
import { ActivityNotice } from '@/components/legal/ActivityNotice';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { returnTarget } from '@/lib/returnTo';
import { getBookingIntent, clearBookingIntent } from '@/lib/bookingIntent';

const registerSchema = z.object({
  fullName: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  phoneNumber: z.string().regex(/^(\+91|0)?[6-9]\d{9}$/, 'Please enter a valid Indian phone number'),
  agreedToTerms: z.literal(true, {
    message: 'Please agree to the Terms & Conditions and Privacy Policy to continue',
  }),
});

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const redirectPath = typeof window === 'undefined' ? redirectParam : returnTarget(redirectParam);

  const setAuth = useAuthStore((s) => s.setAuth);
  const selectedCity = useLocationStore((s) => s.selectedCity);
  const isPreciseLocation = useLocationStore((s) => s.isPreciseLocation);
  const sessionId = useAnalyticsStore((s) => s.sessionId);
  const attribution = useAnalyticsStore((s) => s.attribution);
  const captureAttributionFromUrl = useAnalyticsStore((s) => s.captureAttributionFromUrl);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [heardAboutUs, setHeardAboutUs] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<{ fullName?: string; email?: string; password?: string; phoneNumber?: string; agreedToTerms?: string }>({});
  const [isLoading, setIsLoading] = useState(false);
  const { guardFields, trap } = useBotGuard();

  useEffect(() => {
    captureAttributionFromUrl(new URLSearchParams(searchParams.toString()));
    // Runs once on mount to catch any utm_* params this landing carried.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    
    const result = registerSchema.safeParse({ fullName, email, password, phoneNumber, agreedToTerms });
    if (!result.success) {
      const fieldErrors: { fullName?: string; email?: string; password?: string; phoneNumber?: string; agreedToTerms?: string } = {};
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
      const res = await register({
        fullName,
        email,
        password,
        phoneNumber: phoneNumber || undefined,
        city: isPreciseLocation && selectedCity !== 'All Cities' ? selectedCity : undefined,
        acquisitionSource: attribution?.source ?? (heardAboutUs || undefined),
        acquisitionMedium: attribution?.medium ?? (heardAboutUs ? 'self_reported' : undefined),
        acquisitionCampaign: attribution?.campaign ?? undefined,
        sessionId,
        ...(await guardFields()),
      });
      setAuth(res.user, res.accessToken, res.refreshToken);

      if (redirectPath) {
        clearBookingIntent();
        router.push(redirectPath);
      } else {
        // No ?redirect= — fall back to a booking intent persisted in
        // localStorage, which survives a crash + reload (see
        // global-error.tsx) that could otherwise drop the query param.
        const intent = getBookingIntent();
        if (intent) {
          clearBookingIntent();
          router.push(intent.returnPath);
        } else {
          router.push('/');
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Registration failed. Please check your inputs.');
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
            <h2 className="font-heading text-h2 text-text-primary">Create Account</h2>
            <p className="text-body text-text-secondary mt-0.5">
              Book a slot, get deals, and pay online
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

          <Input
            label="Full Name *"
            type="text"
            placeholder="e.g. Rahul Sharma"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            leftIcon={<User className="h-4 w-4" />}
            required
            error={validationErrors.fullName}
          />

          <Input
            label="Email Address *"
            type="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            leftIcon={<Mail className="h-4 w-4" />}
            required
            autoComplete="email"
            error={validationErrors.email}
          />

          <Input
            label="Phone Number *"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="+91 98765 43210"
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
            leftIcon={<Phone className="h-4 w-4" />}
            hint="Used for booking updates and offers"
            required
            error={validationErrors.phoneNumber}
          />

          <Input
            label="Password *"
            type="password"
            placeholder="At least 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            leftIcon={<Lock className="h-4 w-4" />}
            hint="Must be at least 8 characters"
            required
            autoComplete="new-password"
            error={validationErrors.password}
          />

          {!attribution && (
            <div>
              <label className="text-caption font-semibold text-text-secondary mb-1 block">
                How did you hear about us? (optional)
              </label>
              <select
                value={heardAboutUs}
                onChange={(e) => setHeardAboutUs(e.target.value)}
                className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-body text-text-primary"
              >
                <option value="">Select one</option>
                <option value="instagram">Instagram</option>
                <option value="google">Google</option>
                <option value="referral">Friend/Referral</option>
                <option value="college">College</option>
                <option value="other">Other</option>
              </select>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className="flex cursor-pointer items-start gap-1 text-caption text-text-secondary">
              {/* 44px hit area around the same 16px box. */}
              <span className="-my-3 -ml-3.5 flex h-11 w-11 shrink-0 items-center justify-center">
              <input
                type="checkbox"
                checked={agreedToTerms}
                onChange={(e) => setAgreedToTerms(e.target.checked)}
                required
                aria-invalid={validationErrors.agreedToTerms ? 'true' : undefined}
                aria-describedby={validationErrors.agreedToTerms ? 'agreed-to-terms-error' : undefined}
                className="h-4 w-4 shrink-0 cursor-pointer rounded border-border text-primary focus:outline-none focus:ring-2 focus:ring-primary"
              />
              </span>
              <span>
                I agree to KHEL-O&apos;s{' '}
                <Link href="/terms" target="_blank" className="font-semibold text-primary hover:underline">
                  Terms &amp; Conditions
                </Link>
                ,{' '}
                <Link href="/privacy" target="_blank" className="font-semibold text-primary hover:underline">
                  Privacy Policy
                </Link>
                , and{' '}
                <Link href="/cookie-policy" target="_blank" className="font-semibold text-primary hover:underline">
                  Cookie Policy
                </Link>
                .
              </span>
            </label>
            {validationErrors.agreedToTerms && (
              <p id="agreed-to-terms-error" role="alert" className="text-caption text-error">
                {validationErrors.agreedToTerms}
              </p>
            )}
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            isLoading={isLoading}
            loadingText="Creating account..."
            className="mt-2"
          >
            Register Account
          </Button>

          <div className="flex items-center gap-3 py-1">
            <div className="h-px flex-1 bg-border" />
            <span className="text-caption text-text-tertiary">or</span>
            <div className="h-px flex-1 bg-border" />
          </div>

          <GoogleSignInButton
            redirectPath={redirectPath}
            onError={(message) => setError(message)}
          />
          <ActivityNotice />
        </form>
      </CardContent>
    </Card>
  );
}

export default function RegisterPage() {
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
          <div className="flex min-h-[801px] items-center justify-center md:min-h-[817px]">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        }
      >
        <RegisterForm />
      </Suspense>

      {/* Footer Link */}
      <p className="text-center text-body text-text-secondary mt-6">
        Already have an account?{' '}
        <Link
          href="/login"
          className="font-semibold text-primary hover:underline transition-colors"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
