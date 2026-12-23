'use client';

import { useEffect, useState } from 'react';
import { AppInstallAndAlerts } from '@/components/customer/AppInstallAndAlerts';
import { resolvePushState } from '@/lib/alerts/subscribe';

const KEY = 'khelo_owner_alerts_later';
const DAY = 86_400_000;

/** Asks an owner, as soon as they open their portal, to add KHEL-O to the home screen and switch notifications on.
 *  Gone once notifications are on; "Later" hides it for a day. */
export function OwnerAlertsPrompt({ title = 'Don’t miss a booking', line = 'Two taps and this phone tells you the moment someone books.' }: { title?: string; line?: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let live = true;
    try { if (Date.now() - Number(localStorage.getItem(KEY) || 0) < DAY) return; } catch { /* storage blocked: ask */ }
    void resolvePushState().then((s) => { if (live) setShow(s === 'default' || s === 'needs-install' || s === 'denied'); });
    return () => { live = false; };
  }, []);
  if (!show) return null;
  const later = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ } setShow(false); };
  return (
    <section className="rounded-2xl border border-primary/40 bg-card" aria-labelledby="owner-alerts-title" data-testid="owner-alerts-prompt">
      <div className="flex items-start justify-between gap-3 px-3.5 pt-3.5">
        <div>
          <h2 id="owner-alerts-title" className="font-heading text-h3 text-text-primary">{title}</h2>
          <p className="text-caption text-text-secondary">{line}</p>
        </div>
        <button type="button" onClick={later} className="min-h-10 flex-none px-2 text-caption font-semibold text-text-secondary underline">Later</button>
      </div>
      <AppInstallAndAlerts />
    </section>
  );
}
