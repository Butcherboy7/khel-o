import type { Metadata } from 'next';
import Link from 'next/link';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { loadExplore } from '@/components/customer/ExploreScreen';
import { FaqSection, faqJsonLd, jsonLdHtml, type Faq } from '@/components/seo/FaqSection';
import { PlatformLine } from '@/components/seo/PlatformLine';
import { cafePath } from '@/lib/api/cafes';
import { FIRST_CLAIM, FIRST_CLAIM_CHECKED, SHOW_VOTES_FROM, topVoted } from '@/lib/playerVote';
import { cleanName } from '@/lib/venueKind';
import { getPublicEnv } from '@/lib/runtimeEnv';

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');
const PATH = '/vote';
const URL_ = `${SITE_URL}${PATH}`;
const TITLE = "Vote for Your Gaming Café: India's First Player Vote";
const DESCRIPTION = "Your favourite gaming café isn't online yet? Vote for it. Your votes show the owner that players want to book. One tap, free, and we tell you when it opens.";

// Vote counts are read on every request.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { absolute: `${TITLE} | KHEL-O` },
  description: DESCRIPTION,
  alternates: { canonical: PATH, languages: { 'en-IN': URL_ } },
  openGraph: { title: TITLE, description: DESCRIPTION, url: URL_, type: 'website', locale: 'en_IN', images: [{ url: '/og/khelo-share.png', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/og/khelo-share.png'] },
};

const FAQ: Faq[] = [
  { question: 'How do I vote for a gaming café?', answer: 'Open a café marked "Booking Soon" on KHEL-O and tap Vote. You sign in once, so each vote is one real person. Voting is free.' },
  { question: 'What happens after I vote?', answer: 'Your vote joins the count on the café’s page. We use that count when we talk to the owner. If booking opens, we email you that day. The owner decides, so a vote is not a promise.' },
  { question: 'My café is not in the list. What do I do?', answer: 'Search for it first. If it is not on KHEL-O, tell us about it or introduce us to the owner.' },
  { question: 'Why do you say India’s first?', answer: `KHEL-O opened café voting in October 2026. On ${FIRST_CLAIM_CHECKED} we checked the other Indian gaming café booking sites we could find, and none had a player vote for which café comes online next. Know an earlier one? Tell us and we will correct this page.` },
];

export default async function VotePage() {
  const { cafes } = await loadExplore();
  const top = topVoted(cafes, 5);
  return (
    <CustomerShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml([faqJsonLd(FAQ)])} />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 py-6">
        <header className="flex flex-col gap-2">
          <p className="text-caption font-bold text-primary-dark">{FIRST_CLAIM}</p>
          <h1 className="font-heading text-[1.9rem] font-bold leading-[1.1] tracking-[-0.015em] text-text-primary text-balance md:text-[2.6rem]">Vote your gaming café online</h1>
          <p className="max-w-[60ch] text-body text-text-secondary">Can&apos;t book your favourite café yet? Vote for it. We show the owner how many players are waiting.</p>
        </header>

        {top.length > 0 && (
          <section aria-labelledby="top-h" className="flex flex-col gap-3">
            <h2 id="top-h" className="font-heading text-h2 text-text-primary">Most wanted right now</h2>
            <ol className="flex flex-col gap-2">
              {top.map((cafe, i) => {
                const votes = cafe.waitlistCount ?? 0;
                return (
                  <li key={cafe.id} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3 shadow-card">
                    <span className="w-6 flex-shrink-0 text-center font-heading text-h3 font-bold text-primary">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-heading text-body-emphasis font-bold text-text-primary">{cleanName(cafe.name)}</p>
                      <p className="truncate text-caption text-text-secondary">{cafe.city} · {votes >= SHOW_VOTES_FROM ? `${votes} votes` : 'Needs more votes'}</p>
                    </div>
                    <Link href={`${cafePath(cafe)}?vote=1`} rel="nofollow" aria-label={`Vote for ${cleanName(cafe.name)}`} className="btn-depth inline-flex min-h-[44px] flex-shrink-0 items-center rounded-xl bg-primary px-5 text-body font-bold text-white">Vote</Link>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <Link href="/browse" className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-xl border border-border bg-card px-5 text-body font-bold text-text-primary hover:border-primary">Find my café</Link>
          <Link href="/know-the-owner" className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-xl border border-border bg-card px-5 text-body font-bold text-text-primary hover:border-primary">I know the owner</Link>
        </div>
        <PlatformLine />
        <FaqSection faq={FAQ} />
      </div>
    </CustomerShell>
  );
}
