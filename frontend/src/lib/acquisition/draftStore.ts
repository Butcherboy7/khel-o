'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api/errors';
import { patchDraft, type Draft, type Listing, type Readiness, type Stage } from '@/lib/api/acquisition';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'offline' | 'conflict' | 'error';
const K = (id: string) => `acq-draft-${id}`;

/**
 * Autosaving draft. Edits go to the screen at once, are saved to the server ~800ms after the last change, and a copy sits in the
 * browser so a dropped connection or closed tab loses nothing. A 409 means someone else saved first: we take their version and
 * re-apply what this person was typing on top of it.
 */
export function useDraft(cafeId: string, initial: { draft: Draft; version: number }, onSaved: (r: { readiness: Readiness; stage: Stage; stageLabel: string; reviewState: string }) => void, enabled: boolean) {
  const [draft, setDraft] = useState<Draft>(initial.draft);
  const [state, setState] = useState<SaveState>('idle');
  const [errorText, setErrorText] = useState('');
  const [lastSavedAt, setLast] = useState<number | null>(null);
  const version = useRef(initial.version);
  const pending = useRef<Draft>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(false);
  const backoff = useRef(0);
  const cb = useRef(onSaved);
  cb.current = onSaved;

  const schedule = (ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), ms);
  };

  const flush = useCallback(async (): Promise<boolean> => {
    if (inflight.current) return false;
    if (!Object.keys(pending.current).length) return true;
    const patch = pending.current;
    pending.current = {};
    inflight.current = true;
    setState('saving');
    try {
      const r = await patchDraft(cafeId, version.current, patch);
      version.current = r.draftVersion;
      backoff.current = 0;
      setErrorText('');
      cb.current(r);
      setLast(Date.now());
      inflight.current = false;
      if (Object.keys(pending.current).length) { setState('dirty'); schedule(300); return false; }
      setState('saved');
      try { localStorage.removeItem(K(cafeId)); } catch { /* private mode */ }
      return true;
    } catch (e) {
      inflight.current = false;
      pending.current = { ...patch, ...pending.current };
      const err = e as ApiError;
      if (err?.status === 409) {
        const detail = (err.details as { draftVersion?: number; draft?: Draft }[] | undefined)?.[0];
        if (detail?.draftVersion !== undefined) {
          version.current = detail.draftVersion;
          if (detail.draft) setDraft({ ...detail.draft, ...pending.current });
          setState('conflict');
          return flush();
        }
      }
      const status = err?.status ?? 0;
      if (status >= 400 && status < 500) {
        // The server refused what was typed (e.g. a bad Instagram handle). Retrying won't help: say what's wrong
        // and wait for the next edit, which re-sends everything still pending.
        setErrorText(err.message || 'Something in this form needs fixing.');
        setState('error');
        return false;
      }
      // Network or server trouble: keep the edits on this phone and retry, slower each time (max 30s).
      backoff.current = Math.min(30_000, backoff.current ? backoff.current * 2 : 2_000);
      setState(!navigator.onLine || !status ? 'offline' : 'error');
      setErrorText(!navigator.onLine || !status ? '' : 'Couldn’t save. Retrying…');
      schedule(backoff.current);
      return false;
    }
  }, [cafeId]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  const update = useCallback((patch: Draft) => {
    if (!enabled) return;
    setDraft((d) => ({ ...d, ...patch }));
    pending.current = { ...pending.current, ...patch };
    try { localStorage.setItem(K(cafeId), JSON.stringify({ pending: pending.current, at: Date.now() })); } catch { /* private mode */ }
    setState('dirty');
    backoff.current = 0;
    schedule(800);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cafeId, enabled]);

  // Recover edits that never reached the server.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(K(cafeId));
      if (!raw || !enabled) return;
      const { pending: p } = JSON.parse(raw) as { pending: Draft };
      if (p && Object.keys(p).length) { setDraft((d) => ({ ...d, ...p })); pending.current = p; setState('dirty'); schedule(500); }
    } catch { /* ignore */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cafeId]);

  // Retry when the connection comes back; warn if leaving with unsaved work; stop timers on leave.
  useEffect(() => {
    const online = () => { if (Object.keys(pending.current).length) { backoff.current = 0; void flushRef.current(); } };
    const leave = (e: BeforeUnloadEvent) => { if (Object.keys(pending.current).length) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('online', online);
    window.addEventListener('beforeunload', leave);
    return () => { window.removeEventListener('online', online); window.removeEventListener('beforeunload', leave); };
  }, []);
  useEffect(() => () => {
    // Leaving the café inside the app: send what is pending now rather than dropping the timer.
    if (timer.current) clearTimeout(timer.current);
    if (Object.keys(pending.current).length) void flushRef.current();
  }, []);

  /** Save now. Resolves true only when everything typed so far is on the server. */
  const saveNow = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    for (let i = 0; i < 20 && inflight.current; i++) await new Promise((r) => setTimeout(r, 150));
    return flush();
  }, [flush]);
  const reset = useCallback((d: Draft, v: number) => { setDraft(d); version.current = v; pending.current = {}; setState('idle'); }, []);
  return { draft, update, state, errorText, lastSavedAt, saveNow, reset, version };
}

export function mergeListing(live: Omit<Listing, 'pricingExtras' | 'ownerConfirmed'>, d: Draft): Listing {
  return {
    profile: { ...live.profile, ...(d.profile ?? {}) },
    setups: d.setups ?? live.setups,
    activities: d.activities ?? live.activities,
    photos: d.photos ?? live.photos,
    pricingExtras: d.pricingExtras ?? {},
    ownerConfirmed: d.ownerConfirmed ?? {},
  };
}
