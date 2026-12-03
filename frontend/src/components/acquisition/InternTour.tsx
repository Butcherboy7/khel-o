'use client';

import { useEffect, useState } from 'react';
import { useAuthStore } from '@/store/authStore';

const KEY = 'acq-tour-done-v1';
const STEPS = [
  { title: 'Welcome to your desk', body: 'This is where every café you call lives. You never need a spreadsheet: call, tap what happened, and fill in what they tell you.' },
  { title: 'Start with “Next café”', body: 'Today shows the one café to call next. Tap it and we open its workspace.' },
  { title: 'Tap what happened', body: 'After every call, tap one button: No answer, Call back, Spoke to owner… We set the next follow-up for you.' },
  { title: 'The card builds as you type', body: 'Everything you fill in appears on a live preview of the café card gamers will see. The checklist shows exactly what is still missing.' },
  { title: 'Send for review when ready', body: 'When Basic is 100% the Send button turns on. Your founder checks it and publishes. You can try everything on the Practice Café first.' },
];

export function InternTour() {
  const { activeRole } = useAuthStore();
  const [i, setI] = useState<number | null>(null);
  useEffect(() => {
    try { if (activeRole === 'intern' && !localStorage.getItem(KEY)) setI(0); } catch { /* no storage */ }
    const again = () => setI(0);
    window.addEventListener('acq-tour', again);
    return () => window.removeEventListener('acq-tour', again);
  }, [activeRole]);
  if (i === null) return null;
  const s = STEPS[i];
  const done = () => { try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ } setI(null); };
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Quick tour">
      <div className="w-full max-w-sm rounded-2xl bg-card p-5 shadow-xl">
        <p className="text-overline uppercase text-primary">Step {i + 1} of {STEPS.length}</p>
        <h2 className="mt-1 text-h2 text-text-primary">{s.title}</h2>
        <p className="mt-2 text-body text-text-secondary">{s.body}</p>
        <div className="mt-5 flex items-center gap-2">
          <button type="button" onClick={done} className="h-10 rounded-lg px-3 text-caption font-semibold text-text-secondary">Skip</button>
          <div className="flex-1" />
          {i > 0 && <button type="button" onClick={() => setI(i - 1)} className="h-10 rounded-lg border border-border px-4 text-body font-semibold">Back</button>}
          <button type="button" onClick={() => (i === STEPS.length - 1 ? done() : setI(i + 1))} className="btn-depth h-10 rounded-lg bg-primary px-4 text-body font-semibold text-white">{i === STEPS.length - 1 ? 'Got it' : 'Next'}</button>
        </div>
      </div>
    </div>
  );
}
