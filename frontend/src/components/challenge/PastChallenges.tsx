import Link from 'next/link';
import { ArrowRight, Trophy } from 'lucide-react';
import { VALORANT_RESULT } from '@/challenges/valorant-5v5-xqz-result';
import { cn } from '@/lib/cn';

/** The two challenges KHEL-O has run, and what happened. Facts only. */
export const PAST_CHALLENGES = [
  {
    key: 'valorant',
    title: 'Valorant 5v5 at XQZ',
    when: 'Sat 5 Dec 2026 · XQZ Gaming Cafe, Gachibowli',
    what: `Teams of five played a full bracket. ${VALORANT_RESULT.champions.label} won it, ${VALORANT_RESULT.runnersUp.label} were runners-up.`,
    href: '/valorant',
    cta: 'See the champions',
    photo: VALORANT_RESULT.champions.small,
    alt: VALORANT_RESULT.champions.alt,
  },
  {
    key: 'tekken',
    title: 'Tekken Challenge #01',
    when: 'Sun 1 Nov 2026 · AdamsDen, Hyderabad',
    what: 'Our first challenge: a one-on-one Tekken bracket on PS5, with a prize for the winner.',
    href: '/challenge/tekken-01',
    cta: 'See how it went',
    photo: null,
    alt: '',
  },
] as const;

export function PastChallenges({ tone = 'light', className }: { tone?: 'light' | 'dark'; className?: string }) {
  const dark = tone === 'dark';
  return (
    <section aria-label="Past challenges" className={cn('flex flex-col gap-3', className)}>
      <h2 className={cn('font-heading text-h3 font-bold', dark ? 'text-[#F4F1EC]' : 'text-text-primary')}>The challenges so far</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {PAST_CHALLENGES.map((c) => (
          <Link
            key={c.key}
            href={c.href}
            className={cn('group flex gap-3 overflow-hidden rounded-2xl p-2.5', dark ? 'bg-white/[0.06] ring-1 ring-white/10' : 'border border-border bg-card shadow-card')}
          >
            {c.photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- static photo from /public
              <img src={c.photo} alt={c.alt} loading="lazy" className="h-24 w-24 flex-none rounded-xl object-cover" />
            ) : (
              <span className="flex h-24 w-24 flex-none items-center justify-center rounded-xl bg-secondary text-white"><Trophy className="h-7 w-7" aria-hidden /></span>
            )}
            <span className="min-w-0 flex-1">
              <span className={cn('block font-heading text-body-emphasis font-bold', dark ? 'text-[#F4F1EC]' : 'text-text-primary')}>{c.title}</span>
              <span className={cn('block text-caption', dark ? 'text-white/60' : 'text-text-secondary')}>{c.when}</span>
              <span className={cn('mt-1 block text-caption', dark ? 'text-white/80' : 'text-text-primary')}>{c.what}</span>
              <span className="mt-1 inline-flex items-center gap-1 text-caption font-bold text-primary-dark">{c.cta} <ArrowRight className="h-3.5 w-3.5" aria-hidden /></span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
