'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Check, ChevronRight, Clipboard, Loader2, LocateFixed, MapPin, ShieldCheck } from 'lucide-react';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { useAuthStore } from '@/store/authStore';
import { CITIES_BY_STATE } from '@/constants/cities';
import { hereForLogin } from '@/lib/returnTo';
import { applyAsOwner, getMyApplication, locatePlace, type LocatedPlace, type MyApplication } from '@/lib/api/ownerForm';

const ExampleCafe = dynamic(() => import('@/app/details/[token]/OwnerForm').then((m) => m.ExampleCafe), { ssr: false, loading: () => <div className="h-72 rounded-2xl bg-surface" aria-hidden /> });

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
  const [place, setPlace] = useState<LocatedPlace | null>(null);
  const [typed, setTyped] = useState(false);      // "type it instead": no link, no GPS
  const [link, setLink] = useState('');
  const [finding, setFinding] = useState<'' | 'gps' | 'link'>('');
  const cities = useMemo(() => Object.values(CITIES_BY_STATE).flat().filter((c, i, a) => a.indexOf(c) === i).sort(), []);
  const isStaff = user?.role === 'admin' || user?.role === 'cafe_owner' || user?.role === 'staff';

  // An intern's link carries ?by=…: keep it through the Google sign-in, so the café goes to them.
  // Set after load: the server doesn't know the address, and a link made there would send people Home after login.
  const [loginBack, setLoginBack] = useState('/list-your-cafe');
  useEffect(() => setLoginBack(hereForLogin()), []);
  useEffect(() => {
    const by = new URLSearchParams(window.location.search).get('by');
    try { if (by) sessionStorage.setItem('khelo_cafe_by', by); } catch { /* private window: the café just has no intern yet */ }
  }, []);

  useEffect(() => {
    if (!user) { setMine(undefined); return; }
    getMyApplication().then(setMine).catch(() => setMine(null));
  }, [user]);

  async function find(body: { mapsUrl?: string; lat?: number; lng?: number }, how: 'gps' | 'link') {
    setError(''); setFinding(how);
    try {
      const r = await locatePlace(body);
      setPlace(r);
      if (r.name && !cafeName) setCafeName(r.name);
      if (r.city) setCity(r.city);
      if (r.area) setArea(r.area);
      if (!r.found) setError('We found the spot but not the city. Type your city below.');
    } catch (e) {
      setError((e as { message?: string })?.message || 'Could not read that. Try again, or type it instead.');
    } finally { setFinding(''); }
  }
  function here() {
    if (!navigator.geolocation) { setError('Your phone would not share its location. Paste your Google Maps link instead.'); return; }
    setFinding('gps');
    navigator.geolocation.getCurrentPosition(
      (pos) => void find({ lat: pos.coords.latitude, lng: pos.coords.longitude }, 'gps'),
      () => { setFinding(''); setError('Could not get your location. Turn location on, or paste your Google Maps link.'); },
      { enableHighAccuracy: true, timeout: 15000 });
  }
  async function paste() {
    try { const t = (await navigator.clipboard.readText()).trim(); if (t) { setLink(t); void find({ mapsUrl: t }, 'link'); } } catch { document.getElementById('maps-link')?.focus(); }
  }

  async function start() {
    setError('');
    if (cafeName.trim().length < 2) return setError('Add your café name.');
    if (!city.trim()) return setError('Add your city.');
    setBusy(true);
    let by = new URLSearchParams(window.location.search).get('by') ?? undefined;
    try { by = by ?? sessionStorage.getItem('khelo_cafe_by') ?? undefined; } catch { /* no storage */ }
    try {
      const r = await applyAsOwner({
        cafeName: cafeName.trim(), city: city.trim(), area: area.trim() || undefined, mapsUrl: place?.mapsUrl || undefined,
        pincode: place?.pincode || undefined, address: place?.address || undefined, lat: place?.lat ?? undefined, lng: place?.lng ?? undefined, by,
      });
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
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-primary-dark">For café owners</p>
          <h1 className="font-heading text-[28px] font-bold leading-tight text-text-primary md:text-[34px]">Get your café on <span className="whitespace-nowrap">KHEL-O</span></h1>
          <p className="text-body text-text-secondary">Free to list. Gamers near you find you, book and pay online. 6 short steps, mostly taps, about 5 minutes.</p>
          <p className="flex items-center gap-1.5 text-caption font-semibold text-text-secondary"><ShieldCheck className="h-4 w-4 text-success" aria-hidden /> We ask for your payment details later, never now.</p>
        </header>

        {!user ? (
          <section aria-label="Sign in" className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-5 text-center">
            <h2 className="font-heading text-h3 font-bold text-text-primary">First, sign in</h2>
            <p className="text-body text-text-secondary">It locks your application to you, so we can message you here when it’s approved.</p>
            <GoogleSignInButton onSuccess={() => setSignInError('')} onError={setSignInError} inAppKeeps="Come back to this page after." />
            {signInError && <p role="alert" className="text-caption text-error">{signInError}</p>}
            <Link href={`/login?redirect=${encodeURIComponent(loginBack)}`} className="min-h-[44px] content-center text-caption font-semibold text-text-secondary underline">Use email instead</Link>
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
          !place && !typed ? (
            <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4" aria-label="Where is your café">
              <h2 className="font-heading text-h3 font-bold text-text-primary">Where is your café?</h2>
              <p className="text-caption text-text-secondary">One tap and we fill in the name, area and city for you.</p>
              <button type="button" onClick={here} disabled={!!finding} className="btn-depth inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-body font-bold text-white disabled:opacity-50">
                {finding === 'gps' ? <Loader2 className="h-5 w-5 animate-spin" /> : <LocateFixed className="h-5 w-5" />} I’m at my café now
              </button>
              <p className="text-center text-caption text-text-secondary">or, if you have your Google Maps link</p>
              <div className="flex gap-2">
                <input id="maps-link" aria-label="Google Maps link" inputMode="url" autoCapitalize="off" className={field} placeholder="Paste the link here" value={link} onChange={(e) => setLink(e.target.value)} />
                <button type="button" onClick={() => void paste()} disabled={!!finding} className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-caption font-semibold text-text-primary"><Clipboard className="h-4 w-4" /> Paste</button>
              </div>
              {link.trim() && <button type="button" onClick={() => void find({ mapsUrl: link.trim() }, 'link')} disabled={!!finding} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-primary px-6 text-body font-bold text-primary disabled:opacity-50">{finding === 'link' ? <Loader2 className="h-5 w-5 animate-spin" /> : <MapPin className="h-5 w-5" />} Find my café</button>}
              {error && <p role="alert" className="text-caption font-semibold text-error">{error}</p>}
              <button type="button" onClick={() => { setTyped(true); setError(''); }} className="min-h-11 text-caption font-semibold text-text-secondary underline">I’ll type it instead</button>
            </section>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); void start(); }} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4" noValidate>
              {place?.found && <p className="flex items-center gap-1.5 text-caption font-semibold text-success"><Check className="h-4 w-4" /> Found it. Check the details below.</p>}
              <label className="flex flex-col gap-1"><span className={label}>Café name</span><input className={field} value={cafeName} onChange={(e) => setCafeName(e.target.value)} autoComplete="organization" placeholder="e.g. Level Up Arena" /></label>
              <label className="flex flex-col gap-1"><span className={label}>City</span>
                <input className={field} list="cities" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Start typing your city" autoComplete="off" />
                <datalist id="cities">{cities.map((c) => <option key={c} value={c} />)}</datalist></label>
              <label className="flex flex-col gap-1"><span className={label}>Area <span className="font-normal text-text-secondary">(optional)</span></span><input className={field} value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Kukatpally" /></label>
              {error && <p role="alert" className="text-caption font-semibold text-error">{error}</p>}
              <button type="submit" disabled={busy} className="btn-depth inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-body font-bold text-white disabled:opacity-50">
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : null} Start <ChevronRight className="h-5 w-5" />
              </button>
              <button type="button" onClick={() => { setPlace(null); setTyped(false); setError(''); }} className="min-h-11 text-caption font-semibold text-text-secondary underline">Change location</button>
            </form>
          )
        )}
        {!mine && !isStaff && (
          <section aria-label="Example" className="flex flex-col gap-2">
            <h2 className="font-heading text-h3 font-bold text-text-primary">What you get: a page like this</h2>
            <ExampleCafe />
          </section>
        )}
      </main>
    </CustomerShell>
  );
}
