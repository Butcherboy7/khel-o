import Link from 'next/link';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { HYDERABAD_LOCALITIES } from '@/constants/hyderabadLocalities';

/** Every Hyderabad area with a guide, so each one is one link from the city and none is an orphan. */
export function LocalityDirectory() {
  const sorted = [...HYDERABAD_LOCALITIES].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 py-6">
      <header className="flex max-w-[68ch] flex-col gap-2">
        <h1 className="font-heading text-[1.75rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.4rem]">
          Gaming cafés in every Hyderabad area
        </h1>
        <p className="text-body-emphasis text-text-primary">Pick your area. We show the nearest cafés you can book, with distances.</p>
        <PlatformLine />
      </header>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {sorted.map((l) => (
          <li key={l.slug}>
            <Link
              href={`/cafes/hyderabad/${l.slug}`}
              className="flex min-h-[48px] items-center rounded-2xl border border-border bg-card px-3 text-body font-semibold text-text-primary transition-colors hover:border-primary hover:text-primary"
            >
              {l.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
