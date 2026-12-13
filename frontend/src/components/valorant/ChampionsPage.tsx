import Link from 'next/link';
import { ArrowRight, Images } from 'lucide-react';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { HostChallengeCard } from '@/components/challenge/HostChallengeCard';
import { NextTournamentBlock } from '@/components/challenge/NextTournamentBlock';
import { NextEditionBanner } from '@/components/challenge/NextEditionBanner';
import { VALORANT_RESULT as R } from '@/challenges/valorant-5v5-xqz-result';
import { getBracket, type Bracket } from '@/lib/api/challenges';
import { listSubjectReviews } from '@/lib/api/reviews';
import { getPublicEnv } from '@/lib/runtimeEnv';
import { ChampionsReveal } from './ChampionsReveal';
import { anton } from './fonts';

async function loadBracket(): Promise<Bracket | null> {
  try {
    return await getBracket(R.slug);
  } catch {
    return null;
  }
}

async function loadReviews() {
  try {
    return (await listSubjectReviews(R.slug, { limit: 12 })).items;
  } catch {
    return [];
  }
}

const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);

/** The page every Valorant link lands on now the event is over: who won, the photos, and the next one. */
export async function ChampionsPage({ canonicalPath }: { canonicalPath: string }) {
  const [bracket, reviews] = await Promise.all([loadBracket(), loadReviews()]);
  const site = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');
  const standings = (bracket?.standings ?? []).filter((s) => !s.withdrawn);
  const rounds = (bracket?.rounds ?? []).filter((r) => r.matches.some((m) => !m.bye && m.a && m.b));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    name: 'Valorant 5v5 at XQZ Gaming Cafe',
    description: `Team NHK won the Valorant 5v5 at XQZ Gaming Cafe, Gachibowli, Hyderabad on ${R.dateLabel}. Code Esports finished second.`,
    startDate: R.dateIso,
    eventStatus: 'https://schema.org/EventCompleted',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: { '@type': 'Place', name: R.venue, address: { '@type': 'PostalAddress', addressLocality: 'Hyderabad', addressRegion: 'Telangana', streetAddress: 'Gachibowli', addressCountry: 'IN' } },
    organizer: { '@type': 'Organization', name: 'KHEL-O', url: site },
    image: `${site}${R.champions.photo}`,
    url: `${site}${canonicalPath}`,
  };

  return (
    <CustomerShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <div className={anton.variable}>
        <ChampionsReveal showBack reviews={reviews.map((r) => ({ id: r.id, name: r.gamerName, rating: r.rating, comment: r.comment }))} />

        <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pb-14 pt-8">
          <NextEditionBanner source={canonicalPath === '/valorant' ? 'valorant_hub' : 'valorant_hyderabad'} />
          <section aria-labelledby="recap" className="flex flex-col gap-2">
            <h2 id="recap" className="font-heading text-h2 font-bold text-text-primary">How the day ended</h2>
            <p className="max-w-[66ch] text-body text-text-secondary">
              Team NHK are the Valorant 5v5 champions. They took the final at {R.venue}, {R.area}, on {R.dateLabel}, ahead of Code Esports in second.
              Every team played on the same gaming PCs in a knockout bracket.
            </p>
          </section>

          {standings.length > 0 && (
            <section aria-labelledby="standings" className="flex flex-col gap-3">
              <h2 id="standings" className="font-heading text-h2 font-bold text-text-primary">Final standings</h2>
              <ol className="flex flex-col gap-2">
                {standings.map((s) => (
                  <li key={s.entryId} className="flex min-h-[48px] items-center gap-3 rounded-xl border border-border bg-card px-4 py-2 shadow-card">
                    <span className="w-10 font-data text-body-emphasis font-bold text-primary">{ordinal(s.place)}</span>
                    <span className="font-heading text-body-emphasis font-bold text-text-primary">{s.name}</span>
                  </li>
                ))}
              </ol>
              {rounds.length > 0 && (
                <details className="rounded-xl border border-border bg-card p-4">
                  <summary className="min-h-[44px] cursor-pointer text-body-emphasis font-bold text-text-primary">Every match, round by round</summary>
                  <div className="mt-3 flex flex-col gap-4">
                    {rounds.map((r) => (
                      <div key={r.round}>
                        <h3 className="text-caption font-bold uppercase tracking-wider text-text-secondary">{r.name}</h3>
                        <ul className="mt-1 flex flex-col gap-1">
                          {r.matches.filter((m) => !m.bye && m.a && m.b).map((m) => (
                            <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-2 text-body text-text-primary">
                              <span><b className={m.winner === 'a' ? '' : 'font-medium'}>{m.a!.name}</b> vs <b className={m.winner === 'b' ? '' : 'font-medium'}>{m.b!.name}</b></span>
                              {m.scoreA != null && m.scoreB != null && <span className="font-data text-caption text-text-secondary">{m.scoreA}–{m.scoreB}</span>}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </details>
              )}
              <Link href={`/challenge/${R.slug}/bracket`} className="inline-flex min-h-[44px] w-fit items-center gap-1.5 text-body-emphasis font-bold text-primary hover:underline">
                See the full bracket <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </section>
          )}

          <section aria-labelledby="photos" className="flex flex-col gap-3">
            <h2 id="photos" className="font-heading text-h2 font-bold text-text-primary">Photos from the day</h2>
            <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-card md:flex-row md:items-center">
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <p className="text-body text-text-secondary">Every photo from {R.venue} is in one shared album. Find yourself, and save the ones you like.</p>
                <a href={R.albumUrl} target="_blank" rel="noopener noreferrer" className="btn-depth inline-flex min-h-[48px] w-fit items-center gap-2 rounded-xl bg-primary px-5 font-bold text-white">
                  <Images className="h-5 w-5" aria-hidden /> See all photos
                </a>
              </div>
              <figure className="hidden flex-none flex-col items-center gap-1 md:flex">
                {/* eslint-disable-next-line @next/next/no-img-element -- small static QR */}
                <img src={R.albumQr} alt="QR code that opens the event photo album" width={140} height={140} className="h-[140px] w-[140px] rounded-lg bg-white p-1.5" />
                <figcaption className="text-caption text-text-secondary">Scan to open it on your phone</figcaption>
              </figure>
            </div>
          </section>

          <section aria-labelledby="said" className="flex flex-col gap-3">
            <div className="flex items-end justify-between gap-3">
              <h2 id="said" className="font-heading text-h2 font-bold text-text-primary">What gamers said</h2>
              <Link href={`/r/${R.slug}`} className="btn-depth inline-flex min-h-[44px] items-center rounded-xl bg-primary px-4 font-bold text-white">Add yours</Link>
            </div>
            {reviews.length === 0 ? (
              <p className="text-body text-text-secondary">Played in it or came to watch? Rate the tournament and XQZ. Your words show up right here.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {reviews.map((r) => (
                  <li key={r.id} className="rounded-xl border border-border bg-card p-3 shadow-card">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-text-primary">{r.gamerName}</span>
                      <span className="text-caption font-bold text-amber-500" role="img" aria-label={`${r.rating} out of 5 stars`}>{'★'.repeat(r.rating)}<span className="text-border">{'★'.repeat(5 - r.rating)}</span></span>
                    </div>
                    {r.comment && <p className="mt-0.5 text-body text-text-primary">{r.comment}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <NextTournamentBlock game="valorant" source="valorant-champions" tone="light" />
          <HostChallengeCard />

          <p className="text-caption text-text-secondary">
            Hungry for more? <Link href={R.cafePath} className="font-bold text-primary hover:underline">Book a PC at XQZ</Link> or <Link href="/community" className="font-bold text-primary hover:underline">join the KHEL-O community</Link>.
          </p>
        </main>
      </div>
    </CustomerShell>
  );
}
