import Link from 'next/link';
import type { SeoIndexEntry } from '@/lib/api/seo';
import { citySlugToName } from '@/constants/cities';

/**
 * Server-rendered links from the homepage to every indexable landing page,
 * grouped by city, with the page's own title as the link text. Crawlers find
 * the city, activity and area pages from the strongest page on the site.
 */
export function PopularPages({ pages }: { pages: SeoIndexEntry[] }) {
  const usable = pages.filter((p) => citySlugToName(p.path.split('/')[2] ?? '') != null);
  const cities = Array.from(new Set(usable.map((p) => p.city)));
  if (cities.length === 0) return null;

  // Busiest city first: that is where most people searching are.
  const size = (city: string) => usable.find((p) => p.type === 'city' && p.city === city)?.cafeCount ?? 0;
  cities.sort((a, b) => size(b) - size(a));

  return (
    // A closed <details>: the links stay in the HTML for crawlers, but a phone user
    // is not asked to scroll past a wall of pills to reach the footer.
    <details className="group rounded-2xl border border-border bg-card">
      <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <h2 id="popular-pages" className="font-heading text-body-emphasis font-bold text-text-primary">Popular searches</h2>
        <span className="text-caption font-semibold text-text-secondary group-open:hidden">Show</span>
        <span className="hidden text-caption font-semibold text-text-secondary group-open:inline">Hide</span>
      </summary>
      <div className="flex flex-col gap-4 border-t border-border px-4 py-4">
      {cities.map((city) => {
        const items = usable
          .filter((p) => p.city === city)
          .sort((a, b) => (a.type === 'city' ? -1 : b.type === 'city' ? 1 : b.cafeCount - a.cafeCount));
        return (
          <nav key={city} aria-label={`Popular in ${city}`} className="flex flex-col gap-2">
            <span className="text-overline uppercase tracking-wider text-text-secondary">{city}</span>
            <div className="flex flex-wrap gap-2">
            {items.map((p) => (
              <Link
                key={p.path}
                href={p.path}
                className="rounded-full border border-border bg-card px-3 py-1.5 text-caption font-semibold text-text-primary transition-colors hover:border-primary hover:text-primary"
              >
                {p.title}
              </Link>
            ))}
            </div>
          </nav>
        );
      })}
      </div>
    </details>
  );
}
