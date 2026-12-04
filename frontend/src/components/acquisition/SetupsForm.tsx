'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Field, Section, btnSmall, inputCls } from './bits';
import { cn } from '@/lib/cn';
import { useTaxonomy } from '@/lib/taxonomy';
import { ACTIVITY_UNITS, GAMING_KINDS, GAMING_UNITS, KIND_LABEL, SPEC_FIELDS_PC, UNIT_LABEL, isPc, newKey } from '@/lib/acquisition/words';
import type { ActivityDraft, Draft, GamingKind, Listing, Package, Price, PriceUnit, SetupDraft } from '@/lib/api/acquisition';
import type { TaxonomyAttribute } from '@/types/taxonomy';

interface P { eff: Listing; canEdit: boolean; update: (d: Draft) => void; status?: React.ReactNode }
const GAME_SUGGEST = ['GTA 6', 'GTA 5', 'FC 26', 'Valorant', 'CS2', 'Tekken 8', 'God of War', 'Spider-Man 2', 'Call of Duty', 'Fortnite', 'Forza', 'Mortal Kombat', 'Marvel Rivals', 'NBA 2K'];

/** Whole-number box. Caps the top while typing, but only lifts a too-small number on leaving the box,
 *  so "144" can be typed into a field whose minimum is 24. */
function Num({ value, onChange, min = 0, max = 100000, label, disabled, placeholder, pad }: { pad?: boolean; value: number | null | undefined; onChange: (n: number | null) => void; min?: number; max?: number; label: string; disabled?: boolean; placeholder?: string }) {
  const [text, setText] = useState<string | null>(null);
  return <input aria-label={label} inputMode="numeric" className={cn(inputCls, pad && 'pl-7')} disabled={disabled} placeholder={placeholder}
    value={text ?? (value ? String(value) : value === 0 && min === 0 ? '0' : '')}
    onChange={(e) => {
      const t = e.target.value.split('.')[0].replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''); // whole rupees: 80.50 -> 80
      const n = t === '' ? null : Math.min(max, Number(t));
      setText(n === null ? '' : String(n));
      if (n !== null && n >= min) onChange(n);
    }}
    onBlur={() => {
      if (text === null) return;
      const n = text === '' ? null : Number(text);
      if (n === null) onChange(null); else if (n < min) onChange(min);
      setText(null);
    }} />;
}

/** Bin button that asks once before removing. */
function RemoveButton({ label, onRemove, disabled }: { label: string; onRemove: () => void; disabled?: boolean }) {
  const [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 4000); return () => clearTimeout(t); }, [sure]);
  return sure
    ? <button type="button" disabled={disabled} onClick={onRemove} className="mt-6 rounded-lg bg-error px-2.5 py-2 text-caption font-bold text-white">Remove?</button>
    : <button type="button" aria-label={label} disabled={disabled} onClick={() => setSure(true)} className="mt-6 rounded-lg p-2 text-text-secondary hover:bg-card"><Trash2 className="h-4 w-4" /></button>;
}

/** Lengths the booking system can sell: 1.5 hr to 12 hr in half-hours. */
const PACKAGE_MINUTES = Array.from({ length: 22 }, (_, i) => 90 + i * 30);
const hrs = (m: number) => `${m / 60} hr`;

function PriceRow({ price, units, onChange, disabled }: { price: Price; units: PriceUnit[]; onChange: (p: Price) => void; disabled?: boolean }) {
  // Keep exactly what is typed ("80.5") while typing; save whole rupees (80). On leaving the box it shows the saved number.
  const [text, setText] = useState<string | null>(null);
  return (
    <div className="space-y-2" data-tour="price">
      <div className="grid grid-cols-[110px_1fr] gap-2">
        <div className="relative"><span className="pointer-events-none absolute left-3 top-3 text-body text-text-secondary">₹</span>
          <input aria-label="Price" data-check={price.amount ? undefined : 'prices'} inputMode="decimal" className={cn(inputCls, 'pl-7')} disabled={disabled} value={text ?? (price.amount ?? '')} placeholder="80"
            onBlur={() => setText(null)}
            onChange={(e) => {
              const raw = e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
              setText(raw);
              const whole = raw.split('.')[0].replace(/^0+(?=\d)/, '');
              onChange({ ...price, amount: whole === '' ? null : Math.min(100000, Number(whole)) });
            }} /></div>
        <select aria-label="Price unit" className={inputCls} disabled={disabled} value={price.unit ?? ''} onChange={(e) => onChange({ ...price, unit: (e.target.value || null) as PriceUnit | null })}>
          <option value="">Per what?</option>
          {units.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
        </select>
      </div>
      <label className="flex items-center gap-2 text-caption text-text-secondary"><input type="checkbox" className="h-4 w-4" disabled={disabled} checked={!!price.confirmed} onChange={(e) => onChange({ ...price, confirmed: e.target.checked })} /> The owner told me this price</label>
    </div>
  );
}

function Packages({ items, onChange, disabled }: { items: Package[]; onChange: (p: Package[]) => void; disabled?: boolean }) {
  return (
    <div data-tour="packages">
      <p className="mb-1 text-caption font-semibold text-text-primary">Longer-session prices (optional)</p>
      {items.map((p, i) => (
        <div key={i} className="mb-2 grid grid-cols-[1fr_1fr_40px] gap-2">
          <select aria-label="Session length" className={inputCls} disabled={disabled} value={p.minutes} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, minutes: Number(e.target.value) } : x)))}>
            {PACKAGE_MINUTES.filter((m) => m === p.minutes || !items.some((x) => x.minutes === m)).map((m) => <option key={m} value={m}>{hrs(m)}</option>)}
          </select>
          <div className="relative"><span className="pointer-events-none absolute left-3 top-3 text-body text-text-secondary">₹</span><Num pad label="Total price" min={1} disabled={disabled} value={p.amount} onChange={(n) => onChange(items.map((x, j) => (j === i ? { ...x, amount: n ?? 0 } : x)))} /></div>
          <button type="button" aria-label="Remove" disabled={disabled} onClick={() => onChange(items.filter((_, j) => j !== i))} className="rounded-lg text-text-secondary hover:bg-surface"><Trash2 className="mx-auto h-4 w-4" /></button>
        </div>
      ))}
      {items.some((p) => !p.amount) && <p className="mb-2 text-caption text-text-secondary">A length with no price yet isn’t saved.</p>}
      <button type="button" disabled={disabled || items.length >= 10} className={btnSmall}
        onClick={() => { const free = [180, 120, 240, 300, 360, 90, ...PACKAGE_MINUTES].find((m) => !items.some((x) => x.minutes === m)); if (free) onChange([...items, { minutes: free, amount: 0 }]); }}><Plus className="h-3.5 w-3.5" /> Add a longer session price</button>
    </div>
  );
}

function SetupCard({ s, onChange, onRemove, disabled }: { s: SetupDraft; onChange: (s: SetupDraft) => void; onRemove: () => void; disabled?: boolean }) {
  const [game, setGame] = useState('');
  const pc = isPc(s.kind);
  const addGame = (g: string) => { const t = g.trim(); if (t && !s.games.includes(t) && s.games.length < 40) onChange({ ...s, games: [...s.games, t] }); setGame(''); };
  return (
    <div className="rounded-xl border border-border bg-surface/50 p-4" data-testid="setup-card">
      <div className="flex items-start gap-3">
        <div className="grid flex-1 gap-3 sm:grid-cols-[1fr_120px]">
          <Field label="Name gamers see"><input className={inputCls} disabled={disabled} value={s.name} onChange={(e) => onChange({ ...s, name: e.target.value })} placeholder={KIND_LABEL[s.kind]} /></Field>
          <Field label="How many"><Num label="How many" min={1} max={200} disabled={disabled} value={s.quantity} onChange={(n) => n !== null && onChange({ ...s, quantity: n })} /></Field>
        </div>
        <RemoveButton label={`Remove ${s.name || KIND_LABEL[s.kind]}`} disabled={disabled} onRemove={onRemove} />
      </div>

      {pc ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {SPEC_FIELDS_PC.map((f) => (
            <Field key={f.key} label={f.label}>
              <input className={inputCls} list={`dl-${s.key}-${f.key}`} disabled={disabled} value={s.specs[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => onChange({ ...s, specs: { ...s.specs, [f.key]: e.target.value } })} />
              {f.options.length > 0 && <datalist id={`dl-${s.key}-${f.key}`}>{f.options.map((o) => <option key={o} value={o} />)}</datalist>}
            </Field>
          ))}
          <Field label="Screen refresh rate (Hz)"><Num label="Refresh rate" min={24} max={1000} disabled={disabled} value={s.refreshRateHz} onChange={(n) => onChange({ ...s, refreshRateHz: n })} placeholder="144" /></Field>
        </div>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="People who can play one console together" hint="Shared play, e.g. 2 for co-op"><Num label="Players per console" min={1} max={8} disabled={disabled} value={s.playersPerSetup} onChange={(n) => onChange({ ...s, playersPerSetup: n })} placeholder="2" /></Field>
          <Field label="Controllers per console"><Num label="Controllers" max={12} disabled={disabled} value={s.controllers} onChange={(n) => onChange({ ...s, controllers: n })} placeholder="2" /></Field>
          <Field label="Screen / TV"><input className={inputCls} disabled={disabled} value={s.screen ?? ''} onChange={(e) => onChange({ ...s, screen: e.target.value })} placeholder='55" 4K TV' /></Field>
        </div>
      )}

      <div className="mt-4">
        <p className="mb-1 text-caption font-semibold text-text-primary">Games available</p>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {s.games.map((g) => <button key={g} type="button" disabled={disabled} onClick={() => onChange({ ...s, games: s.games.filter((x) => x !== g) })} className="rounded-full bg-primary/10 px-2.5 py-1 text-caption font-semibold text-primary" aria-label={`Remove ${g}`}>{g} ✕</button>)}
        </div>
        <div className="flex gap-2">
          <input aria-label="Add a game" className={inputCls} disabled={disabled} value={game} list={`games-${s.key}`} onChange={(e) => setGame(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addGame(game); } }} placeholder="Type a game, press Enter" />
          <datalist id={`games-${s.key}`}>{GAME_SUGGEST.filter((g) => !s.games.includes(g)).map((g) => <option key={g} value={g} />)}</datalist>
          <button type="button" className={btnSmall} disabled={disabled || !game.trim()} onClick={() => addGame(game)}>Add</button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div><p className="mb-1 text-caption font-semibold text-text-primary">Price</p><PriceRow price={s.price} units={pc ? GAMING_UNITS.filter((u) => u !== 'per_person_hour') : GAMING_UNITS} disabled={disabled} onChange={(p) => onChange({ ...s, price: p })} /></div>
        <Packages items={s.packages} disabled={disabled} onChange={(p) => onChange({ ...s, packages: p })} />
      </div>
    </div>
  );
}

function AttrInput({ a, value, onChange, disabled }: { a: TaxonomyAttribute; value: unknown; onChange: (v: unknown) => void; disabled?: boolean }) {
  const label = a.label + (a.level === 'required' ? ' *' : '');
  if (a.type === 'int') return <Field label={label}><Num label={a.label} disabled={disabled} value={typeof value === 'number' ? value : null} onChange={(n) => onChange(n)} /></Field>;
  if (a.type === 'bool') return <label className="flex items-center gap-2 pt-6 text-body"><input type="checkbox" className="h-5 w-5" disabled={disabled} checked={value === true} onChange={(e) => onChange(e.target.checked)} />{a.label}</label>;
  if (a.type === 'enum') return <Field label={label}><select className={inputCls} disabled={disabled} value={String(value ?? '')} onChange={(e) => onChange(e.target.value || undefined)}><option value="">Choose…</option>{(a.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}</select></Field>;
  if (a.type === 'multi') {
    const cur = Array.isArray(value) ? (value as string[]) : [];
    return <Field label={label}><div className="flex flex-wrap gap-1.5">{(a.options ?? a.suggestions ?? []).map((o) => { const on = cur.includes(o); return <button key={o} type="button" disabled={disabled} aria-pressed={on} onClick={() => onChange(on ? cur.filter((x) => x !== o) : [...cur, o])} className={cn('rounded-full border px-2.5 py-1 text-caption font-semibold', on ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-text-secondary')}>{o}</button>; })}</div></Field>;
  }
  return <Field label={label}><input className={inputCls} disabled={disabled} value={String(value ?? '')} onChange={(e) => onChange(e.target.value || undefined)} /></Field>;
}

function ActivityCard({ a, onChange, onRemove, disabled }: { a: ActivityDraft; onChange: (a: ActivityDraft) => void; onRemove: () => void; disabled?: boolean }) {
  const { data: tax } = useTaxonomy();
  const act = tax?.activities.find((x) => x.key === a.taxonomyKey || x.styles.some((s) => s.key === a.taxonomyKey));
  const attrs = (act?.attributes ?? []).filter((x) => x.level !== 'optional');
  return (
    <div className="rounded-xl border border-border bg-surface/50 p-4" data-testid="activity-card">
      <div className="flex items-start gap-3">
        <div className="grid flex-1 gap-3 sm:grid-cols-[1fr_120px]">
          <Field label="Activity"><input className={inputCls} disabled value={act?.label ?? a.customName ?? a.taxonomyKey} readOnly /></Field>
          <Field label={act?.key === 'pool' || act?.key === 'snooker' ? 'How many tables' : 'How many'}><Num label="How many" min={1} max={200} disabled={disabled} value={a.quantity} onChange={(n) => n !== null && onChange({ ...a, quantity: n })} /></Field>
        </div>
        <RemoveButton label={`Remove ${act?.label ?? 'activity'}`} disabled={disabled} onRemove={onRemove} />
      </div>
      {attrs.length > 0 && <div className="mt-3 grid gap-3 sm:grid-cols-2">{attrs.map((x) => <AttrInput key={x.key} a={x} disabled={disabled} value={a.attributes[x.key]} onChange={(v) => { const at = { ...a.attributes }; if (v === undefined || v === null || v === '') delete at[x.key]; else at[x.key] = v; onChange({ ...a, attributes: at }); }} />)}</div>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div><p className="mb-1 text-caption font-semibold text-text-primary">Price</p><PriceRow price={a.price} units={ACTIVITY_UNITS} disabled={disabled} onChange={(p) => onChange({ ...a, price: p })} /></div>
        <Packages items={a.packages} disabled={disabled} onChange={(p) => onChange({ ...a, packages: p })} />
      </div>
    </div>
  );
}

export function SetupsForm({ eff, canEdit, update, status }: P) {
  const { data: tax } = useTaxonomy();
  const [pick, setPick] = useState('');
  const setSetups = (s: SetupDraft[]) => update({ setups: s });
  const setActs = (a: ActivityDraft[]) => update({ activities: a });
  const addKind = (kind: GamingKind) => setSetups([...eff.setups, { key: newKey(), kind, name: KIND_LABEL[kind], quantity: 1, specs: {}, games: [], price: { amount: null, unit: isPc(kind) ? 'per_setup_hour' : 'per_person_hour', confirmed: false }, packages: [], fieldStatus: {}, playersPerSetup: isPc(kind) ? null : 2 }]);
  const addActivity = (key: string) => { if (!key) return; setActs([...eff.activities, { key: newKey(), taxonomyKey: key, quantity: 1, attributes: {}, price: { amount: null, unit: 'per_hour', confirmed: false }, packages: [], fieldStatus: {} }]); setPick(''); };
  const groups = ['PC', 'PlayStation', 'Xbox', 'Other'] as const;
  const activities = (tax?.activities ?? []).filter((a) => a.key !== 'pc-gaming' && a.key !== 'console' && a.category !== 'gaming');

  return (
    <Section id="sec-setups" title="What they have, and prices" hint="PCs, consoles, pool… how many, and the price" status={status} help="setups">
      <p className="mb-3 text-caption font-semibold text-text-primary">Gaming setups</p>
      <div className="space-y-3">
        {eff.setups.map((s, i) => <SetupCard key={s.key} s={s} disabled={!canEdit} onChange={(n) => setSetups(eff.setups.map((x, j) => (j === i ? n : x)))} onRemove={() => setSetups(eff.setups.filter((_, j) => j !== i))} />)}
        {eff.setups.length === 0 && <p className="rounded-xl border border-dashed border-border p-4 text-body text-text-secondary">No gaming setups added yet. Tap what the café has:</p>}
      </div>
      {canEdit && (
        <div className="mt-3 space-y-2 rounded-xl outline-none focus:ring-2 focus:ring-primary/40" data-check="inventory" tabIndex={-1}>
          <p className="text-caption text-text-secondary">Tap each kind they have. Example: 10 gaming PCs and 4 PS5s = tap “Gaming PCs” and “PlayStation 5”, then type how many.</p>
          {groups.map((g) => (
            <div key={g} className="flex flex-wrap items-center gap-2">
              <span className="w-20 text-caption text-text-secondary">{g}</span>
              {GAMING_KINDS.filter((k) => k.group === g).map((k) => <button key={k.value} type="button" onClick={() => addKind(k.value)} className={btnSmall}><Plus className="h-3.5 w-3.5" /> {k.label}</button>)}
            </div>
          ))}
        </div>
      )}

      <p className="mb-3 mt-8 text-caption font-semibold text-text-primary">Other activities (pool, snooker, VR, racing, board games…)</p>
      <div className="space-y-3">{eff.activities.map((a, i) => <ActivityCard key={a.key} a={a} disabled={!canEdit} onChange={(n) => setActs(eff.activities.map((x, j) => (j === i ? n : x)))} onRemove={() => setActs(eff.activities.filter((_, j) => j !== i))} />)}</div>
      {canEdit && (
        <div className="mt-3 flex gap-2">
          <select aria-label="Add an activity" className={inputCls} value={pick} onChange={(e) => addActivity(e.target.value)}>
            <option value="">+ Add an activity…</option>
            {activities.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
          </select>
        </div>
      )}
    </Section>
  );
}
