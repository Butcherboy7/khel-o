import Link from 'next/link';
import { ArrowRight, Trophy } from 'lucide-react';
import { VALORANT_RESULT } from '@/challenges/valorant-5v5-xqz-result';

/** The newest result, as one short card at the top of Home. */
export function LatestResultCard() {
  const r = VALORANT_RESULT;
  return (
    <Link href={r.path} className="group relative flex h-full items-center gap-3 overflow-hidden rounded-2xl bg-[#18191E] p-2.5 sm:gap-4 sm:p-3 md:p-4 text-[#F4F1EC] shadow-card">
      {/* eslint-disable-next-line @next/next/no-img-element -- static photo from /public */}
      <img src={r.champions.small} alt={r.champions.alt} loading="lazy" className="h-16 w-20 max-[359px]:w-14 flex-none rounded-xl object-cover sm:h-20 sm:w-28 md:h-24 md:w-36" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-[#F2C94C] md:text-caption">
          <Trophy className="h-3 w-3 flex-none" aria-hidden /> <span className="truncate">Latest · {r.title} · 5 Dec</span>
        </span>
        <span className="block truncate font-heading text-body-emphasis font-bold md:text-h3">{r.champions.label} won it</span>
        <span className="block text-caption text-white/70 md:text-body">See the champions and the photos</span>
      </span>
      <ArrowRight className="h-5 w-5 max-[359px]:hidden flex-none text-white/70 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}
