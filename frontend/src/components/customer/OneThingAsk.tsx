'use client';

import { useEffect, useState } from 'react';
import { Send, X } from 'lucide-react';
import { apiClient, call } from '@/lib/api/client';
import { trackAction } from '@/lib/api/analyticsEvents';
import { useAuthStore } from '@/store/authStore';

const KEY = 'khelo_one_thing_asked';

/**
 * One optional question after a paid booking: "What's one thing you'd love to see on KHEL-O?".
 * Asked once per phone (sent or closed), never inside checkout, no guilt line. Answers land in
 * Admin → Community → Ideas.
 */
export function OneThingAsk({ where }: { where: string }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [show, setShow] = useState(false);
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  useEffect(() => {
    try {
      setShow(!localStorage.getItem(KEY));
    } catch {
      setShow(false);
    }
  }, []);

  const remember = () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* private mode: it may ask again next time, that's fine */
    }
  };

  if (!isAuthenticated || !show) return null;

  if (state === 'sent') {
    return (
      <p role="status" className="w-full rounded-2xl bg-success/10 px-4 py-3 text-left text-caption font-semibold text-success-dark">
        Got it, thank you. We read every one of these.
      </p>
    );
  }

  const send = async () => {
    const t = text.trim();
    if (t.length < 3 || state === 'sending') return;
    setState('sending');
    try {
      await call(() => apiClient.post('/api/v1/feedback', { text: t, source: where }));
      remember();
      trackAction('one_thing_sent', { where, chars: t.length });
      setState('sent');
    } catch {
      setState('error');
    }
  };

  return (
    <section aria-labelledby="one-thing" className="relative w-full rounded-2xl border border-border bg-card p-4 text-left">
      <button
        type="button"
        onClick={() => { remember(); setShow(false); trackAction('one_thing_closed', { where }); }}
        aria-label="Not now"
        className="absolute right-1.5 top-1.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary hover:bg-surface"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
      <h2 id="one-thing" className="pr-10 font-heading text-body-emphasis font-bold text-text-primary">
        What&apos;s one thing you&apos;d love to see on KHEL-O?
      </h2>
      <p className="mt-0.5 pr-8 text-caption text-text-secondary">A café, a game, a feature. One line is plenty.</p>
      <form
        className="mt-3 flex items-center gap-2"
        onSubmit={(e) => { e.preventDefault(); void send(); }}
      >
        <label htmlFor="one-thing-input" className="sr-only">Your idea</label>
        <input
          id="one-thing-input"
          value={text}
          onChange={(e) => { setText(e.target.value); if (state === 'error') setState('idle'); }}
          maxLength={300}
          enterKeyHint="send"
          autoComplete="off"
          placeholder="e.g. more PS5 cafés in Kukatpally"
          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 text-[16px] text-text-primary placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-primary/40"
        />
        <button
          type="submit"
          disabled={text.trim().length < 3 || state === 'sending'}
          className="btn-depth inline-flex min-h-[44px] flex-none items-center gap-1.5 rounded-xl bg-primary px-4 text-caption font-bold text-white disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden /> {state === 'sending' ? 'Sending' : 'Send'}
        </button>
      </form>
      {state === 'error' && <p role="alert" className="mt-2 text-caption text-error">That didn&apos;t send. Try once more?</p>}
    </section>
  );
}
