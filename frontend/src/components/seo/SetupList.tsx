import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { SetupRow } from '@/lib/setups';

/** "Pick your PC": the exact devices this page is about, cheapest first, each with a button that opens booking on it. */
export function SetupList({ rows, title, note, device = 'setup' }: { rows: SetupRow[]; title: string; note?: string; device?: string }) {
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="setups-h" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="setups-h" className="font-heading text-h2 text-text-primary text-balance">{title}</h2>
        {note && <p className="text-body text-text-secondary">{note}</p>}
      </div>
      <ul className="grid gap-3 md:grid-cols-2">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-heading text-body-emphasis font-bold text-text-primary">
                  <Link href={r.cafeHref} className="hover:text-primary">{r.cafeName}</Link>
                </h3>
                <p className="text-caption text-text-secondary">{[r.area, r.hours].filter(Boolean).join(' · ')}</p>
              </div>
              <p className="shrink-0 text-right font-data text-h2 font-bold text-text-primary">
                ₹{r.price}<span className="text-caption font-normal text-text-secondary">/hr</span>
              </p>
            </div>
            <p className="text-body text-text-primary">
              {[r.setup, r.refreshHz ? `${r.refreshHz} Hz` : null, r.seats > 1 ? `${r.seats} of them` : null].filter(Boolean).join(' · ')}
            </p>
            {r.deal && (
              <p className="w-fit rounded-full bg-primary/10 px-3 py-1 text-caption font-bold text-primary">
                ₹{r.deal.price}/hr{r.deal.when ? ` · ${r.deal.when}` : ' in off-peak slots'}
              </p>
            )}
            <Link
              href={r.bookHref}
              className="btn-depth mt-auto inline-flex min-h-[48px] items-center justify-center gap-1 rounded-xl bg-primary px-5 text-body font-bold text-white"
            >
              Book this {device} <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-caption text-text-secondary">Prices are per hour before the platform fee, which you see before you pay.</p>
    </section>
  );
}
