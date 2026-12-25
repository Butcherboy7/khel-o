import { fillSpan } from '@/lib/fillGrid';
import Image from 'next/image';
import { venueArea } from '@/lib/venueKind';
import Link from 'next/link';
import { ChevronRight, Gamepad2 } from 'lucide-react';
import { OpenNow } from '@/components/gta6/OpenNow';
import { hoursLabel, type Gta6Cafe } from '@/lib/gta6Live';

interface LiveInHyderabadProps {
  cafes: Gta6Cafe[];
  /** Headline. Default says it plainly: these are live in Hyderabad and bookable now. */
  title?: string;
  /** One line under the headline. */
  note?: string;
  /** True on a page about another place: the strip says outright that these are not local. */
  elsewhere?: boolean;
}

/**
 * The cafés a visitor can book today, one tap to Book. On a page about another city it is labelled
 * "Live in Hyderabad" and is never called local or nearby. Built from the live GTA 6 listings, never typed.
 */
export function LiveInHyderabad({ cafes, title, note, elsewhere = false }: LiveInHyderabadProps) {
  if (cafes.length === 0) return null;
  const cheapest = Math.min(...cafes.map((x) => x.price));
  const heading = title ?? 'Live in Hyderabad: book these cafés now';
  const sub =
    note ??
    (elsewhere
      ? 'These cafés are in Hyderabad, not in your city. If you can travel, book a slot and pay in a minute.'
      : 'PS5 cafés taking bookings right now. Pick one, choose a time, pay.');
  return (
    <section aria-labelledby="live-hyd-h" className="overflow-hidden rounded-3xl border border-border bg-card shadow-card">
      <div className="flex flex-col gap-1 border-b border-border bg-surface px-4 py-3 md:px-5">
        <span className="inline-flex w-fit items-center gap-2 text-overline font-semibold uppercase tracking-wider text-text-secondary">
          <span aria-hidden="true" className="gta6-live-dot h-1.5 w-1.5 rounded-full bg-[#2FB868]" />
          {cafes.length} {cafes.length === 1 ? 'café' : 'cafés'} bookable today
        </span>
        <h2 id="live-hyd-h" className="font-heading text-h2 text-text-primary text-balance">{heading}</h2>
        <p className="text-caption text-text-secondary">{sub}</p>
      </div>
      <ul className="grid grid-cols-1 gap-px bg-border md:grid-cols-6">
        {cafes.map((c, i) => {
          const hours = hoursLabel(c.opens, c.closes);
          return (
            <li key={c.id} className={`bg-card ${fillSpan(i, cafes.length)}`}>
              <Link href={c.href} className="group flex h-full items-center gap-3 p-3 transition-colors hover:bg-surface md:p-4">
                <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-secondary">
                  {c.photo ? (
                    <Image src={c.photo} alt={`${c.name}, ${c.area ?? c.city}`} fill sizes="56px" className="object-cover" priority={i === 0} />
                  ) : (
                    <Gamepad2 aria-hidden="true" className="absolute inset-0 m-auto h-5 w-5 text-text-secondary" />
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate font-heading text-body-emphasis font-bold text-text-primary group-hover:text-primary">{c.name}</span>
                    {c.price === cheapest && cafes.length > 1 ? <span className="flex-none rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-success-dark">Lowest</span> : null}
                  </span>
                  <span className="truncate text-[12px] text-text-secondary">{[venueArea(c.area), c.city].filter(Boolean).join(', ')}</span>
                  <span className="truncate text-[12px] text-text-secondary">
                    {hours ? <OpenNow opens={c.opens} closes={c.closes} hours={hours} /> : null}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1.5">
                <span className="font-data text-[1.1rem] font-extrabold leading-none text-text-primary">₹{c.price}<span className="text-[11px] font-semibold text-text-secondary">/hr</span></span>
                <span className="btn-depth inline-flex min-h-[40px] shrink-0 items-center gap-0.5 rounded-xl bg-primary pl-4 pr-3 text-caption font-bold text-white">
                  Book
                  <ChevronRight aria-hidden="true" className="h-4 w-4" />
                </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
