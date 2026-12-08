'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, FileText, Send } from 'lucide-react';
import { Input, Textarea } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useBotGuard } from '@/components/auth/BotGuard';
import { applyForRole, googleDetails, reportApplyActivity, type Level } from '@/lib/api/careers';
import { GoogleReauthButton } from '@/components/auth/GoogleReauthButton';
import { useAnalyticsStore } from '@/store/analyticsStore';
import { CAREERS_EMAIL } from '@/lib/careers';

const MAX_BYTES = 3 * 1024 * 1024;

const LEVELS: { value: Level; label: string }[] = [
  { value: 'native', label: 'Native / mother tongue' },
  { value: 'fluent', label: 'Fluent, fully conversational' },
  { value: 'basic', label: 'Basic' },
];

const selectCls =
  'w-full rounded-xl border border-border bg-card font-body text-body text-text-primary h-input px-4 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary';

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });
}

/** One id per browser, so the founder gets one ping per person per day, not one per page load. */
function visitorId(): string {
  try {
    const k = 'khelo-apply-visitor';
    const v = localStorage.getItem(k);
    if (v) return v;
    const n = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 36);
    localStorage.setItem(k, n);
    return n;
  } catch { return `t-${Date.now()}`; }
}

/** Where they first came from this visit: a reload or a hop to /careers and back must not turn LinkedIn into "direct". */
function firstRef(now: string): string {
  try {
    const k = 'khelo-apply-ref';
    const was = sessionStorage.getItem(k);
    if (was && now === 'direct') return was;
    if (now !== 'direct') sessionStorage.setItem(k, now);
  } catch { /* private mode */ }
  return now;
}

export function ApplyForm({ roleSlug, roleTitle }: { roleSlug: string; roleTitle: string }) {
  const { guardFields, trap } = useBotGuard();
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ name: '', email: '', phone: '', city: '', linkedin: '', why: '' });
  const [english, setEnglish] = useState<Level>('fluent');
  const [hindi, setHindi] = useState<Level>('fluent');
  const [telugu, setTelugu] = useState(false);
  const [prior, setPrior] = useState<'' | 'yes' | 'no'>('');
  const [step, setStep] = useState<'details' | 'resume'>('details');
  const [google, setGoogle] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  // Founder alerts: opened the role, started typing, or left half-way (see reportApplyActivity).
  const live = useRef({ f, file: null as File | null, started: false, sent: false, left: false, picking: false });
  live.current.f = f; live.current.file = file; live.current.sent = state === 'sent';
  const base = useRef<{ visitor: string; ref?: string; device: 'mobile' | 'desktop'; internal: boolean; referrer?: string; campaign?: string; tz?: string; lang?: string } | null>(null);
  useEffect(() => {
    const r = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : '';
    const src = new URLSearchParams(window.location.search).get('utm_source') || new URLSearchParams(window.location.search).get('src');
    base.current = {
      visitor: visitorId(),
      ref: firstRef((src || (r && r !== window.location.hostname ? r : 'direct')).slice(0, 80)),
      device: window.matchMedia('(max-width: 768px)').matches ? 'mobile' : 'desktop',
      internal: !!useAnalyticsStore.getState().internal,
      referrer: document.referrer ? document.referrer.replace(/^https?:\/\/(www\.)?/, '').slice(0, 200) : undefined,
      campaign: new URLSearchParams(window.location.search).get('utm_campaign')?.slice(0, 80) || undefined,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone?.slice(0, 60),
      lang: navigator.language?.slice(0, 20),
    };
    reportApplyActivity({ roleSlug, stage: 'opened', ...base.current });
    const leave = () => {
      const l = live.current;
      if (!l.started || l.sent || l.left || l.picking || !base.current) return;
      const filled = [...Object.entries(l.f).filter(([, v]) => v.trim()).map(([k]) => k), ...(l.file ? ['resume'] : [])];
      if (!filled.length) return;
      l.left = true;
      const email = /\S+@\S+\.\S+/.test(l.f.email) ? l.f.email.trim() : undefined;
      const phone = l.f.phone.replace(/\D/g, '').length >= 10 ? l.f.phone.trim() : undefined;
      reportApplyActivity({ roleSlug, stage: 'left', ...base.current, name: l.f.name.trim() || undefined, email, phone, filled });
    };
    const onHide = () => { if (document.visibilityState === 'hidden') leave(); };
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', onHide);
    return () => { window.removeEventListener('pagehide', leave); document.removeEventListener('visibilitychange', onHide); };
  }, [roleSlug]);
  const onStart = () => {
    const l = live.current;
    if (l.started || !base.current) return;
    l.started = true;
    reportApplyActivity({ roleSlug, stage: 'started', ...base.current });
  };
  // Once a valid email or phone is typed, remember who this is, so the founder sees a name and not "someone".
  const sentId = useRef('');
  const onDetails = () => {
    const b = base.current; if (!b) return;
    const { f: v } = live.current;
    const email = /\S+@\S+\.\S+/.test(v.email) ? v.email.trim() : undefined;
    const phone = v.phone.replace(/\D/g, '').length >= 10 ? v.phone.trim() : undefined;
    const key = `${v.name.trim()}|${email}|${phone}`;
    if ((!email && !phone) || key === sentId.current) return;
    sentId.current = key;
    reportApplyActivity({ roleSlug, stage: 'details', ...b, name: v.name.trim() || undefined, email, phone });
  };
  // Coming back to the tab means they did not leave after all: a later leave may report again.
  useEffect(() => { const back = () => { if (document.visibilityState === 'visible') { live.current.left = false; live.current.picking = false; } }; document.addEventListener('visibilitychange', back); return () => document.removeEventListener('visibilitychange', back); }, []);

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  function pick(picked: File | null) {
    setError('');
    if (!picked) return setFile(null);
    if (picked.type !== 'application/pdf' && !picked.name.toLowerCase().endsWith('.pdf')) {
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      return setError('Please upload your résumé as a PDF.');
    }
    if (picked.size > MAX_BYTES) {
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      return setError('That PDF is larger than 3 MB. Please upload a smaller file.');
    }
    setFile(picked);
  }

  async function onGoogle(idToken: string) {
    setError('');
    try {
      const g = await googleDetails({ idToken, roleSlug, visitor: base.current?.visitor ?? 'unknown-visitor' });
      setF((p) => ({ ...p, name: g.name || p.name, email: g.email }));
      setGoogle(true);
    } catch (err) {
      setError((err as Error)?.message || 'Google sign-in did not work. Please type your details instead.');
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step === 'details') {
      if (!prior) return setError('Please tell us whether you have done a similar internship before.');
      setError('');
      const b = base.current;
      if (b) {
        reportApplyActivity({
          roleSlug, stage: 'lead', ...b, name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim(), city: f.city.trim(),
          linkedin: f.linkedin.trim() || undefined, priorExperience: prior === 'yes', english, hindi, telugu,
        });
      }
      setStep('resume');
      return;
    }
    if (!file) return setError('Please attach your résumé as a PDF.');
    setError('');
    setState('sending');
    try {
      await applyForRole({
        roleSlug,
        name: f.name,
        email: f.email,
        phone: f.phone,
        city: f.city,
        englishLevel: english,
        hindiLevel: hindi,
        knowsTelugu: telugu,
        linkedinUrl: f.linkedin || undefined,
        why: f.why,
        resumeName: file.name,
        resumeBase64: await toBase64(file),
        source: new URLSearchParams(window.location.search).get('src') ?? undefined,
        visitor: base.current?.visitor,
        priorExperience: prior === 'yes',
        ...(await guardFields()),
      });
      setState('sent');
    } catch (err) {
      setState('idle');
      setError((err as Error)?.message || 'Something went wrong. Please try again.');
    }
  }

  if (state === 'sent') {
    return (
      <div role="status" className="rounded-2xl border border-border bg-card p-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-success" aria-hidden />
        <p className="mt-3 font-heading text-h3 font-bold text-text-primary">Application received</p>
        <p className="mt-1 text-body text-text-secondary">
          Thanks for applying for {roleTitle}. You are through to the next step.
        </p>
        <p className="mt-4 rounded-xl bg-primary/10 px-4 py-3 text-body font-semibold text-text-primary">
          Keep an eye on your email. In about an hour we will send you the guide and a short video task. If you do not see it, look in Spam or Promotions.
        </p>
        <a href="/careers/KHELO-intern-guide.pdf" target="_blank" rel="noopener" className="mt-4 inline-block text-body font-semibold text-primary underline">
          Open the intern guide (PDF)
        </a>
      </div>
    );
  }

  return (
    <form onSubmit={submit} onInput={onStart} onBlur={onDetails} className="relative flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
      {trap}
      {step === 'details' && (<>
      <div className="flex flex-col gap-2">
        {google ? (
          <p role="status" className="rounded-xl bg-success/10 px-4 py-3 text-body font-semibold text-success">Verified with Google: {f.email}</p>
        ) : (
          <>
            <GoogleReauthButton onToken={onGoogle} />
            <p className="text-center text-caption text-text-secondary">
              Optional. We use your Google email only so we can reach you if you are shortlisted. Or just type your details below.
            </p>
          </>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input label="Full name" required value={f.name} onChange={set('name')} maxLength={120} autoComplete="name" />
        <Input label="Email" type="email" required value={f.email} onChange={set('email')} autoComplete="email" readOnly={google} />
        <Input label="Phone (WhatsApp)" type="tel" inputMode="tel" required value={f.phone} onChange={set('phone')} maxLength={20} autoComplete="tel" />
        <Input label="City" required value={f.city} onChange={set('city')} maxLength={80} autoComplete="address-level2" />
      </div>

      <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-h4 text-text-primary">Your languages</legend>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="lvl-en" className="text-caption font-semibold text-text-secondary">English</label>
          <select id="lvl-en" className={selectCls} value={english} onChange={(e) => setEnglish(e.target.value as Level)}>
            {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="lvl-hi" className="text-caption font-semibold text-text-secondary">Hindi</label>
          <select id="lvl-hi" className={selectCls} value={hindi} onChange={(e) => setHindi(e.target.value as Level)}>
            {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
        </div>
        <label className="flex min-h-[44px] items-center gap-3 text-body text-text-primary sm:col-span-2">
          <input type="checkbox" className="h-5 w-5 accent-primary" checked={telugu} onChange={(e) => setTelugu(e.target.checked)} />
          I also speak Telugu (a plus)
        </label>
        <p className="text-caption text-text-secondary sm:col-span-2">
          English and Hindi both need to be natural and conversational. Be honest: we will check on a call.
        </p>
      </fieldset>

      </>)}
      {step === 'details' ? (
        <>
      <Input label="LinkedIn profile (optional)" value={f.linkedin} onChange={set('linkedin')} maxLength={300} placeholder="linkedin.com/in/your-name" hint="Optional, but a LinkedIn profile helps us get to know you before we call." />

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-h4 text-text-primary">Have you done a similar internship before?</legend>
        <p className="text-caption text-text-secondary">Calling, sales, outreach, lead generation or customer support. A quick yes or no is fine.</p>
        <div className="flex gap-3">
          {([['yes', 'Yes'], ['no', 'No']] as const).map(([v, l]) => (
            <label key={v} className={`flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-xl border px-4 font-semibold ${prior === v ? 'border-primary bg-primary/10 text-primary' : 'border-border text-text-primary'}`}>
              <input type="radio" name="prior" value={v} checked={prior === v} onChange={() => setPrior(v)} className="sr-only" />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
          {error && <p role="alert" className="rounded-xl bg-error/10 px-4 py-3 text-body font-semibold text-error">{error}</p>}
          <Button type="submit" size="lg" className="gap-2">Continue</Button>
          <p className="text-caption text-text-secondary">
            Next: tell us why you fit and upload your résumé. We will use your email and phone to reach you if you are shortlisted, and for nothing else.
          </p>
        </>
      ) : (<>
      <p className="rounded-xl bg-surface px-4 py-3 text-body text-text-secondary">
        Applying as <b className="text-text-primary">{f.name}</b> ({f.email}).{' '}
        <button type="button" onClick={() => setStep('details')} className="font-semibold text-primary hover:underline">Change details</button>
      </p>
      <Textarea
        label="Why are you a good fit?"
        required
        minLength={20}
        maxLength={2000}
        value={f.why}
        onChange={set('why')}
        rows={5}
        placeholder="Tell us about any calling, sales or customer-facing experience, and why gaming cafés interest you."
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor="resume" className="text-h4 text-text-primary">Résumé (PDF, up to 3 MB)</label>
        <input
          id="resume"
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf"
          required
          onClick={() => { live.current.picking = true; onStart(); }}
          onChange={(e) => { live.current.picking = false; pick(e.target.files?.[0] ?? null); }}
          className="block w-full rounded-xl border border-dashed border-border bg-surface p-3 text-body file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-4 file:py-2 file:font-semibold file:text-white"
        />
        {file && (
          <p className="inline-flex items-center gap-1.5 text-caption text-text-secondary">
            <FileText className="h-4 w-4" aria-hidden /> {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
          </p>
        )}
      </div>

      {error && <p role="alert" className="rounded-xl bg-error/10 px-4 py-3 text-body font-semibold text-error">{error}</p>}

      <Button type="submit" size="lg" disabled={state === 'sending'} className="gap-2">
        <Send className="h-4 w-4" aria-hidden /> {state === 'sending' ? 'Sending...' : 'Submit application'}
      </Button>
      <p className="text-caption text-text-secondary">
        If you stop half-way, we may message you on the number or email you typed to help you finish. Having trouble uploading? Email your résumé to{' '}
        <a href={`mailto:${CAREERS_EMAIL}?subject=${encodeURIComponent(roleTitle)}`} className="font-semibold text-primary hover:underline">{CAREERS_EMAIL}</a>.
      </p>
      </>)}
    </form>
  );
}
