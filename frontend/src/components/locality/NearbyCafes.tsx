'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ChevronRight, MapPin } from 'lucide-react';
import { WhatsAppDemand } from '@/components/demand/WhatsAppDemand';
import { trackAction } from '@/lib/api/analyticsEvents';
import type { NearCafe } from '@/lib/locality';

const RADII = [5, 10, 15, 25] as const;

interface NearbyCafesProps {
  place: string;
  cafes: NearCafe[];
  /** How many bookable cafés are in the locality itself (0 on most pages). */
  hereCount: number;
  source: string;
}

/**
 * Bookable cafés by straight-line distance from the middle of the locality. Cafés outside the locality are
 * labelled with their own area and distance, never called "in" the locality. The radius is an in-page filter:
 * it creates no URL. Distances are estimates until each café has a confirmed pin.
 */
export function NearbyCafes({ place, cafes, hereCount, source }: NearbyCafesProps) {
  const [radius, setRadius] = useState<number>(10);
  const inside = cafes.filter((c) => c.km <= radius);
  const nearest = cafes[0];
  const shown = inside.length ? inside : nearest ? [nearest] : [];

  return (
    <div className="flex flex-col gap-4">
    <section aria-labelledby="nearby-h" className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-4 md:p-5">
      <div className="flex flex-col gap-1">
        <h2 id="nearby-h" className="font-heading text-h2 text-text-primary text-balance">
          {hereCount > 0 ? `Book a café in ${place}` : `Nearest cafés to ${place} you can book now`}
        </h2>
        <p className="text-[12px] text-text-secondary">Straight-line distance from the middle of {place}, an estimate.</p>
      </div>

      <div role="group" aria-label="Search radius" className="flex flex-wrap gap-2">
        {RADII.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={radius === r}
            onClick={() => {
              setRadius(r);
              trackAction('locality_radius', { place, radius_km: r, source });
            }}
            className={`min-h-[40px] rounded-full border px-4 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
              radius === r ? 'border-primary bg-primary text-white' : 'border-border bg-card text-text-primary hover:border-primary'
            }`}
          >
            {r} km
          </button>
        ))}
      </div>

      {inside.length === 0 && nearest && (
        <p role="status" className="text-body text-text-secondary">
          Nothing within {radius} km. The nearest is <b className="text-text-primary">{nearest.name}</b>, about {nearest.km.toFixed(1)} km away.
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {shown.map((c) => (
          <li key={c.id}>
            <Link
              href={c.href}
              className="group flex items-center gap-3 rounded-2xl border border-border p-3 transition-colors hover:border-primary hover:bg-surface"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-heading text-body-emphasis font-bold text-text-primary group-hover:text-primary">{c.name}</span>
                <span className="flex items-center gap-1 text-caption text-text-secondary">
                  <MapPin aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{c.area ?? 'Hyderabad'} · {c.km < 1 ? '<1' : c.km.toFixed(1)} km</span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {c.gta6Price != null ? (
                    <span className="rounded-full bg-primary/10 px-2.5 py-1 text-caption font-bold text-primary">GTA 6 <span className="font-data">₹{c.gta6Price}</span>/hr</span>
                  ) : c.hasGta6 ? (
                    <span className="rounded-full bg-primary/10 px-2.5 py-1 text-caption font-bold text-primary">GTA 6</span>
                  ) : null}
                  {c.price != null ? (
                    <span className="rounded-full bg-surface px-2.5 py-1 text-caption text-text-secondary">from <b className="font-data text-text-primary">₹{c.price}</b>/hr</span>
                  ) : null}
                </span>
              </span>
              <span className="btn-depth inline-flex min-h-[44px] shrink-0 items-center gap-0.5 rounded-xl bg-primary pl-4 pr-3 text-caption font-bold text-white">
                Book
                <ChevronRight aria-hidden="true" className="h-4 w-4" />
              </span>
            </Link>
          </li>
        ))}
      </ul>

    </section>
    <WhatsAppDemand
      ctx={{ place, city: 'Hyderabad', state: 'Telangana', radiusKm: radius, kind: hereCount > 0 ? 'locality' : 'no-cafe', source }}
      title={`Want a gaming café in ${place}? Tell KHEL-O on WhatsApp.`}
      body="We keep a count of every area that asks, and we take it to café owners there."
    />
    </div>
  );
}
