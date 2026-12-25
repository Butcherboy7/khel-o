import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { NextTournamentBlock } from '@/components/challenge/NextTournamentBlock';
import { ValorantEventPhotos } from '@/components/community/EventPhotos';
import { VALORANT_PHOTOS, VALORANT_RESULT as R } from '@/challenges/valorant-5v5-xqz-result';

const TITLE = 'Valorant 5v5 recap: Team NHK took the crown | KHEL-O Community';
const DESCRIPTION = 'Photos from the Valorant 5v5 at XQZ Gaming Cafe, Gachibowli on 5 Dec 2026. Team NHK won, Code Esports were second. See the photos and join the next challenge.';

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: '/community/recap/valorant-5v5-xqz' },
  openGraph: { title: 'Team NHK took the crown. See the photos.', description: DESCRIPTION, url: '/community/recap/valorant-5v5-xqz', images: [{ url: R.champions.photo, width: 1600, height: 900, alt: R.champions.alt }] },
};

export default function ValorantRecapPage() {
  return (
    <CustomerShell>
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 pb-24 pt-6 md:pb-12">
        <header className="flex flex-col gap-2">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-primary-dark">Valorant 5v5 · XQZ · {R.dateLabel}</p>
          <h1 className="font-heading text-[30px] font-bold leading-[1.05] text-text-primary md:text-[42px]">Team NHK took the crown.</h1>
          <p className="max-w-[62ch] text-body text-text-secondary">Code Esports finished second. Here is how the day looked, in {VALORANT_PHOTOS.length} photos picked from the album.</p>
        </header>

        <div className="grid gap-3 md:grid-cols-[1.6fr_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element -- static photos from /public */}
          <img src={R.champions.photo} alt={R.champions.alt} width={1600} height={900} className="aspect-video w-full rounded-2xl object-cover" />
          {/* eslint-disable-next-line @next/next/no-img-element -- static photos from /public */}
          <img src={R.runnersUp.photo} alt={R.runnersUp.alt} width={1000} height={1000} className="aspect-square w-full rounded-2xl object-cover md:aspect-auto md:h-full" />
        </div>
        <p className="-mt-3 text-caption text-text-secondary">Champions: Team NHK. Runners-up: Code Esports.</p>

        <ValorantEventPhotos />

        <NextTournamentBlock game="valorant" source="community-recap" tone="light" />

        <Link href="/valorant" className="inline-flex min-h-[44px] w-fit items-center gap-1.5 text-body-emphasis font-bold text-primary hover:underline">
          Final standings and every match <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </main>
    </CustomerShell>
  );
}
