import Link from 'next/link';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { Gta6Block } from '@/components/gta6/Gta6Block';
import { SuggestCafeForm } from '@/components/gta6/SuggestCafeForm';
import { GTA6_PLACES } from '@/constants/gta6';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { LiveInHyderabad } from '@/components/gta6/LiveInHyderabad';
import { WhatsAppDemand } from '@/components/demand/WhatsAppDemand';
import type { Gta6Cafe } from '@/lib/gta6Live';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');

interface Gta6NoCafePageProps {
  slug: string;
  /** Shown name ("Delhi NCR"). */
  where: string;
  /** The city names this place covers, so the block can tell the city has no café live. */
  placeCities: string[];
  /** Slugs of the cities that DO have a GTA 6 café live (e.g. ["hyderabad"]), for plain links only. */
  liveCitySlugs: string[];
  /** The cafés live elsewhere (Hyderabad), shown in a clearly labelled strip so the visitor can still book. */
  liveCafes: Gta6Cafe[];
}

/**
 * A GTA 6 city page for a city where KHEL-O has no café yet. It says so plainly and lets people
 * ask for one. It lists no café from another city and carries no café structured data: nothing
 * here claims availability that does not exist. It stays indexed (decision 2026-11-28): these pages are the
 * demand-capture entry for cities we have not reached. The live cafés sit in a strip labelled "Live in
 * Hyderabad", so a visitor can still book today without being told Hyderabad is near them.
 */
export function Gta6NoCafePage({ slug, where, placeCities, liveCitySlugs, liveCafes }: Gta6NoCafePageProps) {
  const path = `/gta6/${slug}`;
  const url = `${SITE_URL}${path}`;
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': url,
      url,
      name: `GTA 6 in ${where}`,
      inLanguage: 'en-IN',
      isPartOf: { '@type': 'WebSite', name: 'KHEL-O', url: SITE_URL },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'KHEL-O', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'GTA 6', item: `${SITE_URL}/gta6` },
        { '@type': 'ListItem', position: 3, name: where, item: url },
      ],
    },
  ];

  return (
    <CustomerShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="mx-auto flex w-full max-w-wide flex-col gap-8">
        <Gta6Block
          cafes={[]}
          heading={`GTA 6 in ${where}`}
          headingAs="h1"
          line={`KHEL-O has no listed café in ${where} yet. Tell us where you would play and we will ask a PS5 café to join.`}
          place={where}
          placeCities={placeCities}
          source={`gta6-${slug}`}
        />

        <PlatformLine />

        <LiveInHyderabad cafes={liveCafes} elsewhere title="Live in Hyderabad: play GTA 6 today" />

        <WhatsAppDemand ctx={{ place: where, platform: 'PS5', game: 'GTA 6', kind: 'no-cafe', source: `gta6-${slug}` }} />

        <section aria-labelledby="gta6-nocafe-h" className="flex max-w-[68ch] flex-col gap-3">
          <h2 id="gta6-nocafe-h" className="font-heading text-h2 text-text-primary text-balance">Bring GTA 6 to {where}</h2>
          <p className="text-body text-text-secondary">
            KHEL-O lists independent PS5 gaming cafés and lets you book and pay online. We do not have a café in {where} yet,
            so there is nothing to book here today. When a café there joins, this page will show it with its price and hours.
          </p>
          <p className="text-body text-text-secondary">
            Know a café with a PS5? Send it below. We contact the owner, ask them to get GTA 6 ready, and message you when it is listed.
          </p>
          {liveCitySlugs.length > 0 && (
            <p className="text-body text-text-secondary">
              Cafés are live in another city:{' '}
              {liveCitySlugs.map((s, i) => (
                <span key={s}>
                  {i > 0 && ', '}
                  <Link href={`/gta6/${s}`} className="font-semibold text-primary-dark hover:underline">
                    GTA 6 cafés in {GTA6_PLACES[s]?.name ?? s}
                  </Link>
                </span>
              ))}
              . They are listed only on that page.
            </p>
          )}
        </section>

        <section aria-labelledby="gta6-nocafe-form-h" className="flex max-w-xl flex-col gap-3">
          <h2 id="gta6-nocafe-form-h" className="sr-only">Suggest a café in {where}</h2>
          <SuggestCafeForm place={where} source={`gta6-${slug}-page`} />
        </section>

        <nav aria-label="More GTA 6 pages" className="flex flex-wrap gap-2">
          <Link href="/gta6" className="inline-flex min-h-[40px] items-center rounded-full border border-border bg-card px-3.5 text-caption font-semibold text-text-primary transition-colors hover:border-primary hover:text-primary">
            GTA 6 across India
          </Link>
          <Link href="/gta6/cities" className="inline-flex min-h-[40px] items-center rounded-full border border-border bg-card px-3.5 text-caption font-semibold text-text-primary transition-colors hover:border-primary hover:text-primary">
            All GTA 6 cities
          </Link>
          <Link href="/guides" className="inline-flex min-h-[40px] items-center rounded-full border border-border bg-card px-3.5 text-caption font-semibold text-text-primary transition-colors hover:border-primary hover:text-primary">
            GTA 6 guides
          </Link>
        </nav>
      </div>
    </CustomerShell>
  );
}
