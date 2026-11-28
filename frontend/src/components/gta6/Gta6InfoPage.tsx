import Link from 'next/link';
import type { Metadata } from 'next';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { KheloExplainer } from '@/components/seo/KheloExplainer';
import { LiveInHyderabad } from '@/components/gta6/LiveInHyderabad';
import { PcPoll } from '@/components/gta6/PcPoll';
import { WhatsAppDemand } from '@/components/demand/WhatsAppDemand';
import { GTA6_INFO, type Gta6InfoPageContent } from '@/constants/gta6Info';
import { getGta6Cafes } from '@/lib/gta6Live';
import { ArrowRight } from 'lucide-react';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');

export function gta6InfoMetadata(slug: Gta6InfoPageContent['slug']): Metadata {
  const c = GTA6_INFO[slug];
  const url = `${SITE_URL}/gta6/${slug}`;
  return {
    title: { absolute: `${c.title} | KHEL-O` },
    description: c.description,
    alternates: { canonical: `/gta6/${slug}`, languages: { 'en-IN': url } },
    openGraph: { title: c.title, description: c.description, url, type: 'website', locale: 'en_IN', images: [{ url: '/og/khelo-share.png', width: 1200, height: 630, alt: c.h1 }] },
    twitter: { card: 'summary_large_image', title: c.title, description: c.description, images: ['/og/khelo-share.png'] },
  };
}

const chip =
  'rounded-full border border-border bg-card px-3 py-1.5 text-caption font-semibold text-text-primary transition-colors hover:border-primary hover:text-primary';

/**
 * A GTA 6 information page (PC, PS5, Xbox, characters). The order is the conversion path:
 * headline, the one-line KHEL-O explanation, the cafés you can book today (one tap to Book), then the facts.
 * Every fact lives in constants/gta6Info.ts with its check date.
 */
export async function Gta6InfoPage({ slug }: { slug: Gta6InfoPageContent['slug'] }) {
  const c = GTA6_INFO[slug];
  const cafes = await getGta6Cafes();
  const url = `${SITE_URL}/gta6/${slug}`;
  const minPrice = cafes.length ? Math.min(...cafes.map((x) => x.price)) : null;
  // Every question and answer on the page lives in one FAQ at the bottom; sections are just the first questions.
  const allFaq = [
    ...c.sections.map((s) => ({ question: s.title, answer: [...s.body, ...(s.points ?? [])].join(' '), body: s.body, points: s.points })),
    ...c.faq.map((q) => ({ question: q.question, answer: q.answer, body: [q.answer], points: undefined as string[] | undefined })),
  ];
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': url,
      url,
      name: c.h1,
      description: c.description,
      inLanguage: 'en-IN',
      isPartOf: { '@type': 'WebSite', name: 'KHEL-O', url: SITE_URL },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: allFaq.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'KHEL-O', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'GTA 6', item: `${SITE_URL}/gta6` },
        { '@type': 'ListItem', position: 3, name: c.crumb, item: url },
      ],
    },
  ];

  return (
    <CustomerShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="mx-auto flex w-full max-w-wide flex-col gap-6 py-4 md:gap-8">
        <header className="relative overflow-hidden rounded-3xl border border-border bg-card p-5 shadow-card md:p-7">
          <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-16 h-52 w-52 rounded-full bg-primary/10 blur-3xl" />
          <div className="relative flex max-w-[68ch] flex-col gap-3">
            <nav aria-label="Breadcrumb" className="text-caption text-text-secondary">
              <Link href="/gta6" className="hover:text-primary">GTA 6</Link> / {c.crumb}
            </nav>
            <h1 className="font-heading text-[1.75rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.4rem]">{c.h1}</h1>
            <p className="text-body-emphasis text-text-primary">{c.lead}</p>
            {minPrice !== null && (
              <a href="#book" className="btn-depth inline-flex min-h-[48px] w-fit items-center gap-2 rounded-xl bg-primary px-5 text-body font-bold text-white">
                Book GTA 6 from ₹{minPrice}/hr <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </a>
            )}
          </div>
        </header>

        <div id="book" className="scroll-mt-20">
          <LiveInHyderabad cafes={cafes} title={c.bookTitle} note={c.bookNote} />
        </div>

        <KheloExplainer />

        {slug === 'pc' && (
          <>
            <WhatsAppDemand
              ctx={{ place: 'India', kind: 'pc-updates', source: 'gta6-pc' }}
              title="Want PC news the moment it is real?"
              body="We message you only if Rockstar officially announces a PC version. Nothing else."
            />
            <PcPoll source="gta6-pc" />
          </>
        )}
        {slug === 'xbox' && (
          <WhatsAppDemand
            ctx={{ place: 'my area', city: 'Hyderabad', platform: 'Xbox', game: 'GTA 6', kind: 'locality', source: 'gta6-xbox' }}
            title="Want an Xbox café for GTA 6? Tell us."
            body="Message us your area. We ask cafés near you to add an Xbox setup."
          />
        )}

        <section aria-labelledby="faq-h" className="flex max-w-[72ch] flex-col gap-3">
          <h2 id="faq-h" className="font-heading text-h2 text-text-primary">Frequently asked questions</h2>
          <div className="flex flex-col gap-2">
            {allFaq.map((q, i) => (
              <details key={q.question} open={i === 0} className="group rounded-2xl border border-border/80 bg-card p-4 open:shadow-card">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 font-heading text-body-emphasis text-text-primary">
                  <span>{q.question}</span>
                  <span aria-hidden="true" className="flex-shrink-0 text-xl text-text-secondary transition-transform group-open:rotate-45">+</span>
                </summary>
                <div className="mt-2 flex flex-col gap-2">
                  {q.body.map((t) => (
                    <p key={t} className="text-body text-text-secondary">{t}</p>
                  ))}
                  {q.points && (
                    <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-text-secondary">
                      {q.points.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            ))}
          </div>
        </section>

        <nav aria-label="More GTA 6 pages" className="flex flex-wrap gap-2">
          {c.related.map((r) => (
            <Link key={r.href} href={r.href} className={chip}>{r.label}</Link>
          ))}
        </nav>
      </div>
    </CustomerShell>
  );
}
