import { CheckCircle2, Phone } from 'lucide-react';

/** How many calls the founder asks for each day. */
export const CALLS_A_DAY = 30;

/** Top of the intern's Today page: the daily call target and how far they are. Counts only calls they logged. */
export function DailyTarget({ calls }: { calls: number }) {
  const left = Math.max(0, CALLS_A_DAY - calls);
  return (
    <section aria-labelledby="daily-target" data-testid="daily-target" className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        {left ? <Phone className="mt-1 h-5 w-5 flex-none text-primary" aria-hidden /> : <CheckCircle2 className="mt-1 h-5 w-5 flex-none text-success" aria-hidden />}
        <div className="min-w-0 flex-1">
          <h2 id="daily-target" className="text-h3 text-text-primary">Target: at least {CALLS_A_DAY} calls a day</h2>
          <p className="text-body text-text-secondary">
            {left ? `${calls} done today, ${left} left. After each call, tap what happened so it is counted.` : `${calls} done today. You reached the target. Great work!`}
          </p>
        </div>
      </div>
      <div role="progressbar" aria-label="Calls done today" aria-valuemin={0} aria-valuemax={CALLS_A_DAY} aria-valuenow={Math.min(calls, CALLS_A_DAY)} className="mt-3 h-2 overflow-hidden rounded-full bg-surface">
        <div className={`h-full rounded-full ${left ? 'bg-primary' : 'bg-success'}`} style={{ width: `${Math.min(100, (calls / CALLS_A_DAY) * 100)}%` }} />
      </div>
    </section>
  );
}
