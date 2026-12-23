'use client';

import Link from 'next/link';
import { Check } from 'lucide-react';
import { OwnerAlertsPrompt } from '@/components/owner/OwnerAlertsPrompt';
import { plainAsk } from '@/hooks/useMyApplication';
import type { ApplicationPhase, MyApplication } from '@/lib/api/ownerForm';
import { whatsappHref } from '@/constants/contact';
import { cn } from '@/lib/cn';

const STEPS = ['You send your café’s details', 'KHEL-O checks them', 'You’re approved and get your dashboard', 'Players can book you'] as const;
const AT: Record<ApplicationPhase, number> = { filling: 0, checking: 1, fix: 1, checking_fixes: 1, approved: 2, live: 4, rejected: 1 };

/** The same page an owner lands on every time, from the first sign-in until their dashboard opens in its place. */
export function MyCafeStatus({ mine }: { mine: MyApplication }) {
  const n = mine.fixes?.length ?? 0;
  const [title, line] = ({
    filling: ['Finish your café’s details', 'Your answers are saved. Carry on where you left off.'],
    checking: ['We’re checking your café', 'If we need anything, it shows here and we message you.'],
    fix: [n === 1 ? 'We need one thing from you' : `We need ${n} things from you`, `Send ${n === 1 ? 'it' : 'them'} and we check your café again.`],
    checking_fixes: ['We’re checking your changes', 'You’ve done your part. We message you as soon as we’ve looked.'],
    approved: ['You’re approved', 'Players see your café as Booking soon. We’re opening your dashboard and will message you.'],
    live: ['Your café is live', 'Players can book you now. We’re opening your dashboard and will message you.'],
    rejected: ['We couldn’t list your café', mine.reason || 'Message us and we’ll tell you why.'],
  } as Record<ApplicationPhase, [string, string]>)[mine.phase];
  const at = AT[mine.phase];
  const cta = mine.phase === 'fix' ? 'Do it now' : mine.phase === 'filling' ? 'Carry on' : mine.unsent ? 'Send my changes' : null;
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6 py-4" data-testid="my-cafe-status" data-phase={mine.phase}>
      <div>
        <p className="break-words text-body font-semibold text-text-secondary">{mine.cafeName}</p>
        <h1 className="font-heading text-[28px] font-bold leading-tight text-text-primary [text-wrap:balance]">{title}</h1>
        <p className="mt-2 text-body text-text-secondary">{line}</p>
        {mine.phase === 'fix' && <ul className="mt-4 divide-y divide-amber-200 rounded-2xl border border-amber-300 bg-amber-50 px-4">{(mine.fixes ?? []).map((f, k) => <li key={`${k}-${f}`} className="break-words py-3 text-body font-semibold text-amber-950">{plainAsk(f)}</li>)}</ul>}
        {mine.unsent && <p className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-body text-amber-950">You changed something after sending. Send it again so we can see it.</p>}
        {cta && mine.url && <Link href={mine.url} className="btn-depth mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-primary px-6 text-body font-bold text-white">{cta}</Link>}
      </div>
      {mine.phase !== 'rejected' && (
        <ol aria-label="Where your café is" className="flex flex-col">
          {STEPS.map((s, i) => {
            const done = i < at || (mine.phase === 'approved' && i === 2);
            const now = !done && i === at;
            return (
              <li key={s} aria-current={now ? 'step' : undefined} className="relative flex gap-3 pb-5 last:pb-0">
                {i < STEPS.length - 1 && <span aria-hidden className={cn('absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-0.5', done ? 'bg-emerald-600' : 'bg-border')} />}
                <span aria-hidden className={cn('grid h-7 w-7 flex-none place-items-center rounded-full border-2 text-caption font-bold', done ? 'border-emerald-600 bg-emerald-600 text-white' : now ? 'border-primary text-primary-dark' : 'border-border text-text-secondary')}>{done ? <Check className="h-4 w-4" /> : i + 1}</span>
                <span className={cn('pt-0.5 text-body', now ? 'font-bold text-text-primary' : done ? 'text-text-primary' : 'text-text-secondary')}>{s}{done && <span className="sr-only"> (done)</span>}</span>
              </li>
            );
          })}
        </ol>
      )}
      {mine.phase !== 'rejected' && <OwnerAlertsPrompt title="Know the moment we reply" line="Two taps and this phone tells you when we need something or you go live." />}
      <p className="text-body text-text-secondary">Question? <a className="inline-flex min-h-11 items-center font-semibold text-primary-dark underline" href={whatsappHref(`Hi KHEL-O, I have a question about my café ${mine.cafeName}.`)} target="_blank" rel="noopener noreferrer">WhatsApp us</a></p>
    </div>
  );
}
