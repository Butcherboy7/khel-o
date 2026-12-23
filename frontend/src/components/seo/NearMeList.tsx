'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, LocateFixed, MapPin } from 'lucide-react';
import { trackAction } from '@/lib/api/analyticsEvents';

export interface NearMeCafe {
  id: string;
  name: string;
  area: string | null;
  lat: number;
  lon: number;
  open: boolean | null;
  hours: string | null;
  chips: string[];
  href: string;
}

function kmBetween(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLon - aLon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Bookable cafés, sorted by distance once the person shares their location. The location never leaves the browser. */
export function NearMeList({ cafes }: { cafes: NearMeCafe[] }) {
  const [me, setMe] = useState<{ lat: number; lon: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => {
    const withKm = cafes.map((c) => ({ ...c, km: me ? kmBetween(me.lat, me.lon, c.lat, c.lon) : null }));
    return me ? withKm.sort((a, b) => (a.km ?? 0) - (b.km ?? 0)) : withKm;
  }, [cafes, me]);
  const farAway = me != null && (list[0]?.km ?? 0) > 60;

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setNote('Your browser cannot share a location. Pick your area below.');
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBusy(false);
        setNote(null);
        setMe({ lat: p.coords.latitude, lon: p.coords.longitude });
        trackAction('near_me_sorted', { source: 'gaming-cafe-near-me' });
      },
      () => {
        setBusy(false);
        setNote('We could not get your location. Pick your area below.');
      },
      { maximumAge: 300_000, timeout: 10_000 },
    );
  };

  let help = 'We only use your location to sort this list. It stays on your phone.';
  if (note) help = note;
  else if (farAway) help = 'The cafés you can book are in Hyderabad, far from you. See the other cities below.';
  else if (me) help = 'Straight-line distance. Your location stays on your phone.';

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={locate}
        disabled={busy}
        className="btn-depth inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-body font-bold text-white disabled:opacity-70 sm:w-fit"
      >
        <LocateFixed className="h-5 w-5" aria-hidden />
        {busy ? 'Finding you…' : me ? 'Sorted by distance' : 'Show the nearest to me'}
      </button>
      <p role="status" className="text-caption text-text-secondary">{help}</p>
      <ul className="grid gap-3 md:grid-cols-2">
        {list.map((c) => (
          <li key={c.id}>
            <Link href={c.href} className="group flex h-full items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-card transition-colors hover:border-primary">
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="font-heading text-body-emphasis font-bold text-text-primary group-hover:text-primary">{c.name}</span>
                <span className="flex flex-wrap items-center gap-x-2 text-caption text-text-secondary">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" aria-hidden />
                    {c.area ?? 'Hyderabad'}{c.km != null ? ` · ${c.km < 1 ? 'under 1' : c.km.toFixed(1)} km` : ''}
                  </span>
                  {c.open != null && <span className={c.open ? 'font-semibold text-success' : ''}>{c.open ? 'Open now' : 'Closed now'}</span>}
                  {c.hours && <span>{c.hours}</span>}
                </span>
                <span className="flex flex-wrap gap-1.5">
                  {c.chips.map((x) => (
                    <span key={x} className="rounded-full bg-surface px-2.5 py-1 text-caption font-semibold text-text-primary">{x}</span>
                  ))}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center text-body font-bold text-primary">Book<ChevronRight className="h-4 w-4" aria-hidden /></span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
