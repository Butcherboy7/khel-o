'use client';

import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import { issueOwnerLogin, setCafeLive } from '@/lib/api/admin';

/** Two steps when a café says yes: make their login, then switch the café live. */
export function OnboardCard({ cafeId, cafeName, onLive }: { cafeId: string; cafeName: string; onLive: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [creds, setCreds] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const login = useMutation({
    mutationFn: () => issueOwnerLogin(cafeId, `Onboarding ${cafeName}`, { email: email.trim() || undefined, password: password || undefined }),
    onSuccess: (r) => { setCreds({ email: r.email, password: r.temporaryPassword }); setError(null); },
    onError: (e) => setError((e as Error).message),
  });
  const live = useMutation({
    mutationFn: () => setCafeLive(cafeId, true),
    onSuccess: onLive,
    onError: (e) => setError((e as Error).message),
  });

  const message = creds
    ? `Hi! Your KHEL-O owner login is ready.\nOpen khel-o.com/login\nEmail: ${creds.email}\nPassword: ${creds.password}\nAdd your setups, prices and photos, then you are live. You can change the email and password in your profile.`
    : '';
  const copy = async () => {
    try { await navigator.clipboard.writeText(message); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ }
  };
  const input = 'mt-1 min-h-[44px] w-full rounded-xl border border-border bg-card px-3 text-body font-normal';
  const lab = 'block text-caption font-semibold text-text-primary';

  return (
    <div className="rounded-2xl border border-border p-3">
      <p className="text-body font-bold text-text-primary">When the café says yes</p>
      <p className="text-caption text-text-secondary">1. Make their login. 2. They add setups, prices and photos. 3. Switch the café live.</p>

      {!creds ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={lab}>Login email (owner&apos;s own, optional)
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@gmail.com" className={input} />
          </label>
          <label className={lab}>Password (empty = we make one)
            <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="min 8 characters" className={input} />
          </label>
          <Button size="sm" isLoading={login.isPending} onClick={() => login.mutate()} className="sm:col-span-2">Create login</Button>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2 rounded-xl bg-surface p-3 text-body">
          <p><span className="text-text-secondary">Email </span><b className="break-all">{creds.email}</b></p>
          <p><span className="text-text-secondary">Password </span><b className="break-all">{creds.password}</b></p>
          <p className="text-caption text-text-secondary">Shown once. Copy the message and send it on WhatsApp.</p>
          <Button size="sm" variant="outline" onClick={copy}>{copied ? <><Check className="mr-1 h-4 w-4" />Copied</> : <><Copy className="mr-1 h-4 w-4" />Copy message</>}</Button>
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
        <div>
          <p className="text-body font-semibold text-text-primary">Go live</p>
          <p className="text-caption text-text-secondary">Players can book. Needs setups with seats.</p>
        </div>
        <Button size="sm" isLoading={live.isPending} onClick={() => live.mutate()}>Switch live</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-caption text-error">{error}</p>}
    </div>
  );
}
