'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, CloudOff, Loader2, Send } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useAuthStore } from '@/store/authStore';
import {
  addCall, createTask, getHistory, getNext, getWorkspace, patchInternal, submitCafe, undoCall, withdrawCafe,
  type CallBody, type Workspace,
} from '@/lib/api/acquisition';
import { ApiError } from '@/lib/api/errors';
import { mergeListing, useDraft } from '@/lib/acquisition/draftStore';
import { Bar, Skeleton, StageBadge, btnPrimary, btnSoft, useToast } from './bits';
import { CallPanel } from './CallPanel';
import { ProfileForm } from './ProfileForm';
import { OwnerFormCard } from './OwnerFormCard';
import { OwnerStrip } from './OwnerStrip';
import { SetupsForm } from './SetupsForm';
import { PhotosForm } from './PhotosForm';
import { ConfirmForm } from './ConfirmForm';
import { InternalForm } from './InternalForm';
import { Checklist, History, PreviewCard, jump } from './SidePanel';
import { fmtWhen } from '@/lib/acquisition/words';
import { NextStep } from './NextStep';
import { HelpTip, useFirstVisitGuide } from './Guide';
import { isMobile, useOwnerWhatsApp } from './ContactButtons';

const SAVE_TEXT = { idle: 'Saves by itself as you type', dirty: 'Unsaved…', saving: 'Saving…', saved: 'All changes saved', offline: 'Offline: saved on this phone, will sync', conflict: 'Merging changes…', error: 'Couldn’t save. Retrying' } as const;

function Inner({ ws, refresh }: { ws: Workspace; refresh: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const me = useAuthStore((s) => s.user);
  const { toast, node } = useToast();
  const [tab, setTab] = useState<'work' | 'card' | 'history'>('work');
  const [meta, setMeta] = useState({ readiness: ws.readiness, stage: ws.record.stage, stageLabel: ws.record.stageLabel, reviewState: ws.record.reviewState, tasks: ws.tasks, interest: ws.record.interest });
  const [older, setOlder] = useState<Workspace['history']>([]);
  const [more, setMore] = useState(ws.history.length >= 8);
  const [hist, setHist] = useState(ws.history);
  const canEdit = ws.permissions.canEdit;

  const d = useDraft(ws.cafe.id, { draft: ws.draft, version: ws.record.draftVersion }, (r) => {
    setMeta((m) => ({ ...m, readiness: r.readiness, stage: r.stage, stageLabel: r.stageLabel, reviewState: r.reviewState }));
    qc.invalidateQueries({ queryKey: ['acq', 'cafes'] });
  }, canEdit);
  const eff = useMemo(() => mergeListing(ws.live, d.draft), [ws.live, d.draft]);
  const effWs = useMemo(() => ({ ...ws, effective: eff }), [ws, eff]);

  const refreshHistory = useCallback(async () => { const h = await getHistory(ws.cafe.id); setHist(h.items.slice(0, 8)); setMore(h.items.length > 8); setOlder(h.items.slice(8)); }, [ws.cafe.id]);

  const call = useMutation({
    mutationFn: (v: { body: CallBody; msg: string }) => addCall(ws.cafe.id, v.body),
    onSuccess: (r, v) => {
      setMeta((m) => ({ ...m, readiness: r.readiness, stage: r.stage, stageLabel: r.stageLabel, tasks: r.tasks, interest: r.interest }));
      toast(v.msg, 'ok', () => { void undoCall(r.logId).then(() => { refresh(); void refreshHistory(); }).catch((e: ApiError) => toast(e.message, 'bad')); });
      void refreshHistory();
      qc.invalidateQueries({ queryKey: ['acq'] });
      // They said yes: take the intern straight to the first thing still to fill in.
      if (v.body.kind === 'interested') {
        const first = r.readiness.levels.basic.checks.find((c) => !c.ok && c.key !== 'spoke');
        if (first) setTimeout(() => jump(first.key), 400);
      }
    },
    onError: (e: ApiError) => toast(e.message, 'bad'),
  });
  const remind = async (when: Date) => {
    try {
      const t = await createTask({ cafeId: ws.cafe.id, kind: 'callback', dueAt: when.toISOString(), note: 'Try calling again' });
      setMeta((m) => ({ ...m, tasks: [...m.tasks, t] }));
      qc.invalidateQueries({ queryKey: ['acq'] });
      toast(`Reminder set: ${fmtWhen(t.dueAt)}`);
    } catch (e) { toast((e as Error).message, 'bad'); }
  };
  const CALL_KINDS = ['no_answer', 'busy', 'switched_off', 'wrong_number', 'call_back', 'spoke_staff', 'spoke_owner', 'interested', 'not_interested', 'whatsapp_sent', 'ig_dm_sent', 'wa_requested', 'info_collected'];
  const lastCall = hist.find((h) => CALL_KINDS.includes(h.kind)) ?? null;
  const reminder = meta.tasks.filter((t) => t.status === 'open' && (t.kind === 'callback' || t.kind === 'other')).sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0] ?? null;
  const wa = useOwnerWhatsApp(ws.cafe.id, eff.profile.whatsapp || eff.profile.phone, () => void refreshHistory());
  useEffect(() => { if (wa.error) toast((wa.error as Error).message, 'bad'); }, [wa.error]);  // eslint-disable-line react-hooks/exhaustive-deps
  // A second number we found while researching the café, unless it is now the main one.
  const alt = (ws.record.research as { altPhone?: string; altPhoneFrom?: string });
  const last10 = (p?: string | null) => (p ?? '').replace(/\D/g, '').slice(-10);
  const altNumber = eff.profile.altPhone || alt.altPhone;
  const second = altNumber && last10(altNumber) !== last10(eff.profile.phone) ? { phone: altNumber, from: eff.profile.altPhone ? undefined : alt.altPhoneFrom } : null;
  const insta = (eff.profile.instagram || '').replace(/^@/, '') || null;
  // Coming from a Call button: "what happened?" is on screen when she hangs up.
  useEffect(() => { if (window.location.hash === '#sec-call') setTimeout(() => document.getElementById('sec-call')?.scrollIntoView({ block: 'start' }), 150); }, []);
  const internal = useCallback(async (body: Record<string, unknown>) => {
    try {
      const r = await patchInternal(ws.cafe.id, body);
      setMeta((m) => ({ ...m, readiness: r.readiness, stage: r.stage, stageLabel: r.stageLabel }));
      return r;
    } catch (e) { toast((e as Error).message, 'bad'); }
  }, [ws.cafe.id, toast]);

  const submit = useMutation({
    mutationFn: async () => {
      if (!(await d.saveNow())) throw new Error(d.errorText || 'Your latest changes haven’t saved yet. Check your connection and try again.');
      return submitCafe(ws.cafe.id);
    },
    onSuccess: () => { toast('Sent to your founder for review'); refresh(); qc.invalidateQueries({ queryKey: ['acq'] }); void refreshHistory(); },
    onError: (e: ApiError) => toast(e.message, 'bad'),
  });
  const withdraw = useMutation({ mutationFn: () => withdrawCafe(ws.cafe.id), onSuccess: () => { toast('Pulled back. You can edit again.'); refresh(); }, onError: (e: ApiError) => toast(e.message, 'bad') });

  const [finding, setFinding] = useState(false);
  const nextCafe = async () => {
    setFinding(true);
    try {
      await d.saveNow();
      const r = await getNext(ws.cafe.id);
      if (r.cafe) router.push(`/intern/cafes/${r.cafe.id}`);
      else toast('Nothing else to call right now. Check Follow-ups.');
    } catch (e) { toast((e as Error).message, 'bad'); } finally { setFinding(false); }
  };

  // "What's missing" items jump to the right form. On a phone the forms sit in the Work tab, so switch to it first.
  useEffect(() => {
    const go = (e: Event) => {
      const { id, key } = (e as CustomEvent<{ id: string; key: string }>).detail;
      setTab('work');
      setTimeout(() => {
        const el = document.getElementById(id);
        el?.dispatchEvent(new CustomEvent('acq-open'));
        setTimeout(() => {
          const box = document.querySelector<HTMLElement>(`[data-check="${key}"]`);
          if (box) { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); box.focus({ preventScroll: true }); }
          else el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      }, 60);
    };
    window.addEventListener('acq-jump', go);
    return () => window.removeEventListener('acq-jump', go);
  }, []);
  const undoLog = (l: { id: string }) => { void undoCall(l.id).then(() => { refresh(); void refreshHistory(); toast('Undone'); }).catch((e: ApiError) => toast(e.message, 'bad')); };

  // A walkthrough step on a phone may need the Checklist or History tab.
  useEffect(() => {
    const on = (e: Event) => setTab((e as CustomEvent<'work' | 'card' | 'history'>).detail);
    window.addEventListener('acq-tab', on);
    return () => window.removeEventListener('acq-tab', on);
  }, []);
  useFirstVisitGuide('cafe', true);

  const [error, setError] = useState('');
  useEffect(() => { if (error) { toast(error, 'bad'); setError(''); } }, [error, toast]);

  const r = meta.readiness;
  const ready = canEdit && r.basicReady && ['none', 'changes_requested', 'published', 'rejected'].includes(meta.reviewState);
  const waiting = meta.reviewState === 'submitted';
  const statusFor = (pct: number) => <span className={cn('rounded-full px-2 py-0.5 text-caption font-semibold', pct >= 100 ? 'bg-success/15 text-success' : 'bg-surface text-text-secondary')}>{pct >= 100 ? 'Done' : `${pct}%`}</span>;
  const unresolved = ws.record.reviewNotes.filter((n) => !n.resolved);
  const saveLabel = SAVE_TEXT[d.state];
  const missingCount = r.levels.basic.checks.filter((c) => !c.ok).length;

  const formSaveInternal = async (b: Record<string, unknown>) => { await internal(b); };

  return (
    <div className="space-y-4 pb-24 lg:pb-0">
      <div className="flex items-start gap-2 sm:gap-3">
        <Link href="/intern/cafes" aria-label="Back to my cafés" className="-ml-2 mt-0.5 rounded-lg p-2 hover:bg-surface"><ArrowLeft className="h-5 w-5" /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-h2 text-text-primary sm:text-h1">{eff.profile.name || ws.cafe.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <StageBadge stage={meta.stage} label={meta.stageLabel} />
            <span className="truncate text-caption text-text-secondary">{[eff.profile.area, eff.profile.city].filter(Boolean).join(', ')}</span>
          </div>
        </div>
        <button type="button" onClick={nextCafe} disabled={finding} aria-label="Next café" className={cn(btnSoft, 'px-3 sm:px-4')}><span className="hidden sm:inline">{finding ? 'Finding…' : 'Next café'}</span><ArrowRight className="h-4 w-4" /></button>
      </div>

      {!canEdit && ws.permissions.readOnlyReason && <p className="rounded-xl bg-warning/10 p-3 text-body text-text-primary" role="status">{ws.permissions.readOnlyReason}</p>}
      {waiting && <p className="rounded-xl bg-violet-500/10 p-3 text-body text-text-primary" role="status">Waiting for your founder to review. You can still log calls. <button className="font-semibold text-primary underline" onClick={() => withdraw.mutate()}>Pull it back to edit</button></p>}
      {meta.reviewState === 'changes_requested' && unresolved.length > 0 && (
        <div className="rounded-xl border border-error/30 bg-error/5 p-4" role="alert">
          <p className="text-body font-semibold text-error">Your founder asked for changes</p>
          <ul className="mt-1 list-disc pl-5 text-body text-text-primary">{unresolved.map((n) => <li key={n.id}><b>{n.field}:</b> {n.message}</li>)}</ul>
        </div>
      )}
      {ws.record.rejectionReason && <p className="rounded-xl bg-error/5 p-3 text-body text-text-primary">Not published: {ws.record.rejectionReason}</p>}

      <div className="sticky top-14 z-20 -mx-4 flex gap-1 border-b border-border bg-surface/95 px-4 py-2 backdrop-blur lg:hidden" role="tablist" aria-label="View">
        {([['work', 'Fill in'], ['card', missingCount ? `Missing (${missingCount})` : 'Checklist'], ['history', 'History']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('h-10 flex-1 rounded-lg text-caption font-semibold', tab === k ? 'bg-card text-text-primary shadow-sm' : 'text-text-secondary')}>{l}</button>
        ))}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)]">
        <div className={cn('space-y-4', tab !== 'work' && 'hidden lg:block')}>
          <NextStep readiness={r} phone={eff.profile.phone} interest={meta.interest} reviewState={meta.reviewState} canEdit={ready} unresolved={unresolved.length}
            sending={submit.isPending} onSend={() => submit.mutate()} onNext={nextCafe} finding={finding}
            last={lastCall ? { kind: lastCall.kind, at: lastCall.createdAt } : null} other={second ? { href: `tel:${second.phone}`, label: 'Call the second number' } : insta ? { href: `https://ig.me/m/${insta}`, label: 'Message on Instagram' } : null} reminder={reminder} onRemind={remind} onWhatsApp={isMobile(eff.profile.whatsapp || eff.profile.phone) ? () => wa.mutate() : undefined}
            form={formStage((ws.record.research as { ownerForm?: Record<string, string> }).ownerForm)} />
          <CallPanel cafeId={ws.cafe.id} onSent={() => void refreshHistory()} second={second} instagram={insta} script={{ cafe: eff.profile.name || ws.cafe.name, city: eff.profile.city || ws.cafe.city || '', me: (me?.fullName ?? '').split(' ')[0], votes: ws.demand.votes, open: r.levels.basic.checks.some((c) => c.key === 'spoke' && !c.ok) }} phone={eff.profile.phone} whatsapp={eff.profile.whatsapp} onPhone={canEdit ? (v) => d.update({ profile: { phone: v } }) : undefined} lastContactedAt={ws.internal.lastContactedAt} ownerName={ws.internal.ownerName} disabled={ws.record.isPractice ? false : false} busy={call.isPending} onLog={async (body, msg) => { try { await call.mutateAsync({ body, msg }); return true; } catch { return false; } }} />
          {!ws.record.isPractice && <OwnerStrip cafeId={ws.cafe.id} owner={ws.owner} isAdmin={!!ws.permissions.isAdmin} noIntern={!ws.record.assignedTo} />}
          {!ws.record.isPractice && <OwnerFormCard cafeId={ws.cafe.id} phone={eff.profile.phone} whatsapp={eff.profile.whatsapp} state={(ws.record.research as { ownerForm?: Parameters<typeof OwnerFormCard>[0]['state'] }).ownerForm} />}
          <ProfileForm eff={eff} canEdit={canEdit} update={d.update} status={statusFor(r.levels.basic.pct)} />
          <SetupsForm eff={eff} canEdit={canEdit} update={d.update} />
          <PhotosForm cafeId={ws.cafe.id} eff={eff} canEdit={canEdit} update={d.update} onError={(m) => toast(m, 'bad')} />
          <ConfirmForm eff={eff} canEdit={canEdit} update={d.update} />
          <InternalForm ws={ws} canEdit={true} save={formSaveInternal} />
        </div>

        <aside className={cn('space-y-4 lg:sticky lg:top-4', tab === 'work' && 'hidden lg:block')}>
          <div className={cn(tab === 'history' && 'hidden lg:block')}><PreviewCard ws={effWs} eff={eff} /></div>
          <div className={cn(tab === 'history' && 'hidden lg:block')}><Checklist readiness={r} /></div>
          <div className={cn(tab === 'card' && 'hidden lg:block')}>
            <History items={[...hist, ...older]} onUndo={undoLog} meId={me?.id} hasMore={more && older.length === 0} onMore={() => { void getHistory(ws.cafe.id).then((h) => { setOlder(h.items.slice(8)); setMore(false); }); }} />
          </div>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-16 z-30 border-t border-border bg-card/95 px-4 py-2 backdrop-blur lg:static lg:rounded-2xl lg:border lg:bg-card lg:px-4 lg:py-3" data-testid="submit-bar">
        <div className="mx-auto flex max-w-[1320px] items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-caption text-text-secondary" aria-live="polite">
              {d.state === 'saving' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : d.state === 'offline' ? <CloudOff className="h-3.5 w-3.5" /> : d.state === 'saved' ? <Check className="h-3.5 w-3.5 text-success" /> : null}
              <span data-testid="save-state" className={cn(d.state === 'error' && 'font-semibold text-error')}>{d.state === 'error' && d.errorText ? d.errorText : saveLabel}</span>
            </div>
            <div className="mt-1 flex items-center gap-2"><span className="text-caption font-semibold">{waiting ? 'Sent for review' : missingCount ? `${missingCount} thing${missingCount === 1 ? '' : 's'} left before you can send` : 'Ready to send'}</span><div className="hidden w-24 sm:block"><Bar pct={r.levels.basic.pct} label="Basic" /></div></div>
          </div>
          <HelpTip id="send" />
          <button type="button" className={btnPrimary} disabled={!ready || submit.isPending || d.state === 'saving'} onClick={() => submit.mutate()} data-testid="submit-review">
            <Send className="h-4 w-4" /> {submit.isPending ? 'Sending…' : meta.reviewState === 'changes_requested' ? 'Resend' : 'Send'}<span className="hidden sm:inline">&nbsp;for review</span>
          </button>
        </div>
      </div>
      {node}
    </div>
  );
}

export function WorkspaceView({ cafeId }: { cafeId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['acq', 'ws', cafeId], queryFn: () => getWorkspace(cafeId), staleTime: 0, refetchOnWindowFocus: false, retry: (n, e) => (e as ApiError).status !== 404 && n < 2 });
  const [gen, setGen] = useState(0);
  if (q.isError) {
    const e = q.error as ApiError;
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-6 text-center">
        <p className="text-h3 text-text-primary">{e.status === 404 ? 'That café isn’t on your list' : 'We couldn’t open that café'}</p>
        <p className="mt-1 text-body text-text-secondary">{e.status === 404 ? 'Ask your founder to assign it to you.' : e.message}</p>
        <div className="mt-4 flex justify-center gap-2"><Link href="/intern/cafes" className={btnSoft}>My cafés</Link>{e.status !== 404 && <button className={btnPrimary} onClick={() => q.refetch()}>Try again</button>}</div>
      </div>
    );
  }
  if (!q.data) return <div className="space-y-4"><Skeleton className="h-12 w-72" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;
  // Remount on refresh so the draft hook takes the fresh server version (after undo / withdraw / submit).
  return <Inner key={`${q.data.cafe.id}-${gen}`} ws={q.data} refresh={() => { qc.removeQueries({ queryKey: ['acq', 'ws', cafeId] }); void q.refetch().then(() => setGen((g) => g + 1)); }} />;
}

function formStage(st?: Record<string, string>): 'not_sent' | 'sent' | 'opened' | 'filled' {
  return st?.submittedAt ? 'filled' : st?.openedAt ? 'opened' : st?.sentAt ? 'sent' : 'not_sent';
}
