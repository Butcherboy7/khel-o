'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDiff, getWorkspace, publishCafe, rejectCafe, requestChanges } from '@/lib/api/acquisition';
import { ApiError } from '@/lib/api/errors';
import { Bar, Skeleton, StageBadge, btnPrimary, btnSoft, inputCls, useToast } from '@/components/acquisition/bits';
import { Checklist } from '@/components/acquisition/SidePanel';
import { cn } from '@/lib/cn';

const FIELDS = [['inventory', 'Setups'], ['pricing', 'Prices'], ['photos', 'Photos'], ['profile', 'Café details'], ['other', 'Something else']] as const;

export default function ReviewCafe({ params }: { params: Promise<{ cafeId: string }> }) {
  const { cafeId } = use(params);
  const qc = useQueryClient();
  const { toast, node } = useToast();
  const ws = useQuery({ queryKey: ['acq', 'ws', cafeId], queryFn: () => getWorkspace(cafeId), staleTime: 0 });
  const diff = useQuery({ queryKey: ['acq', 'diff', cafeId], queryFn: () => getDiff(cafeId), staleTime: 0 });
  const [excluded, setExcluded] = useState<string[]>([]);
  const [notes, setNotes] = useState<{ field: string; message: string }[]>([]);
  const [draft, setDraft] = useState({ field: 'inventory', message: '' });
  const [reject, setReject] = useState<null | { reason: string; not: boolean }>(null);
  const done = () => { qc.invalidateQueries({ queryKey: ['acq'] }); };
  const pub = useMutation({ mutationFn: () => publishCafe(cafeId, diff.data!.draftVersion, excluded), onSuccess: (r) => { toast(`Published: ${r.published.sections.join(', ') || 'no changes'}`); done(); }, onError: (e: ApiError) => toast(e.message, 'bad') });
  const rc = useMutation({ mutationFn: () => requestChanges(cafeId, notes), onSuccess: () => { toast('Sent back to the intern'); setNotes([]); done(); }, onError: (e: ApiError) => toast(e.message, 'bad') });
  const rj = useMutation({ mutationFn: () => rejectCafe(cafeId, reject!.reason, reject!.not), onSuccess: () => { toast('Marked not published'); setReject(null); done(); }, onError: (e: ApiError) => toast(e.message, 'bad') });

  if (!ws.data || !diff.data) return <div className="space-y-3"><Skeleton className="h-10 w-72" /><Skeleton className="h-64" /></div>;
  const w = ws.data;
  const state = w.record.reviewState;
  const photos = w.effective.photos;
  const canAct = state === 'submitted' || state === 'approved';
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/acquisition/review" className="text-body text-primary underline">Review queue</Link>
        <h1 className="flex-1 text-h1">{w.cafe.name}</h1>
        <StageBadge stage={w.record.stage} label={w.record.stageLabel} />
        <Link className={btnSoft} href={`/intern/cafes/${cafeId}`}>Open workspace</Link>
      </div>
      <p className="text-body text-text-secondary">{[w.cafe.area, w.cafe.city].filter(Boolean).join(', ')} · Intern: {w.record.assignedToName || 'unassigned'} · Review state: <b>{state}</b></p>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <section className="rounded-2xl border border-border bg-card p-4" aria-label="What will change">
            <h2 className="mb-3 text-h3">What publishing will change</h2>
            {diff.data.diff.length === 0 ? <p className="text-body text-text-secondary">No changes. The live café already matches.</p> : (
              <ul className="space-y-1.5" data-testid="diff">{diff.data.diff.map((l, i) => (
                <li key={i} className="flex gap-2 text-body"><span className={cn('mt-0.5 w-14 flex-shrink-0 text-caption font-bold uppercase', l.kind === 'add' ? 'text-success' : l.kind === 'remove' ? 'text-error' : l.kind === 'note' ? 'text-warning' : 'text-primary')}>{l.kind}</span><span><b className="text-caption text-text-secondary">{l.section} </b>{l.text}</span></li>
              ))}</ul>
            )}
          </section>
          <section className="rounded-2xl border border-border bg-card p-4" aria-label="Photos">
            <h2 className="mb-3 text-h3">Photos</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{photos.map((p) => {
              const off = excluded.includes(p.url) || p.source === 'permission_pending';
              return (
                <div key={p.url} className={cn('overflow-hidden rounded-xl border', off ? 'border-warning/60 opacity-60' : 'border-border')}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.category} className="aspect-[4/3] w-full object-cover" />
                  <div className="p-2 text-caption"><p className="font-semibold">{p.category}{p.cover ? ' · cover' : ''}</p><p className="text-text-secondary">{p.source?.replace(/_/g, ' ') ?? 'no source'}</p>
                    {p.source !== 'permission_pending' && !p.live && <label className="mt-1 flex items-center gap-1"><input type="checkbox" checked={excluded.includes(p.url)} onChange={(e) => setExcluded(e.target.checked ? [...excluded, p.url] : excluded.filter((x) => x !== p.url))} /> Hold back</label>}</div>
                </div>
              );
            })}</div>
          </section>
          {w.record.reviewNotes.length > 0 && <section className="rounded-2xl border border-border bg-card p-4"><h2 className="mb-2 text-h3">Earlier review notes</h2><ul className="space-y-1">{w.record.reviewNotes.map((n) => <li key={n.id} className="text-body"><b>{n.field}</b>: {n.message} <span className="text-caption text-text-secondary">({n.resolved ? 'resolved' : 'open'})</span></li>)}</ul></section>}
        </div>

        <div className="space-y-5">
          <Checklist readiness={w.readiness} />
          <section className="space-y-3 rounded-2xl border border-border bg-card p-4" aria-label="Decide">
            <h2 className="text-h3">Decide</h2>
            <button type="button" className={cn(btnPrimary, 'w-full')} disabled={!canAct || pub.isPending} onClick={() => pub.mutate()} data-testid="publish">{pub.isPending ? 'Publishing…' : 'Publish to KHEL-O'}</button>
            {!canAct && <p className="text-caption text-text-secondary">Only cafés that have been sent for review can be published.</p>}
            <div className="border-t border-border pt-3">
              <p className="mb-2 text-caption font-semibold">Ask for changes</p>
              {notes.map((n, i) => <p key={i} className="mb-1 flex justify-between text-body"><span><b>{n.field}</b>: {n.message}</span><button onClick={() => setNotes(notes.filter((_, j) => j !== i))} aria-label="Remove note">✕</button></p>)}
              <div className="grid grid-cols-[110px_1fr_auto] gap-2">
                <select aria-label="Which part" className={inputCls} value={draft.field} onChange={(e) => setDraft({ ...draft, field: e.target.value })}>{FIELDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                <input aria-label="What to fix" className={inputCls} value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} placeholder="What should they fix?" />
                <button className={btnSoft} disabled={!draft.message.trim()} onClick={() => { setNotes([...notes, draft]); setDraft({ ...draft, message: '' }); }}>Add</button>
              </div>
              <button className={cn(btnSoft, 'mt-2 w-full')} disabled={!canAct || notes.length === 0 || rc.isPending} onClick={() => rc.mutate()}>Send back to the intern</button>
            </div>
            <div className="border-t border-border pt-3">
              {reject ? (
                <div className="space-y-2"><input aria-label="Reason" className={inputCls} value={reject.reason} onChange={(e) => setReject({ ...reject, reason: e.target.value })} placeholder="Why not?" />
                  <label className="flex items-center gap-2 text-body"><input type="checkbox" checked={reject.not} onChange={(e) => setReject({ ...reject, not: e.target.checked })} /> Also mark the café “not interested”</label>
                  <div className="flex gap-2"><button className={btnSoft} onClick={() => setReject(null)}>Cancel</button><button className={cn(btnPrimary, 'flex-1 !bg-error')} disabled={!reject.reason.trim() || rj.isPending} onClick={() => rj.mutate()}>Confirm: don’t publish</button></div></div>
              ) : <button className={cn(btnSoft, 'w-full text-error')} disabled={!canAct} onClick={() => setReject({ reason: '', not: false })}>Don’t publish…</button>}
            </div>
          </section>
          <div className="rounded-2xl border border-border bg-card p-4"><p className="mb-1 text-caption font-semibold">Basic {w.readiness.levels.basic.pct}% · Verified {w.readiness.levels.verified.pct}%</p><Bar pct={w.readiness.levels.verified.pct} /></div>
        </div>
      </div>
      {node}
    </div>
  );
}
