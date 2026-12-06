'use client';

import { useEffect, useId, useState } from 'react';
import { Check } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { amIInterested, countMeIn } from '@/lib/api/tournamentInterest';
import { trackAction } from '@/lib/api/analyticsEvents';
import { getPublicEnv } from '@/lib/runtimeEnv';
import { cn } from '@/lib/cn';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** One input that takes an email or a WhatsApp number. Returns what it is, or an error line. */
function readContact(raw: string): { email?: string; phone?: string } | { error: string } {
  const v = raw.trim();
  if (!v) return { error: 'Add an email or a WhatsApp number.' };
  if (v.includes('@')) return EMAIL_RE.test(v) ? { email: v } : { error: 'That email does not look right.' };
  const digits = v.replace(/[^\d+]/g, '');
  return /^\+?\d{10,15}$/.test(digits) ? { phone: digits } : { error: 'That does not look like an email or a 10-digit number.' };
}

/**
 * "Want in on the next tournament?" Logged in: one tap, we already have their details.
 * Logged out: an email or a WhatsApp number (one is enough), or Google.
 */
export function NextTournamentBlock({ game = 'valorant', source, tone = 'dark', className }: { game?: string; source: string; tone?: 'dark' | 'light'; className?: string }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [mounted, setMounted] = useState(false);
  const [inList, setInList] = useState(false);
  const [busy, setBusy] = useState(false);
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const fieldId = useId();
  const errId = `${fieldId}-err`;
  const googleEnabled = Boolean(getPublicEnv('NEXT_PUBLIC_GOOGLE_CLIENT_ID'));

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!isAuthenticated) return;
    amIInterested(game).then((r) => setInList(r.in)).catch(() => undefined);
  }, [isAuthenticated, game]);

  const dark = tone === 'dark';

  async function submit(body: { email?: string; phone?: string }) {
    setBusy(true);
    setError('');
    try {
      await countMeIn({ game, source, ...body });
      setInList(true);
      trackAction('next_tournament_interest', { game, source, signedIn: isAuthenticated });
    } catch (e) {
      setError((e as { message?: string })?.message || 'Could not save that. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const r = readContact(contact);
    if ('error' in r) {
      setError(r.error);
      return;
    }
    void submit(r);
  }

  return (
    <section
      aria-label="Next tournament"
      className={cn('flex flex-col gap-3 rounded-2xl p-4', dark ? 'bg-white/[0.06] text-[#F4F1EC] ring-1 ring-white/10' : 'border border-border bg-card text-text-primary shadow-card', className)}
    >
      <div>
        <h2 className="font-heading text-h2 font-bold leading-tight">Want in on the next tournament?</h2>
        <p className={cn('mt-1 text-body', dark ? 'text-white/70' : 'text-text-secondary')}>We will message you first. No spam.</p>
      </div>

      {inList ? (
        <p role="status" className="inline-flex min-h-[44px] items-center gap-2 text-body-emphasis font-bold text-success">
          <Check className="h-5 w-5" aria-hidden /> You&apos;re on the list
        </p>
      ) : mounted && isAuthenticated ? (
        <>
          <button type="button" disabled={busy} onClick={() => void submit({})} className="btn-depth min-h-[48px] rounded-xl bg-primary px-5 font-bold text-white disabled:opacity-60">
            {busy ? 'Adding you…' : 'Count me in'}
          </button>
          {error && <p role="alert" className="text-caption font-semibold text-[#FF8A80]">{error}</p>}
        </>
      ) : (
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-2">
          {mounted && googleEnabled && (
            <div className="flex flex-col gap-2">
              <GoogleSignInButton onSuccess={() => void submit({})} onError={setError} />
              <p className={cn('text-center text-caption', dark ? 'text-white/50' : 'text-text-secondary')}>or</p>
            </div>
          )}
          <label htmlFor={fieldId} className="sr-only">Email or WhatsApp number</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id={fieldId}
              value={contact}
              onChange={(e) => { setContact(e.target.value); if (error) setError(''); }}
              inputMode="email"
              autoComplete="email"
              placeholder="Email or WhatsApp number"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? errId : undefined}
              className="min-h-[48px] min-w-0 flex-1 rounded-xl border border-border bg-white px-3 text-body text-text-primary placeholder:text-text-secondary/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            />
            <button type="submit" disabled={busy} className="btn-depth min-h-[48px] rounded-xl bg-primary px-5 font-bold text-white disabled:opacity-60">
              {busy ? 'Adding you…' : 'Count me in'}
            </button>
          </div>
          {error && <p id={errId} role="alert" className="text-caption font-semibold text-[#FF8A80]">{error}</p>}
        </form>
      )}
    </section>
  );
}
