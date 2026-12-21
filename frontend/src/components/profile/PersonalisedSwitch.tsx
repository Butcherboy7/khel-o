'use client';

import { useEffect, useState } from 'react';
import { getConsent, setPersonalised } from '@/lib/api/trackingConsent';

/** Settings > Personalised recommendations. Off stops activity tracking and deletes what was stored. */
export function PersonalisedSwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    let cancelled = false;
    getConsent().then((c) => !cancelled && setOn(c.personalised)).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  if (on === null) return null;

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setNote('');
    try {
      const r = await setPersonalised(!on);
      setOn(r.personalised);
      setNote(r.personalised ? 'On. We will suggest cafes from your activity.' : 'Off. Your activity on KHEL-O has been deleted and is no longer recorded.');
    } catch {
      setNote('Could not save that. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="privacy" className="flex items-center justify-between gap-3 p-3.5">
      <div className="min-w-0">
        <p className="text-body font-semibold text-text-primary">Personalised recommendations</p>
        <p className="text-caption text-text-secondary">
          Use your activity on KHEL-O to suggest cafes. Bookings and payments are kept either way.
        </p>
        {note && <p className="mt-1 text-caption text-text-tertiary">{note}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Personalised recommendations"
        disabled={busy}
        onClick={toggle}
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-primary' : 'bg-border'} ${busy ? 'opacity-60' : ''}`}
      >
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  );
}
