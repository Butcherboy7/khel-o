'use client';

import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { enablePush, resolvePushState, resyncPushSubscription, type PushState } from '@/lib/alerts/subscribe';

const SNOOZE_KEY = 'counter-alerts-snoozed-until';
const THREE_DAYS = 3 * 24 * 60 * 60 * 1000;

/**
 * Sits at the top of the Counter until this phone can receive alerts. Without it, a customer can pay at 2 AM
 * and nobody hears. One big button; "Not now" hides it for 3 days. Gone for good once alerts are on.
 */
export function AlertsPrompt() {
  const [state, setState] = useState<PushState | null>(null);
  const [hidden, setHidden] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let live = true;
    try { setHidden(Number(localStorage.getItem(SNOOZE_KEY) || 0) > Date.now()); } catch { setHidden(false); }
    resolvePushState().then((s) => { if (live) setState(s); }).catch(() => { if (live) setState('unsupported'); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (state === 'granted') resyncPushSubscription().catch(() => {});   // heal a pruned server row
  }, [state]);

  if (hidden || !state || state === 'granted' || state === 'unsupported') return null;

  const snooze = () => { try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + THREE_DAYS)); } catch { /* private window */ } setHidden(true); };
  const turnOn = async () => {
    setBusy(true); setMsg('');
    try {
      const r = await enablePush();
      if (r === 'granted') setState('granted');
      else if (r === 'denied') setState('denied');
      else setMsg('Alerts could not be turned on here. Try again, or ask KHEL-O support.');
    } catch { setMsg('Could not turn on alerts. Please try again.'); } finally { setBusy(false); }
  };

  const text = state === 'denied'
    ? 'Alerts are blocked on this phone. Open the browser or app settings, allow notifications for KHEL-O, then come back.'
    : state === 'needs-install'
      ? 'To get alerts on an iPhone, tap Share, then Add to Home Screen, and open KHEL-O from there.'
      : 'Hear it the moment a customer books or pays, even when this screen is closed.';

  return (
    <div role="region" aria-label="Turn on alerts" className="mt-3 rounded-2xl border border-amber-600/60 bg-amber-100 p-3.5 text-amber-950">
      <p className="flex items-center gap-2 font-display text-base font-bold"><BellRing size={18} aria-hidden />{state === 'default' ? 'Turn on alerts' : 'Alerts are off'}</p>
      <p className="mt-1 text-sm">{text}</p>
      {msg && <p role="alert" className="mt-1 text-sm font-semibold">{msg}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {state === 'default' && <button type="button" disabled={busy} onClick={turnOn} className="inline-flex h-12 items-center gap-2 rounded-xl bg-primary px-4 font-bold text-white disabled:opacity-60"><BellRing size={16} aria-hidden />{busy ? 'Turning on' : 'Turn on alerts'}</button>}
        <button type="button" onClick={snooze} className="h-12 rounded-xl bg-card px-4 font-semibold">Not now</button>
      </div>
    </div>
  );
}
