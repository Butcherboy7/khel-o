'use client';

import { useEffect, useState } from 'react';
import { getConsent, getMyData, setPersonalised } from '@/lib/api/trackingConsent';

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

  const download = async () => {
    try {
      const blob = new Blob([JSON.stringify(await getMyData(), null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'khelo-my-data.json';
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      setNote('Could not prepare your data. Try again.');
    }
  };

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
          Use your activity on KHEL-O to suggest cafés. Bookings and payments are kept either way.
        </p>
        {note && <p className="mt-1 text-caption text-text-tertiary">{note}</p>}
        <button type="button" onClick={download} className="-mb-2 flex min-h-[44px] items-center text-caption font-semibold text-primary-dark underline underline-offset-2">Download my data</button>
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
