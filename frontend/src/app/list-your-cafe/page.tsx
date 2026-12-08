'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ImagePlus, Loader2, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { PaymentQrField } from '@/components/owner/PaymentQrField';
import { useAuthStore } from '@/store/authStore';
import { CITIES_BY_STATE } from '@/constants/cities';
import { hereForLogin } from '@/lib/returnTo';
import { saveOnboardingDraft, submitOnboardingApplication } from '@/lib/api/owner';
import { uploadCafePhoto } from '@/lib/api/settings';
import { getMe } from '@/lib/api/auth';

/** What an owner can have, in plain words. Each maps to a setup the booking side already understands. */
const KINDS: { key: string; label: string; platform?: string; model?: string; activity?: string; rate: number }[] = [
  { key: 'pc-4090', label: 'Gaming PC · RTX 4090', platform: 'pc', model: 'RTX 4090', rate: 150 },
  { key: 'pc-4070', label: 'Gaming PC · RTX 4070', platform: 'pc', model: 'RTX 4070', rate: 100 },
  { key: 'pc-3060', label: 'Gaming PC · RTX 3060', platform: 'pc', model: 'RTX 3060', rate: 80 },
  { key: 'pc-budget', label: 'Gaming PC · Budget', platform: 'pc', model: 'Budget', rate: 60 },
  { key: 'ps5-pro', label: 'PlayStation 5 Pro', platform: 'playstation', model: 'PS5 Pro', rate: 160 },
  { key: 'ps5', label: 'PlayStation 5', platform: 'playstation', model: 'PS5', rate: 120 },
  { key: 'ps4', label: 'PlayStation 4', platform: 'playstation', model: 'PS4', rate: 80 },
  { key: 'xbox-x', label: 'Xbox Series X', platform: 'xbox', model: 'Series X', rate: 120 },
  { key: 'xbox-s', label: 'Xbox Series S', platform: 'xbox', model: 'Series S', rate: 90 },
  { key: 'switch', label: 'Nintendo Switch', platform: 'nintendo', model: 'Switch', rate: 80 },
  { key: 'snooker', label: 'Snooker table', activity: 'Snooker', rate: 250 },
  { key: 'pool', label: 'Pool table', activity: 'Pool', rate: 200 },
  { key: 'other', label: 'Something else (type it)', platform: 'other', rate: 100 },
];

interface Row { id: number; kind: string; custom: string; count: string; rate: string }

const field = 'min-h-[48px] w-full rounded-xl border border-border bg-card px-3 text-body text-text-primary placeholder:text-text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const label = 'text-caption font-semibold text-text-primary';

function stateOf(city: string): string {
  return Object.entries(CITIES_BY_STATE).find(([, cities]) => cities.includes(city))?.[0] ?? '';
}

function Block({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 font-heading text-h3 font-bold text-text-primary">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-caption text-white">{n}</span>{title}
      </h2>
      {children}
    </section>
  );
}

export default function ListYourCafePage() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [signInError, setSignInError] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [cafeName, setCafeName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [maps, setMaps] = useState('');
  const [instagram, setInstagram] = useState('');
  const [opens, setOpens] = useState('10:00');
  const [closes, setCloses] = useState('23:00');
  const [rows, setRows] = useState<Row[]>([{ id: 1, kind: 'ps5', custom: '', count: '2', rate: '120' }]);
  const [upi, setUpi] = useState('');
  const [upi2, setUpi2] = useState('');
  const [qr, setQr] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const draftId = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const nextRow = useRef(2);

  const cities = useMemo(() => Object.values(CITIES_BY_STATE).flat().filter((c, i, a) => a.indexOf(c) === i).sort(), []);
  const shownName = name || user?.fullName || '';
  const shownEmail = email || user?.email || '';

  function setRow(id: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => {
      if (r.id !== id) return r;
      const next = { ...r, ...patch };
      if (patch.kind && patch.kind !== r.kind) next.rate = String(KINDS.find((k) => k.key === patch.kind)?.rate ?? 100);
      return next;
    }));
  }

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setError('');
    if (!cafeName.trim()) { setError('Add your café name first, then the photos.'); return; }
    setPhotoBusy(true);
    try {
      if (!draftId.current) {
        const d = await saveOnboardingDraft(1, { name: cafeName.trim(), city, phoneNumber: phone ? `+91${phone}` : undefined });
        draftId.current = d.cafeId ?? null;
      }
      if (!draftId.current) throw new Error('Could not start your listing. Try again.');
      for (const f of Array.from(files).slice(0, 8 - photos.length)) {
        const url = await uploadCafePhoto(draftId.current, f, 'exterior');
        setPhotos((p) => [...p, url]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'A photo did not upload. Try again.');
    } finally {
      setPhotoBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function submit() {
    setError('');
    const digits = phone.replace(/\D/g, '').slice(-10);
    if (shownName.trim().length < 2) return setError('Add your name.');
    if (!/^[6-9]\d{9}$/.test(digits)) return setError('Add the 10-digit mobile number we can WhatsApp.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(shownEmail)) return setError('Add a valid email.');
    if (cafeName.trim().length < 2) return setError('Add your café name.');
    if (address.trim().length < 4) return setError('Add the address.');
    if (!city) return setError('Pick your city.');
    if (!/^\d{6}$/.test(pincode)) return setError('Add the 6-digit pincode.');
    const valid = rows.filter((r) => Number(r.count) > 0 && Number(r.rate) > 0);
    if (!valid.length) return setError('Add at least one thing people can book, with its price per hour.');
    if (valid.some((r) => r.kind === 'other' && !r.custom.trim())) return setError('Type what the "something else" is.');
    if (!/^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/.test(upi.trim())) return setError('Add a valid UPI ID, like name@okhdfcbank.');
    if (upi.trim().toLowerCase() !== upi2.trim().toLowerCase()) return setError('The two UPI IDs do not match.');
    if (!agreed) return setError('Please tick that you agree to the partner terms.');
    setBusy(true);
    try {
      await submitOnboardingApplication({
        name: cafeName.trim(),
        addressLine1: address.trim(),
        city,
        state: stateOf(city),
        pincode,
        googleMapsUrl: maps.trim() || undefined,
        phoneNumber: `+91${digits}`,
        email: shownEmail.trim(),
        openingTime: `${opens}:00`,
        closingTime: `${closes}:00`,
        photos,
        upiVpa: upi.trim(),
        confirmUpiVpa: upi2.trim(),
        paymentQrUrl: qr || undefined,
        socialLinks: instagram.trim() ? { instagram: instagram.trim() } : {},
        totalSeats: valid.reduce((s, r) => s + Number(r.count), 0),
        hardwareTiers: valid.map((r) => {
          const k = KINDS.find((x) => x.key === r.kind)!;
          const seats = Math.min(200, Math.max(1, Math.round(Number(r.count))));
          const base = { hourlyRate: Number(r.rate), totalSeats: seats, appBookableSeats: seats };
          if (k.activity) return { ...base, tierType: 'activity', activityKind: k.activity };
          if (k.platform === 'other') return { ...base, platform: 'other', model: r.custom.trim() };
          return { ...base, platform: k.platform, model: k.model };
        }),
      });
      setDone(true);
      void getMe().then((r) => setUser(r.user)).catch(() => undefined);
      window.scrollTo({ top: 0 });
    } catch (e: unknown) {
      const err = e as { message?: string; details?: { loc?: string[]; msg?: string }[] };
      const first = Array.isArray(err?.details) ? err.details[0] : null;
      setError(first?.msg ? first.msg.replace(/^Value error, /, '') : err?.message || 'Could not send it. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const isStaff = user?.role === 'admin' || user?.role === 'cafe_owner' || user?.role === 'staff';

  return (
    <CustomerShell>
      <main className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 pb-28 pt-6 md:pb-12">
        {done ? (
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card p-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-success/15 text-success"><CheckCircle2 className="h-8 w-8" aria-hidden /></span>
            <h1 className="font-heading text-h2 font-bold text-text-primary">You are in. We have your café.</h1>
            <p className="text-body text-text-secondary">The KHEL-O team checks {cafeName} and goes through it with you on WhatsApp ({`+91 ${phone.replace(/\D/g, '').slice(-10)}`}), usually within a day. Then you go live.</p>
            <Link href="/owner/dashboard" className="inline-flex min-h-[48px] items-center rounded-xl bg-primary px-5 font-bold text-white">Open your café dashboard</Link>
          </div>
        ) : (
          <>
            <header className="flex flex-col gap-2">
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-primary">For café owners</p>
              <h1 className="font-heading text-[28px] font-bold leading-tight text-text-primary md:text-[34px]">Get your café on KHEL-O</h1>
              <p className="text-body text-text-secondary">Free to list. Gamers near you find your café, see your free slots and book and pay online. One short form, about five minutes. We check it and get you live.</p>
              <p className="flex items-center gap-1.5 text-caption font-semibold text-text-secondary"><ShieldCheck className="h-4 w-4 text-success" aria-hidden /> Your UPI details are only seen by the KHEL-O team.</p>
            </header>

            {!user ? (
              <section aria-label="Sign in" className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-5 text-center">
                <h2 className="font-heading text-h3 font-bold text-text-primary">First, sign in</h2>
                <p className="text-body text-text-secondary">It gives you a login to manage your café later, and we get your email for free.</p>
                <GoogleSignInButton onSuccess={() => setSignInError('')} onError={setSignInError} inAppKeeps="Come back to this page after." />
                {signInError && <p role="alert" className="text-caption text-error">{signInError}</p>}
                <Link href={`/login?redirect=${encodeURIComponent(hereForLogin())}`} className="min-h-[44px] content-center text-caption font-semibold text-text-secondary underline">Use email instead</Link>
              </section>
            ) : isStaff ? (
              <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5">
                <h2 className="font-heading text-h3 font-bold text-text-primary">{user.role === 'admin' ? 'You are signed in as admin' : 'You already have a café account'}</h2>
                <p className="text-body text-text-secondary">{user.role === 'admin' ? 'This form turns the account you use into a café owner, so open the link in a private window to try it, or send it to the café owner.' : 'Manage your café from your dashboard.'}</p>
                {user.role !== 'admin' && <Link href="/owner/dashboard" className="inline-flex min-h-[48px] w-fit items-center rounded-xl bg-primary px-5 font-bold text-white">Open dashboard</Link>}
              </section>
            ) : (
              <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="flex flex-col gap-4" noValidate>
                <Block n={1} title="You">
                  <label className="flex flex-col gap-1"><span className={label}>Your name</span><input className={field} value={shownName} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
                  <label className="flex flex-col gap-1"><span className={label}>WhatsApp number</span>
                    <span className="flex items-center gap-2"><span className="rounded-xl border border-border bg-surface px-3 py-3 text-body text-text-secondary">+91</span>
                      <input className={field} inputMode="numeric" maxLength={10} placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} autoComplete="tel-national" /></span></label>
                  <label className="flex flex-col gap-1"><span className={label}>Email</span><input className={field} type="email" value={shownEmail} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
                </Block>

                <Block n={2} title="Your café">
                  <label className="flex flex-col gap-1"><span className={label}>Café name</span><input className={field} value={cafeName} onChange={(e) => setCafeName(e.target.value)} /></label>
                  <label className="flex flex-col gap-1"><span className={label}>Address</span><input className={field} placeholder="Shop number, street, area" value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" /></label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1"><span className={label}>City</span>
                      <select className={field} value={city} onChange={(e) => setCity(e.target.value)}><option value="">Pick a city</option>{cities.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
                    <label className="flex flex-col gap-1"><span className={label}>Pincode</span><input className={field} inputMode="numeric" maxLength={6} value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))} autoComplete="postal-code" /></label>
                  </div>
                  <label className="flex flex-col gap-1"><span className={label}>Google Maps link (optional)</span><input className={field} inputMode="url" placeholder="Paste your café’s Google Maps link" value={maps} onChange={(e) => setMaps(e.target.value)} /></label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1"><span className={label}>Opens</span><input className={field} type="time" value={opens} onChange={(e) => setOpens(e.target.value)} /></label>
                    <label className="flex flex-col gap-1"><span className={label}>Closes</span><input className={field} type="time" value={closes} onChange={(e) => setCloses(e.target.value)} /></label>
                  </div>
                  <label className="flex flex-col gap-1"><span className={label}>Instagram (optional)</span><input className={field} placeholder="@yourcafe" value={instagram} onChange={(e) => setInstagram(e.target.value)} /></label>
                </Block>

                <Block n={3} title="What can people book?">
                  <p className="text-caption text-text-secondary">Add each kind you have, how many, and your price for one hour. You can change all of it later.</p>
                  {rows.map((r) => (
                    <div key={r.id} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
                      <div className="flex items-center gap-2">
                        <select aria-label="Kind" className={field} value={r.kind} onChange={(e) => setRow(r.id, { kind: e.target.value })}>{KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select>
                        {rows.length > 1 && <button type="button" aria-label="Remove this one" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} className="flex h-12 w-12 flex-none items-center justify-center rounded-xl text-text-secondary"><Trash2 className="h-4 w-4" aria-hidden /></button>}
                      </div>
                      {r.kind === 'other' && <input aria-label="What is it" className={field} placeholder="e.g. VR rig, racing sim" value={r.custom} onChange={(e) => setRow(r.id, { custom: e.target.value })} />}
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1"><span className={label}>How many</span><input className={field} inputMode="numeric" value={r.count} onChange={(e) => setRow(r.id, { count: e.target.value.replace(/\D/g, '') })} /></label>
                        <label className="flex flex-col gap-1"><span className={label}>₹ per hour</span><input className={field} inputMode="numeric" value={r.rate} onChange={(e) => setRow(r.id, { rate: e.target.value.replace(/\D/g, '') })} /></label>
                      </div>
                    </div>
                  ))}
                  <button type="button" onClick={() => setRows((rs) => [...rs, { id: nextRow.current++, kind: 'pc-4070', custom: '', count: '1', rate: '100' }])} className="inline-flex min-h-[44px] w-fit items-center gap-1.5 font-bold text-primary"><Plus className="h-4 w-4" aria-hidden /> Add another kind</button>
                </Block>

                <Block n={4} title="Photos">
                  <p className="text-caption text-text-secondary">A few clear photos of the inside and the setups. Cafés with photos get far more bookings. You can add more later.</p>
                  {photos.length > 0 && (
                    <div className="grid grid-cols-4 gap-2">
                      {photos.map((u) => (
                        <div key={u} className="relative aspect-square">
                          {/* eslint-disable-next-line @next/next/no-img-element -- owner-uploaded image */}
                          <img src={u} alt="Your café" className="h-full w-full rounded-lg object-cover" />
                          <button type="button" aria-label="Remove photo" onClick={() => setPhotos((p) => p.filter((x) => x !== u))} className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-text-primary text-white"><X className="h-3.5 w-3.5" aria-hidden /></button>
                        </div>
                      ))}
                    </div>
                  )}
                  <button type="button" disabled={photoBusy || photos.length >= 8} onClick={() => fileInput.current?.click()} className="inline-flex min-h-[48px] w-fit items-center gap-2 rounded-xl border border-border bg-card px-4 font-bold text-text-primary disabled:opacity-50">
                    {photoBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ImagePlus className="h-4 w-4" aria-hidden />} Add photos
                  </button>
                  <input ref={fileInput} type="file" accept="image/*" multiple className="sr-only" onChange={(e) => void addPhotos(e.target.files)} />
                </Block>

                <Block n={5} title="Where we send your money">
                  <p className="text-caption text-text-secondary">After each booking clears, we send your share to this UPI ID. First, we send ₹1 to check it is right.</p>
                  <label className="flex flex-col gap-1"><span className={label}>UPI ID</span><input className={field} autoCapitalize="none" placeholder="name@okhdfcbank" value={upi} onChange={(e) => setUpi(e.target.value)} /></label>
                  <label className="flex flex-col gap-1"><span className={label}>Type the UPI ID again</span><input className={field} autoCapitalize="none" value={upi2} onChange={(e) => setUpi2(e.target.value)} /></label>
                  <PaymentQrField value={qr} onChange={(u) => setQr(u ?? '')} />
                </Block>

                <label className="flex items-start gap-3 text-body text-text-secondary">
                  <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-5 w-5 flex-none" />
                  <span>I agree to the <Link href="/terms" className="font-semibold text-primary underline">terms</Link> and <Link href="/privacy" className="font-semibold text-primary underline">privacy policy</Link>, and that these details are right.</span>
                </label>
                {error && <p role="alert" className="rounded-xl bg-error/10 p-3 text-body font-semibold text-error">{error}</p>}
                <button type="submit" disabled={busy} className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-primary px-5 font-bold text-white disabled:opacity-60">
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Send my café to KHEL-O
                </button>
              </form>
            )}
          </>
        )}
      </main>
    </CustomerShell>
  );
}
