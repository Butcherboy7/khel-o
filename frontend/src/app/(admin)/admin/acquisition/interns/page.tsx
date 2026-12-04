'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { assignCafes, createIntern, getCafes, getInterns, importCsv, setInternActive, exportUrl, type ImportResult, type Range } from '@/lib/api/acquisition';
import { ApiError } from '@/lib/api/errors';
import { apiClient } from '@/lib/api/client';
import { Field, Skeleton, StageBadge, btnPrimary, btnSmall, btnSoft, inputCls, useToast } from '@/components/acquisition/bits';
import { cn } from '@/lib/cn';

const RANGES: [Range, string][] = [['today', 'Today'], ['week', '7 days'], ['month', '30 days'], ['all', 'All time']];

export default function Interns() {
  const qc = useQueryClient();
  const { toast, node } = useToast();
  const [range, setRange] = useState<Range>('week');
  const [add, setAdd] = useState({ fullName: '', email: '' });
  const [created, setCreated] = useState<{ email: string; temporaryPassword: string | null; existingAccount?: boolean } | null>(null);
  const [pick, setPick] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const [csv, setCsv] = useState('');
  const [prev, setPrev] = useState<ImportResult | null>(null);
  const interns = useQuery({ queryKey: ['acq', 'interns', range], queryFn: () => getInterns(range) });
  const pool = useQuery({ queryKey: ['acq', 'cafes', 'pool'], queryFn: () => getCafes({ assigned: 'none', pageSize: 200, sort: 'priority' }) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['acq'] });
  const mk = useMutation({ mutationFn: () => createIntern(add), onSuccess: (r) => { setCreated(r); setAdd({ fullName: '', email: '' }); refresh(); }, onError: (e: ApiError) => toast(e.message, 'bad') });
  const asg = useMutation({ mutationFn: () => assignCafes({ cafeIds: pick, internId: target || null }), onSuccess: (r) => { toast(`${r.updated} café${r.updated === 1 ? '' : 's'} assigned`); setPick([]); refresh(); }, onError: (e: ApiError) => toast(e.message, 'bad') });
  const act = useMutation({ mutationFn: (v: { id: string; on: boolean }) => setInternActive(v.id, v.on), onSuccess: refresh, onError: (e: ApiError) => toast(e.message, 'bad') });
  const imp = useMutation({ mutationFn: (apply: boolean) => importCsv(csv, apply, target || undefined), onSuccess: (r) => { setPrev(r); if (r.applied) { toast('Imported'); refresh(); } }, onError: (e: ApiError) => toast(e.message, 'bad') });
  const download = async () => { const r = await apiClient.get(exportUrl, { responseType: 'blob' }); const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = 'acquisition.csv'; a.click(); };
  const list = interns.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/acquisition" className="text-body text-primary underline">Acquisition</Link>
        <h1 className="flex-1 text-h1">Interns and cafés</h1>
        <div className="flex gap-1 rounded-xl bg-surface p-1">{RANGES.map(([k, l]) => <button key={k} onClick={() => setRange(k)} aria-pressed={range === k} className={cn('h-9 rounded-lg px-3 text-caption font-semibold', range === k ? 'bg-card shadow-sm' : 'text-text-secondary')}>{l}</button>)}</div>
        <button className={btnSoft} onClick={download}>Export CSV</button>
      </div>

      <section className="overflow-x-auto rounded-2xl border border-border bg-card" aria-label="Interns">
        {!interns.data ? <Skeleton className="h-32" /> : (
          <table className="w-full min-w-[820px] text-left text-body">
            <thead className="text-caption text-text-secondary"><tr>{['Intern', 'Cafés', 'Calls', 'Reached', 'Interested', 'Info', 'Sent', 'Published', 'Follow-ups on time', ''].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
            <tbody>{list.length === 0 && <tr><td colSpan={10} className="px-3 py-6 text-center text-text-secondary">No interns yet. Add one below.</td></tr>}
              {list.map((i) => (
                <tr key={i.id} className="border-t border-border">
                  <td className="px-3 py-2"><b>{i.name}</b><br /><span className="text-caption text-text-secondary">{i.email}{i.isActive ? '' : ' · inactive'}</span></td>
                  <td className="px-3 py-2">{i.assigned}</td><td className="px-3 py-2">{i.callsAttempted}</td>
                  <td className="px-3 py-2">{i.connected} <span className="text-caption text-text-secondary">({i.connectRate}%)</span></td>
                  <td className="px-3 py-2">{i.interested} <span className="text-caption text-text-secondary">({i.interestRate}%)</span></td>
                  <td className="px-3 py-2">{i.infoCollected}</td><td className="px-3 py-2">{i.submitted}</td><td className="px-3 py-2">{i.published}</td>
                  <td className="px-3 py-2">{i.followUpsOnTime}/{i.followUpsDue}</td>
                  <td className="px-3 py-2"><button className={btnSmall} onClick={() => act.mutate({ id: i.id, on: !i.isActive })}>{i.isActive ? 'Deactivate' : 'Activate'}</button></td>
                </tr>
              ))}</tbody>
          </table>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4" aria-label="Add an intern">
          <h2 className="text-h3">Add an intern</h2>
          <Field label="Full name"><input className={inputCls} value={add.fullName} onChange={(e) => setAdd({ ...add, fullName: e.target.value })} /></Field>
          <Field label="Email"><input className={inputCls} type="email" value={add.email} onChange={(e) => setAdd({ ...add, email: e.target.value })} /></Field>
          <button className={btnPrimary} disabled={add.fullName.trim().length < 2 || !add.email.includes('@') || mk.isPending} onClick={() => mk.mutate()}>Create account</button>
          {created && (
            <div className="rounded-xl bg-warning/10 p-3 text-body" role="status">
              {created.temporaryPassword ? (
                <>
                  <p>Account created. Share this once, it isn’t shown again:</p>
                  <p className="mt-1 font-data">{created.email}<br />{created.temporaryPassword}</p>
                </>
              ) : (
                <p>{created.email} already had a KHEL-O account. It is now an intern account too. They sign in with their existing password (or “Forgot password”).</p>
              )}
              <p className="mt-1 text-caption text-text-secondary">They sign in at khel-o.com/login and land on their desk. A Practice Café is already set up for them.</p>
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-2xl border border-border bg-card p-4" aria-label="Import cafés">
          <h2 className="text-h3">Import a CSV of cafés</h2>
          <p className="text-caption text-text-secondary">Columns: Name, Area, City, Phone, Maps, Instagram, Priority. Existing cafés are matched, not duplicated. Assigned to the intern picked in the box below.</p>
          <textarea aria-label="CSV" className={cn(inputCls, 'h-28 py-2 font-data')} value={csv} onChange={(e) => { setCsv(e.target.value); setPrev(null); }} placeholder={'Name,Area,City,Phone\nLevel 7 Gaming,Kompally,Hyderabad,9876543210'} />
          <input type="file" accept=".csv,text/csv" aria-label="Choose a CSV file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setCsv(await f.text()); setPrev(null); } }} />
          <div className="flex gap-2"><button className={btnSoft} disabled={!csv.trim() || imp.isPending} onClick={() => imp.mutate(false)}>Preview</button><button className={btnPrimary} disabled={!prev || prev.applied || prev.counts.new + prev.counts.matched === 0 || imp.isPending} onClick={() => imp.mutate(true)}>Import</button></div>
          {prev && <p className="rounded-xl bg-surface p-3 text-body" role="status">{prev.counts.new} new · {prev.counts.matched} already on KHEL-O · {prev.counts.skipped} skipped (of {prev.total}){prev.rows.filter((r) => r.status === 'skipped').slice(0, 3).map((r) => <span key={r.row} className="block text-caption text-text-secondary">Row {r.row}: {r.why}</span>)}</p>}
        </section>
      </div>

      <section className="rounded-2xl border border-border bg-card p-4" aria-label="Assign cafés">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="flex-1 text-h3">Not assigned yet ({pool.data?.total ?? '…'})</h2>
          <select aria-label="Assign to" className={cn(inputCls, 'w-56')} value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Choose an intern…</option>{list.filter((i) => i.isActive).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          <button className={btnPrimary} disabled={!pick.length || !target || asg.isPending} onClick={() => asg.mutate()}>Assign {pick.length || ''} selected</button>
        </div>
        {!pool.data ? <Skeleton className="h-32" /> : (
          <ul className="grid max-h-[420px] gap-1 overflow-auto sm:grid-cols-2">{pool.data.items.map((c) => (
            <li key={c.id}><label className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface"><input type="checkbox" className="h-5 w-5" checked={pick.includes(c.id)} onChange={(e) => setPick(e.target.checked ? [...pick, c.id] : pick.filter((x) => x !== c.id))} /><span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold">{c.name}</span><span className="block truncate text-caption text-text-secondary">{[c.area, c.city].filter(Boolean).join(', ')}</span></span><StageBadge stage={c.stage} label={c.stageLabel} /></label></li>
          ))}</ul>
        )}
        {pool.data && pool.data.items.length > 0 && <button className={cn(btnSmall, 'mt-3')} onClick={() => setPick(pool.data!.items.map((c) => c.id))}>Select all shown</button>}
      </section>
      {node}
    </div>
  );
}
