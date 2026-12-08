import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Star } from 'lucide-react';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { EventPhotoRotator } from '@/components/reviews/EventPhotoRotator';
import { ReviewComposer } from '@/components/reviews/ReviewComposer';
import { getCafe, cafePath } from '@/lib/api/cafes';
import { listCafeReviews, listSubjectReviews } from '@/lib/api/reviews';
import { ApiError } from '@/lib/api/errors';
import { getPublicEnv } from '@/lib/runtimeEnv';
import { VALORANT_RESULT } from '@/challenges/valorant-5v5-xqz-result';
import type { Review } from '@/types';

export const dynamic = 'force-dynamic';

const SITE = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');
const EVENTS: Record<string, { title: string; about: string }> = {
  'valorant-5v5-xqz': { title: 'Valorant 5v5 at XQZ', about: 'the Valorant 5v5 tournament at XQZ Gaming Cafe' },
};

type Loaded = { kind: 'cafe' | 'event'; id: string; name: string; slug: string; heading: string; average: number | null; count: number; reviews: Review[]; subject?: string; cafeReviews?: Review[] } | null;

const load = cache(async (slug: string): Promise<Loaded> => {
  try {
    const ev = EVENTS[slug];
    if (ev) {
      const r = await listSubjectReviews(slug, { limit: 20 });
      const cr = await listCafeReviews(r.cafe.id, { limit: 10 }).catch(() => null);
      return { kind: 'event', id: r.cafe.id, name: r.cafe.name, slug, heading: ev.title, average: r.average, count: r.count, reviews: r.items, subject: slug, cafeReviews: cr?.items ?? [] };
    }
    const { cafe } = await getCafe(slug);
    const r = await listCafeReviews(cafe.id, { limit: 20 }).catch(() => null);
    return { kind: 'cafe', id: cafe.id, name: cafe.name, slug: cafe.slug ?? slug, heading: cafe.name, average: cafe.averageRating || null, count: cafe.totalReviews ?? 0, reviews: r?.items ?? [] };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    return null;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const d = await load(slug);
  if (!d) return { title: 'Reviews | KHEL-O', robots: { index: false } };
  const title = d.kind === 'event' ? `How was the ${d.heading}? | KHEL-O` : `${d.name} reviews and ratings | KHEL-O`;
  const description = d.kind === 'event'
    ? 'Played in it or came to watch? Rate the tournament and XQZ in 20 seconds. Your review shows in the KHEL-O Community tab.'
    : d.count > 0
    ? `${d.average ?? ''} out of 5 from ${d.count} gamer${d.count === 1 ? '' : 's'}. Read what players said and add your own review.`
    : `Played at ${d.name}? Leave a quick review and help the next gamer decide.`;
  return { title: { absolute: title }, description, alternates: { canonical: `/r/${slug}` }, openGraph: { title, description, url: `/r/${slug}` } };
}

function Stars({ n }: { n: number }) {
  return <span className="flex gap-0.5" role="img" aria-label={`${n} out of 5 stars`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`h-4 w-4 ${i <= n ? 'fill-amber-400 text-amber-400' : 'text-border'}`} aria-hidden />)}</span>;
}

export default async function ReviewPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await load(slug);
  if (!d) notFound();
  const jsonLd = d.count > 0 && d.average ? {
    '@context': 'https://schema.org',
    '@type': d.kind === 'event' ? 'SportsEvent' : 'LocalBusiness',
    name: d.kind === 'event' ? d.heading : d.name,
    ...(d.kind === 'event' ? { startDate: VALORANT_RESULT.dateIso, location: { '@type': 'Place', name: d.name } } : {}),
    aggregateRating: { '@type': 'AggregateRating', ratingValue: d.average, reviewCount: d.count, bestRating: 5, worstRating: 1 },
    review: d.reviews.filter((r) => r.comment).slice(0, 10).map((r) => ({
      '@type': 'Review', author: { '@type': 'Person', name: r.gamerName }, datePublished: r.createdAt.slice(0, 10),
      reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 }, reviewBody: r.comment,
      ...(r.photos?.length ? { image: r.photos } : {}),
    })),
  } : null;
  return (
    <CustomerShell>
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pb-24 pt-6 md:pb-12">
        {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />}
        {d.kind === 'event' && <EventPhotoRotator caption="Remember this? Saturday 5 December at XQZ" />}
        <header className="flex flex-col gap-1">
          <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-error">{d.kind === 'event' ? `Tournament · ${d.name}` : 'Review this café'}</p>
          <h1 className="font-heading text-[28px] font-bold leading-tight text-text-primary md:text-[36px]">{d.heading}</h1>
          {d.count > 0 && d.average ? (
            <p className="flex items-center gap-2 text-body text-text-secondary"><Stars n={Math.round(d.average)} /> {d.average} from {d.count} review{d.count === 1 ? '' : 's'}</p>
          ) : (
            <p className="text-body text-text-secondary">Be the first to review.</p>
          )}
        </header>

        <ReviewComposer cafeId={d.kind === 'cafe' ? d.id : undefined} subject={d.subject} label={d.kind === 'event' ? 'the tournament' : d.name} />
        {d.kind === 'event' && <ReviewComposer cafeId={d.id} label={d.name.replace(/\s+Hyderabad$/i, '')} />}

        {[
          { key: 'a', title: d.kind === 'event' ? 'What gamers said about the tournament' : 'What gamers said', items: d.reviews },
          ...(d.kind === 'event' ? [{ key: 'b', title: `What gamers said about ${d.name.replace(/\s+Hyderabad$/i, '')}`, items: d.cafeReviews ?? [] }] : []),
        ].filter((g) => g.items.length > 0).map((g) => (
          <section key={g.key} aria-label={g.title} className="flex flex-col gap-3">
            <h2 className="font-heading text-h3 font-bold text-text-primary">{g.title}</h2>
            {g.items.map((r) => (
              <article key={r.id} className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-2"><span className="font-bold text-text-primary">{r.gamerName}</span><Stars n={r.rating} /></div>
                {r.comment && <p className="text-body text-text-primary">{r.comment}</p>}
                {r.photos && r.photos.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {r.photos.map((u) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={u} src={u} alt={`Photo of ${d.name} from ${r.gamerName}`} loading="lazy" className="h-28 w-28 rounded-xl object-cover" />
                    ))}
                  </div>
                )}
                {r.ownerReply && <p className="rounded-xl bg-surface p-3 text-caption text-text-secondary"><span className="font-bold">Owner replied:</span> {r.ownerReply}</p>}
              </article>
            ))}
          </section>
        ))}

        <Link href={d.kind === 'event' ? '/valorant' : cafePath({ slug: d.slug, id: d.id })} className="inline-flex min-h-[44px] w-fit items-center font-bold text-primary hover:underline">
          {d.kind === 'event' ? 'See the champions' : `Book at ${d.name}`}
        </Link>
      </main>
    </CustomerShell>
  );
}
