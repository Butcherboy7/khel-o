'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Phone, Plus, Search } from 'lucide-react';
import { addCafe, getAreas, getCafes, STAGES } from '@/lib/api/acquisition';
import { ApiError } from '@/lib/api/errors';
import { Bar, Empty, Field, Skeleton, StageBadge, btnPrimary, btnSoft, inputCls, useToast } from '@/components/acquisition/bits';
import { ago, fmtWhen } from '@/lib/acquisition/words';
import { parsePaste } from '@/lib/acquisition/smartPaste';
import { HelpTip } from '@/components/acquisition/Guide';
import { waNumber } from '@/components/acquisition/CallPanel';
import { cn } from '@/lib/cn';

const LAST_CITY = 'acq-last-city';
const isPhoneish = (s: string) => s.replace(/\D/g, '').length >= 6 && /^[\d\s+()-]+$/.test(s.trim());

function AddCafe({ onClose, start = '' }: { onClose: () => void; start?: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [f, setF] = useState(() => {
    let city = 'Hyderabad';
    try { city = localStorage.getItem(LAST_CITY) || city; } catch { /* private mode */ }
    const base = { name: '', area: '', city, phone: '', mapsUrl: '', instagram: '' };
    if (!start) return base;
    if (isPhoneish(start)) return { ...base, phone: start };
    const got = Object.fromEntries(parsePaste(start).map((x) => [x.key, x.value]));
    return { ...base, name: (got.name as string) || (/https?:|@/.test(start) ? '' : start), mapsUrl: (got.googleMapsUrl as string) || '', instagram: (got.instagram as string) || '' };
  });
  /** Pasting a Maps or Instagram link or a number into any box puts each part in its own box. */
  const onPaste = (e: React.ClipboardEvent) => {
    const t = e.clipboardData.getData('text');
    const got = Object.fromEntries(parsePaste(t).map((x) => [x.key, x.value]));
    // A plain number pastes normally into whichever box it was pasted in; links and whole messages get sorted.
    if (!(got.googleMapsUrl || got.instagram || (t.length >= 40 && Object.keys(got).length))) return;
    e.preventDefault();
    setF((o) => ({
      ...o,
      name: o.name || (got.name as string) || '',
      phone: o.phone || (got.phone as string) || '',
      mapsUrl: (got.googleMapsUrl as string) || o.mapsUrl,
      instagram: (got.instagram as string) || o.instagram,
      area: o.area,
    }));
  };
  const [dups, setDups] = useState<{ id: string; name: string; area?: string; why?: string; assignedToName?: string; mine?: boolean; live?: boolean }[] | null>(null);
  const [err, setErr] = useState('');
  const m = useMutation({
    mutationFn: (force: boolean) => addCafe({ name: f.name, area: f.area, city: f.city, phone: f.phone || undefined, mapsUrl: f.mapsUrl || undefined, instagram: f.instagram || undefined, force }),
    onSuccess: (r) => { try { localStorage.setItem(LAST_CITY, f.city.trim()); } catch { /* private mode */ } qc.invalidateQueries({ queryKey: ['acq'] }); router.push(`/intern/cafes/${r.id}`); },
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
          <form className="mt-4 space-y-3" onPaste={onPaste} onSubmit={(e) => { e.preventDefault(); if (ok && !m.isPending) { setErr(''); m.mutate(false); } }}>
            <p className="rounded-lg bg-surface px-3 py-2 text-caption text-text-secondary">Tip: paste a Google Maps or Instagram link into any box. We sort it out.</p>
            <Field label="Café name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus={!f.name} enterKeyHint="next" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <AreaBox value={f.area} city={f.city} onChange={(area) => setF((cur) => ({ ...cur, area }))} autoFocus={!!f.name && !f.area} />
              <Field label="City"><input className={inputCls} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
            </div>
            <Field label="Phone (optional)"><input className={inputCls} inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="98765 43210" /></Field>
            <Field label="Google Maps link (optional)"><input className={inputCls} value={f.mapsUrl} onChange={(e) => setF({ ...f, mapsUrl: e.target.value })} /></Field>
            <Field label="Instagram (optional)"><input className={inputCls} value={f.instagram} onChange={(e) => setF({ ...f, instagram: e.target.value })} placeholder="@handle" /></Field>
            {err && <p className="text-caption text-error" role="alert">{err}</p>}
            <div className="flex gap-2"><button type="button" className={btnSoft} onClick={onClose}>Cancel</button><button type="submit" className={cn(btnPrimary, 'flex-1')} disabled={!ok || m.isPending}>{m.isPending ? 'Adding…' : 'Add café'}</button></div>
          </form>
        )}
      </div>
    </div>
  );
}

/** Edit distance, to spot a typo of a known area ("Kukatpalli" vs "Kukatpally"). */
function dist(a: string, b: string) {
  const m = a.length, n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** One small box: type to see up to 4 known areas, or tap one. A new area is allowed, and a likely typo is flagged. */
function AreaBox({ value, city, onChange, autoFocus }: { value: string; city: string; onChange: (a: string) => void; autoFocus?: boolean }) {
  const q = useQuery({ queryKey: ['acq', 'areas', city.trim().toLowerCase()], queryFn: () => getAreas(city.trim()), staleTime: 5 * 60_000, enabled: city.trim().length >= 2 });
  const [open, setOpen] = useState(false);
  const all = q.data?.items ?? [];
  const v = value.trim().toLowerCase();
  const exact = all.find((a) => a.name.toLowerCase() === v);
  const shown = (v ? all.filter((a) => a.name.toLowerCase().includes(v)) : all).slice(0, 4);
  const near = !exact && v.length >= 4 ? all.find((a) => dist(a.name.toLowerCase(), v) <= (v.length > 7 ? 2 : 1)) : undefined;
  return (
    <Field label="Area">
      <div className="relative">
        <input className={inputCls} value={value} onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder="Kompally" autoFocus={autoFocus} autoComplete="off" />
        {open && shown.length > 0 && !exact && (
          <div className="absolute left-0 right-0 top-full z-10 mt-1 overflow-hidden rounded-xl border border-border bg-card shadow-lg">
            {shown.map((a) => (
              <button type="button" key={a.name} className="block w-full px-3 py-2 text-left text-body hover:bg-surface" onMouseDown={(e) => { e.preventDefault(); onChange(a.name); setOpen(false); }}>{a.name}</button>
            ))}
          </div>
        )}
      </div>
      {near && <button type="button" className="mt-1 text-caption text-primary underline" onClick={() => onChange(near.name)}>Did you mean {near.name}?</button>}
      {v.length >= 2 && !exact && !near && all.length > 0 && <p className="mt-1 text-caption text-text-secondary">New area. We will check it.</p>}
    </Field>
  );
}

function List() {
  const sp = useSearchParams();
  const router = useRouter();
  const stage = sp.get('stage') ?? '';
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [sort, setSort] = useState('priority');
  const addParam = sp.get('add');
  const [adding, setAdding] = useState(addParam !== null);
  useEffect(() => { if (addParam !== null) setAdding(true); }, [addParam]);
  const closeAdd = () => { setAdding(false); if (addParam !== null) router.replace(stage ? `/intern/cafes?stage=${stage}` : '/intern/cafes', { scroll: false }); };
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
              <li key={c.id} data-tour={idx === 0 ? 'cafe-card' : undefined} className="overflow-hidden rounded-2xl border border-border bg-card">
                <Link href={`/intern/cafes/${c.id}`} className="block p-4 hover:bg-surface">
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
                {/* One tap to call or WhatsApp straight from the list; the café opens too, so logging what happened is one more tap. */}
                <div className="flex gap-2 border-t border-border px-4 py-3">
                  {c.phone ? (
                    <>
                      <a href={`tel:${c.phone}`} onClick={() => router.push(`/intern/cafes/${c.id}`)} className={cn(btnPrimary, 'h-10 flex-1 text-caption')} aria-label={`Call ${c.name}`}><Phone className="h-4 w-4" /> Call</a>
                      <a href={`https://wa.me/${waNumber(c.whatsapp || c.phone)}`} target="_blank" rel="noreferrer" className={cn(btnPrimary, 'h-10 flex-1 border-transparent bg-[#1f9d55] text-caption hover:bg-[#1a8a4a]')} aria-label={`WhatsApp ${c.name}`}><MessageCircle className="h-4 w-4" /> WhatsApp</a>
                    </>
                  ) : (
                    <Link href={`/intern/cafes/${c.id}#sec-call`} className={cn(btnSoft, 'h-10 flex-1 text-caption')}>No number yet: add it</Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      {adding && <AddCafe onClose={closeAdd} start={addParam ?? ''} />}
      {node}
    </div>
  );
}

export default function InternCafes() {
  return <Suspense fallback={<Skeleton className="h-40" />}><List /></Suspense>;
}
