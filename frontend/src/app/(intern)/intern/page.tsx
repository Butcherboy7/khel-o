'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Phone } from 'lucide-react';
import { getToday } from '@/lib/api/acquisition';
import { Skeleton, StageBadge, btnPrimary, btnSoft } from '@/components/acquisition/bits';
import { HelpTip, useFirstVisitGuide } from '@/components/acquisition/Guide';
import { useAuthStore } from '@/store/authStore';

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <p className="font-heading text-price-lg text-text-primary">{n}</p>
      <p className="text-caption text-text-secondary">{label}</p>
    </div>
  );
}

export default function InternToday() {
  const { user } = useAuthStore();
  const q = useQuery({ queryKey: ['acq', 'today'], queryFn: getToday, staleTime: 15_000 });
  const t = q.data;
  const first = (user?.fullName ?? '').split(' ')[0];
  useFirstVisitGuide('welcome', !!t);

  if (q.isError) return <p className="rounded-2xl border border-error/30 bg-error/5 p-4 text-body text-error">We couldn’t load your day. <button className="underline" onClick={() => q.refetch()}>Try again</button></p>;
  if (!t) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40" /><Skeleton className="h-24" /></div>;

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-h1 text-text-primary">Hi {first || 'there'}</h1>
          <p className="text-body text-text-secondary">{t.assigned === 0 ? 'No cafés are assigned to you yet.' : `${t.notContacted} café${t.notContacted === 1 ? '' : 's'} still to call · ${t.assigned} assigned to you`}</p>
        </div>
        <HelpTip id="welcome" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-6">
          <section className="rounded-2xl border-2 border-primary/40 bg-primary/5 p-5" aria-label="Next café to call" data-tour="next">
            {t.next ? (
              <>
                <h2 className="text-h2 text-text-primary">Call {t.next.name}</h2>
                <p className="text-body text-text-secondary">{[t.next.area, t.next.city].filter(Boolean).join(', ')}</p>
                <p className="mt-2 text-body text-text-primary">{t.next.why}</p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Link href={`/intern/cafes/${t.next.id}`} className={`${btnPrimary} w-full sm:w-auto`} data-testid="next-cafe"><Phone className="h-4 w-4" /> Open and call</Link>
                </div>
              </>
            ) : (
              <>
                <h2 className="text-h2 text-text-primary">Nothing left to call</h2>
                <p className="mt-1 text-body text-text-secondary">Check Follow-ups, or ask your founder for more cafés.</p>
              </>
            )}
          </section>

          {t.stats.calls === 0 && (
            <section aria-label="How your day works" className="rounded-2xl border border-border bg-card p-4">
              <h2 className="text-h3 text-text-primary">How your day works</h2>
              <ol className="mt-2 space-y-2 text-body text-text-primary">
                <li><b>1.</b> Tap <b>Open and call</b> above.</li>
                <li><b>2.</b> Call the café. “What to say” is on the screen, in English or Hindi.</li>
                <li><b>3.</b> After the call, tap what happened. If they’re interested, fill in what they tell you.</li>
                <li><b>4.</b> Follow the red box at the top of the café until it says <b>Send for review</b>.</li>
              </ol>
              <p className="mt-2 text-caption text-text-secondary">Everything saves by itself. Not sure about something? Tap any <b>?</b> on the screen.</p>
            </section>
          )}

          {t.continue.length > 0 && (
            <section aria-label="Continue where you left off">
              <h2 className="mb-2 text-h3 text-text-primary">Continue where you left off</h2>
              <div className="space-y-2">
                {t.continue.map((c) => (
                  <Link key={c.id} href={`/intern/cafes/${c.id}`} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3 hover:bg-surface">
                    <div className="min-w-0 flex-1"><p className="truncate text-body font-semibold text-text-primary">{c.name}</p><p className="truncate text-caption text-text-secondary">{c.area}</p></div>
                    <StageBadge stage={c.stage} label={c.stageLabel} />
                    <ArrowRight className="h-4 w-4 text-text-secondary" aria-hidden />
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="space-y-6">
          <section aria-label="Today so far" data-tour="stats">
            <h2 className="mb-2 text-h3 text-text-primary">Today so far</h2>
            <div className="grid grid-cols-2 gap-3">
              <Stat n={t.stats.calls} label="Calls made" />
              <Stat n={t.stats.spoke} label="Spoke to someone" />
              <Stat n={t.stats.interested} label="Interested" />
              <Stat n={t.stats.infoCollected} label="Details collected" />
            </div>
          </section>

          <section className="grid gap-3" aria-label="Needs you">
            <Link href="/intern/follow-ups" data-tour="followups-link" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 hover:bg-surface">
              <div className="flex-1"><p className="text-body font-semibold text-text-primary">Follow-ups due</p><p className="text-caption text-text-secondary">{t.overdueCount > 0 ? `${t.overdueCount} overdue` : 'Nothing overdue'}</p></div>
              <span className={t.dueCount > 0 ? 'rounded-full bg-error px-2.5 py-0.5 text-caption font-bold text-white' : 'text-body text-text-secondary'}>{t.dueCount}</span>
            </Link>
            <Link href="/intern/cafes?stage=ready_for_review" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 hover:bg-surface">
              <div className="flex-1"><p className="text-body font-semibold text-text-primary">Waiting for founder review</p></div>
              <span className="text-body text-text-secondary">{t.readyForReview}</span>
            </Link>
            {t.practiceCafeId && <Link href={`/intern/cafes/${t.practiceCafeId}`} className={btnSoft} data-tour="practice">Try the Practice Café (nobody sees it)</Link>}
          </section>
        </div>
      </div>
    </div>
  );
}
