import Link from 'next/link';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { NearbyCafes } from '@/components/locality/NearbyCafes';
import { SuggestCafeForm } from '@/components/gta6/SuggestCafeForm';
import { closestLocalities, listedIn, nearbyBookable } from '@/lib/locality';
import type { Locality } from '@/constants/hyderabadLocalities';

const chip =
  'rounded-full border border-border bg-card px-3 py-1.5 text-caption font-semibold text-text-primary transition-colors hover:border-primary hover:text-primary';

/** Facts the page can state, all derived from the café data and the locality centres. */
export async function localityFacts(loc: Locality) {
  const [near, listed] = await Promise.all([nearbyBookable(loc), listedIn(loc)]);
  const here = listed.filter((l) => l.bookable);
  const within10 = near.filter((c) => c.km <= 10);
  const prices = within10.map((c) => c.price).filter((p): p is number => p != null);
  const gta6 = near.find((c) => c.hasGta6);
  return { near, listed, here, within10, minPrice: prices.length ? Math.min(...prices) : null, gta6 };
}

/** The questions this page can answer from its own data. No landmark or claim is added that the data does not hold. */
export function localityFaq(loc: Locality, f: Awaited<ReturnType<typeof localityFacts>>) {
  const nearest = f.near[0];
  const q: { question: string; answer: string }[] = [
    {
      question: `Is there a gaming café in ${loc.name}?`,
      answer: f.listed.length
        ? `${f.listed.map((l) => l.name).join(', ')} ${f.listed.length === 1 ? 'is' : 'are'} listed in ${loc.name}${f.here.length ? `; ${f.here.map((h) => h.name).join(', ')} can be booked online` : ', but none can be booked online yet'}.`
        : `KHEL-O has no venue listed in ${loc.name} yet.${nearest ? ` The nearest one you can book is ${nearest.name}, about ${nearest.km.toFixed(1)} km from the middle of ${loc.name}.` : ''}`,
    },
  ];
  if (f.gta6) {
    q.push({
      question: `Where can I play GTA 6 near ${loc.name}?`,
      answer: `${f.gta6.name} lists GTA 6${f.gta6.gta6Price != null ? ` from ₹${f.gta6.gta6Price} an hour` : ''} and is about ${f.gta6.km.toFixed(1)} km from the middle of ${loc.name} in a straight line. Book a slot on KHEL-O and pay online.`,
    });
  }
  if (f.minPrice != null) {
    q.push({ question: `How much does an hour cost near ${loc.name}?`, answer: `Bookable cafés within 10 km start from ₹${f.minPrice} an hour. Each café shows its own prices before you pay.` });
  }
  return q;
}

/**
 * The part of a locality page that turns a search into a booking, an enquiry or a demand signal:
 * the one-line explainer, the nearest bookable cafés (labelled with their own area and distance), the radius,
 * WhatsApp, neighbouring localities and the suggest-a-café form.
 */
export async function LocalityBlock({ loc, facts }: { loc: Locality; facts: Awaited<ReturnType<typeof localityFacts>> }) {
  const close = closestLocalities(loc, 3);
  const source = `locality-${loc.slug}`;
  return (
    <div className="flex flex-col gap-6">
      <PlatformLine />
      <NearbyCafes place={loc.name} cafes={facts.near} hereCount={facts.here.length} source={source} />

      <section aria-labelledby="around-h" className="flex flex-col gap-2">
        <h2 id="around-h" className="font-heading text-h2 text-text-primary">Gaming cafés around {loc.name}</h2>
        <div className="flex flex-wrap gap-2">
          {close.map((c) => (
            <Link key={c.loc.slug} href={`/cafes/hyderabad/${c.loc.slug}`} className={chip}>
              Gaming cafés in {c.loc.name} ({c.km.toFixed(1)} km)
            </Link>
          ))}
          <Link href="/cafes/hyderabad/localities" className={chip}>All Hyderabad areas</Link>
          <Link href="/gta6/hyderabad" className={chip}>GTA 6 cafés in Hyderabad</Link>
        </div>
      </section>

      <section aria-labelledby="suggest-h" className="flex max-w-xl flex-col gap-3">
        <h2 id="suggest-h" className="font-heading text-h2 text-text-primary">Know a gaming café in {loc.name}?</h2>
        <p className="text-body text-text-secondary">Tell us. We contact the owner and message you when it is listed on KHEL-O.</p>
        <SuggestCafeForm place="Hyderabad" source={`${source}-suggest`} />
      </section>
    </div>
  );
}

/** A standalone locality page, for a locality the SEO service has no page for. */
export async function LocalityGuidePage({ loc, siteUrl }: { loc: Locality; siteUrl: string }) {
  const facts = await localityFacts(loc);
  const faq = localityFaq(loc, facts);
  const url = `${siteUrl}/cafes/hyderabad/${loc.slug}`;
  const nearest = facts.near[0];
  const lead = facts.here.length
    ? `${facts.here.length} bookable ${facts.here.length === 1 ? 'café' : 'cafés'} in ${loc.name}.`
    : nearest
      ? `No bookable café in ${loc.name} yet. The nearest, ${nearest.name}, is about ${nearest.km.toFixed(1)} km away.`
      : `No bookable café listed near ${loc.name} yet. Tell us and we will find one.`;
  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'WebPage', '@id': url, url, name: `Gaming cafés in ${loc.name}, Hyderabad`, inLanguage: 'en-IN', isPartOf: { '@type': 'WebSite', name: 'KHEL-O', url: siteUrl } },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faq.map((x) => ({ '@type': 'Question', name: x.question, acceptedAnswer: { '@type': 'Answer', text: x.answer } })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'KHEL-O', item: `${siteUrl}/` },
        { '@type': 'ListItem', position: 2, name: 'Hyderabad', item: `${siteUrl}/cafes/hyderabad` },
        { '@type': 'ListItem', position: 3, name: loc.name, item: url },
      ],
    },
  ];
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 py-6">
        <header className="flex max-w-[68ch] flex-col gap-2">
          <nav aria-label="Breadcrumb" className="text-caption text-text-secondary">
            <Link href="/browse" className="hover:text-primary">All cities</Link> /{' '}
            <Link href="/cafes/hyderabad" className="hover:text-primary">Hyderabad</Link> / {loc.name}
          </nav>
          <h1 className="font-heading text-[1.75rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.4rem]">
            Gaming cafés in {loc.name}, Hyderabad
          </h1>
          <p className="text-body-emphasis text-text-primary">{lead}</p>
        </header>
        <LocalityBlock loc={loc} facts={facts} />
        <section aria-labelledby="faq-h" className="flex max-w-[68ch] flex-col gap-3">
          <h2 id="faq-h" className="font-heading text-h2 text-text-primary">Frequently asked questions</h2>
          <div className="flex flex-col gap-2">
            {faq.map((q) => (
              <details key={q.question} className="group rounded-2xl border border-border/80 bg-card p-4 open:shadow-card">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-heading text-body-emphasis text-text-primary">
                  <span>{q.question}</span>
                  <span className="flex-shrink-0 text-text-secondary transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-body text-text-secondary">{q.answer}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

/** Title and description for a locality page, from the same facts. Punchy but only states what the data holds. */
export function localityMeta(loc: Locality, f: Awaited<ReturnType<typeof localityFacts>>) {
  const nearest = f.near[0];
  const title = f.here.length
    ? `Gaming Cafés in ${loc.name}: Book PS5 & PC Online`
    : `Gaming Cafés in ${loc.name}: Nearest PS5 & PC, Book Online`;
  const description = f.here.length
    ? `${f.here.map((h) => h.name).join(', ')} in ${loc.name}. Compare setups and prices and book online on KHEL-O.`
    : nearest
      ? `No bookable café in ${loc.name} yet. The nearest to book is ${nearest.name}, about ${nearest.km.toFixed(1)} km away${f.minPrice != null ? `, from ₹${f.minPrice}/hr` : ''}. Compare, book and pay on KHEL-O.`
      : `Looking for a gaming café in ${loc.name}, Hyderabad? Tell KHEL-O and we find one.`;
  return { title, description };
}
