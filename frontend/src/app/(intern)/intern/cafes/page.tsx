'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { addCafe, getCafes, STAGES } from '@/lib/api/acquisition';
import { ApiError } from '@/lib/api/errors';
import { Bar, Empty, Field, Skeleton, StageBadge, btnPrimary, btnSoft, inputCls, useToast } from '@/components/acquisition/bits';
import { ago, fmtWhen } from '@/lib/acquisition/words';
import { HelpTip } from '@/components/acquisition/Guide';
import { cn } from '@/lib/cn';

function AddCafe({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', area: '', city: 'Hyderabad', phone: '', mapsUrl: '', instagram: '' });
  const [dups, setDups] = useState<{ id: string; name: string; area?: string; why?: string; assignedToName?: string; mine?: boolean; live?: boolean }[] | null>(null);
  const [err, setErr] = useState('');
  const m = useMutation({
    mutationFn: (force: boolean) => addCafe({ name: f.name, area: f.area, city: f.city, phone: f.phone || undefined, mapsUrl: f.mapsUrl || undefined, instagram: f.instagram || undefined, force }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['acq'] }); router.push(`/intern/cafes/${r.id}`); },
    onError: (e: ApiError) => {
      if (e.status === 409 && Array.isArray(e.details)) setDups(e.details as never);
      else setErr(e.message);
    },
  });
  const ok = f.name.trim().length >= 2 && f.area.trim().length >= 2 && f.city.trim().length >= 2;
  return (
    <div className="fixed inset-0 z-[75] flex items-end justify-center bg-black/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Add a café">
      <div className="max-h-[90vh] w-full max-w-md overflow-auto rounded-2xl bg-card p-5 shadow-xl">
        <h2 className="text-h2 text-text-primary">Add a café</h2>
        <p className="text-caption text-text-secondary">We check it isn’t already on KHEL-O first.</p>
        {dups ? (
          <div className="mt-4 space-y-3">
            <p className="rounded-xl bg-warning/10 p-3 text-body text-text-primary">This looks like a café we already have:</p>
            {dups.map((d) => (
              <Link key={d.id} href={`/intern/cafes/${d.id}`} className="block rounded-xl border border-border p-3 hover:bg-surface">
                <p className="text-body font-semibold">{d.name}</p><p className="text-caption text-text-secondary">{[d.area, d.why, d.mine ? 'already yours' : d.assignedToName ? `with ${d.assignedToName}` : '', d.live ? 'already live on KHEL-O' : ''].filter(Boolean).join(' · ')}</p>
              </Link>
            ))}
            <div className="flex gap-2"><button className={btnSoft} onClick={() => setDups(null)}>Go back</button><button className={cn(btnPrimary, 'flex-1')} onClick={() => m.mutate(true)} disabled={m.isPending}>It’s a different café, add it</button></div>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <Field label="Café name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Area"><input className={inputCls} value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder="Kompally" /></Field>
              <Field label="City"><input className={inputCls} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
            </div>
            <Field label="Phone (optional)"><input className={inputCls} inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="98765 43210" /></Field>
            <Field label="Google Maps link (optional)"><input className={inputCls} value={f.mapsUrl} onChange={(e) => setF({ ...f, mapsUrl: e.target.value })} /></Field>
            <Field label="Instagram (optional)"><input className={inputCls} value={f.instagram} onChange={(e) => setF({ ...f, instagram: e.target.value })} placeholder="@handle" /></Field>
            {err && <p className="text-caption text-error" role="alert">{err}</p>}
            <div className="flex gap-2"><button className={btnSoft} onClick={onClose}>Cancel</button><button className={cn(btnPrimary, 'flex-1')} disabled={!ok || m.isPending} onClick={() => { setErr(''); m.mutate(false); }}>{m.isPending ? 'Adding…' : 'Add café'}</button></div>
          </div>
        )}
      </div>
    </div>
  );
}

function List() {
  const sp = useSearchParams();
  const router = useRouter();
  const stage = sp.get('stage') ?? '';
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [sort, setSort] = useState('priority');
  const [adding, setAdding] = useState(false);
  const { node } = useToast();
  const [term, setTerm] = useState(q);
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const res = useQuery({ queryKey: ['acq', 'cafes', stage, term, sort], queryFn: () => getCafes({ stage: stage || undefined, q: term || undefined, sort }), placeholderData: (p) => p });
  const d = res.data;
  const setStage = (s: string) => router.replace(s ? `/intern/cafes?stage=${s}` : '/intern/cafes', { scroll: false });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-h1 text-text-primary">My cafés</h1>
        <HelpTip id="cafes" />
        <button className={btnPrimary} onClick={() => setAdding(true)} data-tour="add-cafe"><Plus className="h-4 w-4" /> Add café</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[200px] flex-1" data-tour="search">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-text-secondary" aria-hidden />
          <input aria-label="Search cafés" className={cn(inputCls, 'pl-9')} placeholder="Search name, area or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select aria-label="Sort" className={cn(inputCls, 'w-full sm:w-auto')} value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="priority">Most important first</option><option value="recent">Recently updated</option><option value="oldest_contact">Longest since contact</option><option value="name">Name A–Z</option>
        </select>
      </div>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0" role="tablist" aria-label="Filter by stage" data-tour="stages">
        <button role="tab" aria-selected={!stage} onClick={() => setStage('')} className={cn('whitespace-nowrap rounded-full border px-3 py-1.5 text-caption font-semibold', !stage ? 'border-primary bg-primary text-white' : 'border-border bg-card')}>All {d ? `(${d.allCount})` : ''}</button>
        {STAGES.map((s) => (
          <button key={s.value} role="tab" aria-selected={stage === s.value} onClick={() => setStage(s.value)} className={cn('whitespace-nowrap rounded-full border px-3 py-1.5 text-caption font-semibold', stage === s.value ? 'border-primary bg-primary text-white' : 'border-border bg-card')}>
            {s.label} {d?.stageCounts[s.value] ? `(${d.stageCounts[s.value]})` : ''}
          </button>
        ))}
      </div>

      {res.isError && !d ? <p className="rounded-2xl border border-error/30 bg-error/5 p-4 text-body text-error">We couldn’t load your cafés. <button className="underline" onClick={() => res.refetch()}>Try again</button></p>
        : !d ? <div className="space-y-2"><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
        : d.items.length === 0 ? <Empty title={q || stage ? 'No cafés match' : 'No cafés yet'} body={q || stage ? 'Try a different search or filter.' : 'Your founder will assign cafés to you. You can also add one yourself.'} />
        : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="cafe-list">
            {d.items.map((c, idx) => (
              <li key={c.id} data-tour={idx === 0 ? 'cafe-card' : undefined}>
                <Link href={`/intern/cafes/${c.id}`} className="block rounded-2xl border border-border bg-card p-4 hover:bg-surface">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-h3 text-text-primary">{c.name}{c.isPractice ? ' (practice)' : ''}</p>
                      <p className="truncate text-caption text-text-secondary">{[c.area, c.city].filter(Boolean).join(', ')}</p>
                    </div>
                    <StageBadge stage={c.stage} label={c.stageLabel} />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div><p className="mb-1 text-caption text-text-secondary">Basic {c.basicPct}%</p><Bar pct={c.basicPct} label={`${c.name} basic`} /></div>
                    <div><p className="mb-1 text-caption text-text-secondary">Verified {c.verifiedPct}%</p><Bar pct={c.verifiedPct} label={`${c.name} verified`} /></div>
                  </div>
                  <p className="mt-3 text-caption text-text-secondary">
                    Last contact {ago(c.lastContactedAt)}{c.nextFollowUp ? ` · next ${fmtWhen(c.nextFollowUp)}` : ''}{c.demand > 0 ? ` · ${c.demand} gamers asking` : ''}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      {adding && <AddCafe onClose={() => setAdding(false)} />}
      {node}
    </div>
  );
}

export default function InternCafes() {
  return <Suspense fallback={<Skeleton className="h-40" />}><List /></Suspense>;
}
