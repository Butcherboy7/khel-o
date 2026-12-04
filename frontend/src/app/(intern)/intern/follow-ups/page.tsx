'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Phone } from 'lucide-react';
import { getTasks, patchTask, type Task } from '@/lib/api/acquisition';
import { Empty, Skeleton, btnPrimary, btnSmall, useToast } from '@/components/acquisition/bits';
import { cn } from '@/lib/cn';
import { fmtWhen } from '@/lib/acquisition/words';
import { HelpTip } from '@/components/acquisition/Guide';

const TITLES: Record<string, string> = { overdue: 'Overdue', today: 'Today', tomorrow: 'Tomorrow', week: 'This week', later: 'Later', waitingOwner: 'Waiting for the owner', waitingFounder: 'Waiting for your founder' };
const KIND: Record<string, string> = { callback: 'Call back', promised_info: 'Owner promised info', awaiting_photos: 'Get the photos', instagram_reply: 'Instagram reply', awaiting_review: 'Waiting for review', fix_changes: 'Fix and resubmit', other: 'To do' };

export default function FollowUps() {
  const qc = useQueryClient();
  const router = useRouter();
  const { toast, node } = useToast();
  const q = useQuery({ queryKey: ['acq', 'tasks'], queryFn: () => getTasks('mine') });
  const act = useMutation({
    mutationFn: (v: { t: Task; body: Parameters<typeof patchTask>[1]; msg: string }) => patchTask(v.t.id, v.body),
    onSuccess: (_r, v) => { qc.invalidateQueries({ queryKey: ['acq'] }); toast(v.msg); },
    onError: (e: Error) => toast(e.message, 'bad'),
  });
  const snooze = (t: Task, days: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(11, 0, 0, 0); act.mutate({ t, body: { dueAt: d.toISOString() }, msg: days === 1 ? 'Moved to tomorrow' : `Moved ${days} days` }); };

  if (q.isError) return <p className="rounded-2xl border border-error/30 bg-error/5 p-4 text-body text-error">We couldn’t load your follow-ups. <button className="underline" onClick={() => q.refetch()}>Try again</button></p>;
  if (!q.data) return <div className="space-y-3"><Skeleton className="h-10 w-48" /><Skeleton /><Skeleton /></div>;
  const groups = Object.entries(q.data.groups).filter(([, v]) => v.length);
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2"><h1 className="flex-1 text-h1 text-text-primary">Follow-ups</h1><HelpTip id="followups" /></div>
      {groups.length === 0 && <Empty title="You’re all caught up" body="When you tell us someone asked to be called back, it shows up here." />}
      {groups.map(([k, tasks]) => (
        <section key={k} aria-label={TITLES[k]}>
          <h2 className={`mb-2 text-h3 ${k === 'overdue' ? 'text-error' : 'text-text-primary'}`}>{TITLES[k]} <span className="text-text-secondary">({tasks.length})</span></h2>
          <ul className="space-y-2">
            {tasks.map((t) => (
              <li key={t.id} data-tour="task" className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/intern/cafes/${t.cafeId}`} className="block truncate text-body font-semibold text-text-primary hover:underline">{t.cafeName}</Link>
                  <p className="text-caption text-text-secondary">{KIND[t.kind] ?? t.kind} · {fmtWhen(t.dueAt)}{t.note ? ` · ${t.note}` : ''}</p>
                </div>
                <div className="flex w-full gap-2 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none" data-tour="task-done">
                  {t.phone && k !== 'waitingFounder' && <a href={`tel:${t.phone}`} onClick={() => router.push(`/intern/cafes/${t.cafeId}`)} className={cn(btnPrimary, 'h-9 px-3 text-caption')} aria-label={`Call ${t.cafeName ?? 'the café'}`}><Phone className="h-3.5 w-3.5" /> Call</a>}
                  <Link href={`/intern/cafes/${t.cafeId}`} className={btnSmall}>Open</Link>
                  {k !== 'waitingFounder' && <button className={btnSmall} disabled={act.isPending && act.variables?.t.id === t.id} onClick={() => snooze(t, 1)}>Tomorrow</button>}
                  {k !== 'waitingFounder' && <button className={btnSmall} disabled={act.isPending && act.variables?.t.id === t.id} onClick={() => act.mutate({ t, body: { status: 'done' }, msg: 'Marked done' })}><Check className="h-3.5 w-3.5" /> Done</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {node}
    </div>
  );
}
