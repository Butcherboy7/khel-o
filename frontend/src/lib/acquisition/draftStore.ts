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
  const [lastSavedAt, setLast] = useState<number | null>(null);
  const version = useRef(initial.version);
  const pending = useRef<Draft>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(false);
  const cb = useRef(onSaved);
  cb.current = onSaved;

  const flush = useCallback(async () => {
    if (inflight.current || !Object.keys(pending.current).length) return;
    const patch = pending.current;
    pending.current = {};
    inflight.current = true;
    setState('saving');
    try {
      const r = await patchDraft(cafeId, version.current, patch);
      version.current = r.draftVersion;
      cb.current(r);
      setState(Object.keys(pending.current).length ? 'dirty' : 'saved');
      setLast(Date.now());
      if (!Object.keys(pending.current).length) { try { localStorage.removeItem(K(cafeId)); } catch { /* private mode */ } }
    } catch (e) {
      pending.current = { ...patch, ...pending.current };
      const err = e as ApiError;
      if (err?.status === 409) {
        const detail = (err.details as { draftVersion?: number; draft?: Draft }[] | undefined)?.[0];
        if (detail?.draftVersion !== undefined) {
          version.current = detail.draftVersion;
          if (detail.draft) setDraft({ ...detail.draft, ...pending.current });
          setState('conflict');
          inflight.current = false;
          void flush();
          return;
        }
      }
      setState(!navigator.onLine || err?.status === undefined || err?.status === 0 ? 'offline' : 'error');
    } finally {
      inflight.current = false;
    }
    if (Object.keys(pending.current).length && state !== 'offline') timer.current = setTimeout(() => void flush(), 400);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cafeId]);

  const update = useCallback((patch: Draft) => {
    if (!enabled) return;
    setDraft((d) => ({ ...d, ...patch }));
    pending.current = { ...pending.current, ...patch };
    try { localStorage.setItem(K(cafeId), JSON.stringify({ pending: pending.current, at: Date.now() })); } catch { /* private mode */ }
    setState('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 800);
  }, [cafeId, enabled, flush]);

  // Recover edits that never reached the server.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(K(cafeId));
      if (!raw || !enabled) return;
      const { pending: p } = JSON.parse(raw) as { pending: Draft };
      if (p && Object.keys(p).length) { setDraft((d) => ({ ...d, ...p })); pending.current = p; setState('dirty'); timer.current = setTimeout(() => void flush(), 500); }
    } catch { /* ignore */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cafeId]);

  // Retry when the connection comes back; warn if leaving with unsaved work.
  useEffect(() => {
    const online = () => { if (Object.keys(pending.current).length) void flush(); };
    const leave = (e: BeforeUnloadEvent) => { if (Object.keys(pending.current).length) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('online', online);
    window.addEventListener('beforeunload', leave);
    return () => { window.removeEventListener('online', online); window.removeEventListener('beforeunload', leave); };
  }, [flush]);

  const saveNow = useCallback(async () => { if (timer.current) clearTimeout(timer.current); await flush(); }, [flush]);
  const reset = useCallback((d: Draft, v: number) => { setDraft(d); version.current = v; pending.current = {}; setState('idle'); }, []);
  return { draft, update, state, lastSavedAt, saveNow, reset, version };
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
