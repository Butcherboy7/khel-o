'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, XCircle } from 'lucide-react';
import { getToday } from '@/lib/api/acquisition';
import { CallList } from '@/components/acquisition/CallList';
import { OwnerJobs, OwnerPopup } from '@/components/acquisition/OwnerJobs';
import { DailyTarget } from '@/components/acquisition/DailyTarget';
import { CallAndFill, HighPriority } from '@/components/acquisition/HighPriority';
import { OwnerAlertsPrompt } from '@/components/owner/OwnerAlertsPrompt';
import { PhoneFold, Skeleton, btnSoft } from '@/components/acquisition/bits';
import { HelpTip, useFirstVisitGuide } from '@/components/acquisition/Guide';
import { ShareOwnerLink } from '@/components/acquisition/ShareOwnerLink';
import { useAuthStore } from '@/store/authStore';

export default function InternToday() {
  const { user } = useAuthStore();
  const q = useQuery({ queryKey: ['acq', 'today'], queryFn: getToday, staleTime: 15_000 });
  const t = q.data;
  const first = (user?.fullName ?? '').split(' ')[0];
  useFirstVisitGuide('welcome', !!t);
  const decisions = t?.decisions ?? [];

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

      {t.assigned > 0 && <DailyTarget calls={t.stats.calls} />}
      <HighPriority />
      <CallAndFill />
      {t.dueCount > 0 && (
        <Link href="/intern/follow-ups" data-tour="followups-link" className="flex min-h-14 items-center gap-3 rounded-2xl border border-error/40 bg-card px-4 hover:bg-surface">
          <span className="flex-1 text-body font-semibold text-text-primary">Call back {t.dueCount} café{t.dueCount === 1 ? '' : 's'} today</span>
          <ArrowRight className="h-5 w-5 flex-none text-text-secondary" aria-hidden />
        </Link>
      )}
      <OwnerJobs limit={3} />
      <OwnerPopup />
      <CallList has={t.assigned > 0} />
      <OwnerAlertsPrompt title="Know the moment there’s work" line="Turn on notifications and this phone tells you when an owner needs a message." />

      {decisions.length > 0 && (
        <section aria-label="Your founder's decisions" className="rounded-2xl border border-border bg-card p-4" data-tour="decisions">
          <h2 className="text-h3 text-text-primary">Your founder decided</h2>
          <ul className="mt-2 space-y-2">
            {decisions.map((c) => (
              <li key={c.id}>
                <Link href={`/intern/cafes/${c.id}`} className="flex min-w-0 items-center gap-3 rounded-xl border border-border p-3 hover:bg-surface">
                  {c.result === 'published'
                    ? <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-success" aria-hidden />
                    : <XCircle className="h-5 w-5 flex-shrink-0 text-error" aria-hidden />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body font-semibold text-text-primary">{c.name}</p>
                    <p className="line-clamp-2 text-caption text-text-secondary">{c.result === 'published' ? 'Published. Players can now find this café.' : `Not published${c.reason ? `: ${c.reason}` : ''}`}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 flex-shrink-0 text-text-secondary" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Today so far" data-tour="stats">
        <h2 className="mb-2 text-h3 text-text-primary">Today so far</h2>
        <dl className="grid grid-cols-4 divide-x divide-border rounded-2xl border border-border bg-card py-3 text-center">
          {([[t.stats.calls, 'Calls'], [t.stats.spoke, 'Spoke'], [t.stats.interested, 'Interested'], [t.readyForReview, 'With founder']] as const).map(([n, label]) => (
            <div key={label} className="flex flex-col-reverse px-1"><dt className="text-caption text-text-secondary">{label}</dt><dd className="font-data text-h2 text-text-primary">{n}</dd></div>
          ))}
        </dl>
      </section>

      <div className="grid items-start gap-3 lg:grid-cols-2">
        <div data-tour="owner-link">
          <PhoneFold title="Link for any café owner">
            <p className="mb-3 text-caption text-text-secondary">Send this to an owner who isn’t on your list. They fill it themselves, and the café comes to you.</p>
            <ShareOwnerLink internId={user?.id} />
          </PhoneFold>
        </div>
        <PhoneFold title="How your day works">
          <ol className="space-y-2 text-body text-text-primary">
            <li><b>1.</b> Tap the red <b>Call</b> on number 1. The café opens with what to say.</li>
            <li><b>2.</b> After the call, tap what happened.</li>
            <li><b>3.</b> They said yes? Tap the green <b>WhatsApp</b>. The form link is already typed. Just press send.</li>
            <li><b>4.</b> When the owner fills it, your founder checks it. We tell you if something is missing.</li>
          </ol>
          {t.practiceCafeId && <Link href={`/intern/cafes/${t.practiceCafeId}`} className={`${btnSoft} mt-3 w-full`} data-tour="practice">Try the Practice Café (nobody sees it)</Link>}
        </PhoneFold>
      </div>
    </div>
  );
}
