'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, Loader2, ShieldCheck } from 'lucide-react';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { useAuthStore } from '@/store/authStore';
import { CITIES_BY_STATE } from '@/constants/cities';
import { hereForLogin } from '@/lib/returnTo';
import { applyAsOwner, getMyApplication, type MyApplication } from '@/lib/api/ownerForm';

const field = 'min-h-[48px] w-full rounded-xl border border-border bg-card px-3 text-body text-text-primary placeholder:text-text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const label = 'text-caption font-semibold text-text-primary';

/** "I own a café": three quick answers, then the same short details form interns send, with your own sign-in locking it in. */
export default function ListYourCafePage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const [signInError, setSignInError] = useState('');
  const [cafeName, setCafeName] = useState('');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mine, setMine] = useState<MyApplication | null | undefined>(undefined);
  const cities = useMemo(() => Object.values(CITIES_BY_STATE).flat().filter((c, i, a) => a.indexOf(c) === i).sort(), []);
  const isStaff = user?.role === 'admin' || user?.role === 'cafe_owner' || user?.role === 'staff';

  useEffect(() => {
    if (!user) { setMine(undefined); return; }
    getMyApplication().then(setMine).catch(() => setMine(null));
  }, [user]);

  async function start() {
    setError('');
    if (cafeName.trim().length < 2) return setError('Add your café name.');
    if (!city) return setError('Pick your city.');
    setBusy(true);
    try {
      const r = await applyAsOwner({ cafeName: cafeName.trim(), city, area: area.trim() || undefined });
      router.push(r.url);
    } catch (e) {
      setError((e as { message?: string })?.message || 'Could not start. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <CustomerShell>
      <main className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 pb-28 pt-6 md:pb-12">
        <header className="flex flex-col gap-2">
          <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-primary">For café owners</p>
          <h1 className="font-heading text-[28px] font-bold leading-tight text-text-primary md:text-[34px]">Get your café on KHEL-O</h1>
          <p className="text-body text-text-secondary">Free to list. Gamers near you find your café, see your free slots, book and pay online. A few short screens, mostly taps, about five minutes. We check it, and you get your café login once you’re approved.</p>
          <p className="flex items-center gap-1.5 text-caption font-semibold text-text-secondary"><ShieldCheck className="h-4 w-4 text-success" aria-hidden /> We ask for your payment details later, never now.</p>
        </header>

        {!user ? (
          <section aria-label="Sign in" className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-5 text-center">
            <h2 className="font-heading text-h3 font-bold text-text-primary">First, sign in</h2>
            <p className="text-body text-text-secondary">It locks your application to you, so we can message you here when it’s approved.</p>
            <GoogleSignInButton onSuccess={() => setSignInError('')} onError={setSignInError} inAppKeeps="Come back to this page after." />
            {signInError && <p role="alert" className="text-caption text-error">{signInError}</p>}
            <Link href={`/login?redirect=${encodeURIComponent(hereForLogin())}`} className="min-h-[44px] content-center text-caption font-semibold text-text-secondary underline">Use email instead</Link>
          </section>
        ) : isStaff ? (
          <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5">
            <h2 className="font-heading text-h3 font-bold text-text-primary">{user.role === 'admin' ? 'You are signed in as admin' : 'You already have a café account'}</h2>
            <p className="text-body text-text-secondary">{user.role === 'admin' ? 'Open this page in a private window to try it as an owner.' : 'Manage your café from your dashboard.'}</p>
            {user.role !== 'admin' && <Link href="/owner/dashboard" className="inline-flex min-h-[48px] w-fit items-center rounded-xl bg-primary px-5 font-bold text-white">Open dashboard</Link>}
          </section>
        ) : mine === undefined ? (
          <div className="flex justify-center py-10"><Loader2 className="h-7 w-7 animate-spin text-primary" aria-label="Loading" /></div>
        ) : mine ? (
          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
            <p className="text-caption font-semibold text-text-secondary">Your application</p>
            <h2 className="font-heading text-h3 font-bold text-text-primary">{mine.cafeName}</h2>
            <p className="text-body text-text-primary">{mine.label}{mine.fixCount > 0 ? ` · ${mine.fixCount} to fix` : ''}</p>
            {mine.url && <Link href={mine.url} className="inline-flex min-h-[48px] w-full items-center justify-center gap-1 rounded-xl bg-primary px-5 font-bold text-white">{mine.state === 'none' ? 'Continue' : mine.state === 'changes_requested' ? 'Fix it' : 'Open'}<ChevronRight className="h-4 w-4" /></Link>}
            {mine.approved && mine.handedOver && <Link href="/owner/dashboard" className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-border px-5 font-bold text-text-primary">Open my café dashboard</Link>}
          </section>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void start(); }} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4" noValidate>
            <label className="flex flex-col gap-1"><span className={label}>Café name</span><input className={field} value={cafeName} onChange={(e) => setCafeName(e.target.value)} autoComplete="organization" placeholder="e.g. Level Up Arena" /></label>
            <label className="flex flex-col gap-1"><span className={label}>City</span>
              <select className={field} value={city} onChange={(e) => setCity(e.target.value)}><option value="">Pick your city</option>{cities.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
            <label className="flex flex-col gap-1"><span className={label}>Area <span className="font-normal text-text-secondary">(optional)</span></span><input className={field} value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Kukatpally" /></label>
            {error && <p role="alert" className="text-caption font-semibold text-error">{error}</p>}
            <button type="submit" disabled={busy} className="btn-depth inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-body font-bold text-white disabled:opacity-50">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : null} Start <ChevronRight className="h-5 w-5" />
            </button>
          </form>
        )}
      </main>
    </CustomerShell>
  );
}
