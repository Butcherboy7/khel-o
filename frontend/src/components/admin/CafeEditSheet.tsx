'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Trash2, X } from 'lucide-react';
import { deleteCafe, getAdminCafe } from '@/lib/api/admin';
import { editCafeDetails, editCafeSetup, type CafeDetailsPatch, type PriceUpdateItem } from '@/lib/api/cafeEdit';
import type { ApiError } from '@/lib/api/errors';
import type { CafeDetail, GamePrices, HardwareTier } from '@/types';
import { GamePricesEditor, gamePricesPayload, gamesMissingPrice } from '@/components/owner/GamePricesEditor';
import { Field, Skeleton, btnPrimary, btnSoft, inputCls } from '@/components/acquisition/bits';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { cn } from '@/lib/cn';

type Tab = 'prices' | 'details' | 'photos';
type Listing = PriceUpdateItem['gta6Listing'];
type Done = (changed: string[]) => Promise<void>;
const TABS: [Tab, string][] = [['prices', 'Prices'], ['details', 'Details'], ['photos', 'Photos']];
const msg = (e: unknown) => (e as ApiError)?.message || 'That didn’t save. Try again.';
const num = (v: string): number | null => { const d = v.replace(/[^\d]/g, ''); return d && Number(d) > 0 ? Number(d) : null; };
const bar = 'sticky -bottom-5 -mx-6 -mb-5 border-t border-border bg-card px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3';

/** Edit a café from anywhere in admin: its prices (GTA 6 too), its details, its photos. Works before it is approved. */
export function CafeEditSheet({ cafeId, start = 'details', old = null, onClose, onSaved }: {
  cafeId: string | null; start?: Tab; old?: Listing; onClose: () => void; onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>(start);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => { setTab(start); }, [cafeId, start]);
  useEffect(() => { setSaid(null); }, [cafeId, tab]);
  const q = useQuery({ queryKey: ['admin', 'cafe', cafeId], queryFn: () => getAdminCafe(cafeId!), enabled: !!cafeId, staleTime: 0 });
  const cafe = q.data?.cafe;
  const done: Done = async (changed) => {
    await q.refetch();
    void qc.invalidateQueries({ queryKey: ['admin'] });
    void qc.invalidateQueries({ queryKey: ['acq'] });
    setSaid(changed.length ? 'Saved.' : 'Nothing changed.');
    if (changed.length) onSaved?.();
  };
  return (
    <BottomSheet isOpen={!!cafeId} onClose={onClose} title={cafe?.name ?? 'Edit café'} description={cafe ? [cafe.addressLine2, cafe.city].filter(Boolean).join(', ') : undefined}>
      {cafe && <AskFirst key={`${cafe.id}-${cafe.askFirst}`} cafe={cafe} onDone={done} />}
      <div className="mb-4 grid grid-cols-3 gap-1 rounded-2xl bg-surface p-1" role="tablist" aria-label="What to edit">
        {TABS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('min-h-11 rounded-xl text-body font-semibold', tab === k ? 'bg-card text-text-primary shadow-sm' : 'text-text-secondary')}>{t}</button>)}
      </div>
      {said && <p role="status" className="mb-3 rounded-xl bg-success/10 px-3 py-2 text-body font-semibold text-text-primary">{said}</p>}
      {q.isError && <p className="text-body text-error">Couldn’t load this café. <button type="button" className="font-semibold underline" onClick={() => void q.refetch()}>Try again</button></p>}
      {!cafe && !q.isError && <Skeleton className="h-48" />}
      {cafe && tab === 'prices' && <Prices key={cafe.id} cafe={cafe} old={old} onDone={done} />}
      {cafe && tab === 'details' && <Details key={`${cafe.id}-${cafe.updatedAt}`} cafe={cafe} onDone={done} />}
      {cafe && tab === 'photos' && <Photos key={cafe.id} cafe={cafe} onDone={done} />}
    </BottomSheet>
  );
}

/** Admins only: does a player ask first here, or book and pay straight away? Saves on tap. */
function AskFirst({ cafe, onDone }: { cafe: CafeDetail; onDone: Done }) {
  const on = cafe.askFirst ?? true;
  const save = useMutation({ mutationFn: () => editCafeDetails(cafe.id, { askFirst: !on }), onSuccess: (r) => onDone(r.changed) });
  return (
    <div className="mb-3 rounded-2xl border border-border px-4 py-3">
      <button type="button" role="switch" aria-checked={on} disabled={save.isPending} onClick={() => save.mutate()} className="flex min-h-11 w-full items-center gap-3 text-left disabled:opacity-60">
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-text-primary">Ask first</span>
          <span className="block text-caption text-text-secondary">{on ? 'Players ask, you check with the café, then they pay.' : 'Players book and pay straight away. PS5 slots and groups of PCs can still be asked for.'}</span>
        </span>
        <span aria-hidden className={cn('relative h-7 w-12 flex-none rounded-full transition-colors motion-reduce:transition-none', on ? 'bg-primary' : 'bg-text-secondary/40')}>
          <span className={cn('absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none', on && 'translate-x-5')} />
        </span>
      </button>
      {save.isError && <p role="alert" className="mt-1 text-body font-semibold text-error">{msg(save.error)}</p>}
    </div>
  );
}

function Prices({ cafe, old, onDone }: { cafe: CafeDetail; old: Listing; onDone: Done }) {
  const tiers = cafe.tiers.filter((t) => t.isActive);
  const [open, setOpen] = useState<string | null>(tiers.length === 1 ? tiers[0].id : (tiers.find((t) => t.runsGta6 && old && !t.gamePrices?.gta6)?.id ?? null));
  if (!tiers.length) return <p className="text-body text-text-secondary">No setups yet. The owner or the intern adds them in the form.</p>;
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
      {tiers.map((t) => {
        const on = open === t.id;
        return (
          <li key={t.id}>
            <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : t.id)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-semibold text-text-primary">{t.name}</span>
                <span className="block text-caption text-text-secondary">{t.totalSeats} · ₹{t.pricePerHour}/hr{Object.values(t.gamePrices ?? {}).map((g) => ` · ${g.name} ₹${g.hour}/hr`).join('')}</span>
              </span>
              <ChevronDown className={cn('h-5 w-5 flex-none text-text-secondary transition-transform motion-reduce:transition-none', on && 'rotate-180')} aria-hidden />
            </button>
            {on && <Setup key={`${t.id}-${t.updatedAt}`} cafeId={cafe.id} t={t} old={t.runsGta6 ? old : null} onDone={onDone} />}
          </li>
        );
      })}
    </ul>
  );
}

function Setup({ cafeId, t, old, onDone }: { cafeId: string; t: HardwareTier; old: Listing; onDone: Done }) {
  const [hour, setHour] = useState<number | null>(t.pricePerHour);
  const [half, setHalf] = useState<number | null>(t.price30m ?? null);
  const [count, setCount] = useState<number | null>(t.totalSeats);
  const [lengths, setLengths] = useState<Record<string, number>>(t.lengthPrices ?? {});
  const [games, setGames] = useState<GamePrices>(t.gamePrices ?? {});
  const [sure, setSure] = useState(false);
  const save = useMutation({
    mutationFn: () => editCafeSetup(cafeId, t.id, {
      pricePerHour: hour!, price30m: half, lengthPrices: lengths, gamePrices: gamePricesPayload(games),
      ...(half && (t.minBookingMinutes ?? 60) > 30 ? { minBookingMinutes: 30 } : {}),
      ...(count !== t.totalSeats ? { totalSeats: count!, appBookableSeats: t.appBookableSeats === t.totalSeats ? count! : Math.min(t.appBookableSeats, count!) } : {}),
    }),
    onSuccess: (r) => onDone(r.changed),
  });
  const remove = useMutation({ mutationFn: () => editCafeSetup(cafeId, t.id, { isActive: false }), onSuccess: (r) => onDone(r.changed) });
  const box = (label: string, value: number | null | undefined, set: (v: number | null) => void, rupee = true) => (
    <label key={label} className="block min-w-0 text-caption text-text-secondary">{label}
      <span className="mt-1 flex items-center gap-1">{rupee && <span className="text-body text-text-primary" aria-hidden>₹</span>}
        <input inputMode="numeric" value={value ?? ''} onChange={(e) => set(num(e.target.value))} className={cn(inputCls, 'min-w-0 px-2.5 font-data')} /></span>
    </label>
  );
  const setLength = (m: number, v: number | null) => setLengths((x) => { const n = { ...x }; if (v) n[String(m)] = v; else delete n[String(m)]; return n; });
  const err = save.error || remove.error;
  return (
    <div className="flex flex-col gap-3 border-t border-border bg-surface/40 px-4 pb-4 pt-3" data-testid="setup-edit">
      <div className="grid grid-cols-3 gap-2">
        {box('How many', count, setCount, false)}
        {box('1 hour', hour, setHour)}
        {t.tierType !== 'activity' && box('30 minutes', half, setHalf)}
        {Array.from(new Set([180, 300, ...Object.keys(lengths).map(Number)])).sort((a, b) => a - b).map((m) => box(`${m / 60} hours`, lengths[String(m)], (v) => setLength(m, v)))}
      </div>
      {old && !games.gta6 && (
        <button type="button" onClick={() => setGames({ ...games, gta6: { name: 'GTA 6', hour: old.price, half: null, lengths: Object.fromEntries(old.packages.filter((p) => p.hours >= 1.5).map((p) => [String(Math.round(p.hours * 60)), p.price])) } })} className="min-h-12 rounded-xl border border-primary bg-primary/5 px-4 py-2 text-left">
          <span className="block text-body font-bold text-primary-dark">Use ₹{old.price}/hr for GTA 6{old.live ? '' : ' again'}</span>
          <span className="block text-caption text-text-secondary">The price from the GTA 6 listing{old.live ? '' : ' that ended'}</span>
        </button>
      )}
      {t.tierType !== 'activity' && <GamePricesEditor value={games} gta6={!!t.runsGta6} onChange={setGames} />}
      {err && <p role="alert" className="text-body font-semibold text-error">{msg(err)}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={!hour || !count || gamesMissingPrice(games).length > 0 || save.isPending} onClick={() => save.mutate()} className={cn(btnPrimary, 'min-w-0 flex-1')}>{save.isPending ? 'Saving…' : 'Save prices'}</button>
        <button type="button" aria-label={`Remove ${t.name}`} onClick={() => setSure(true)} className={cn(btnSoft, 'px-3 text-error')}><Trash2 className="h-4 w-4" aria-hidden /></button>
      </div>
      {sure && (
        <div className="rounded-xl border border-error/30 bg-error/5 p-3">
          <p className="text-body text-text-primary">Take {t.name} off this café? Players won’t see it any more.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={remove.isPending} onClick={() => remove.mutate()} className="h-11 flex-1 rounded-xl bg-error px-4 text-body font-semibold text-white disabled:opacity-40">{remove.isPending ? 'Removing…' : 'Yes, remove it'}</button>
            <button type="button" onClick={() => setSure(false)} className={cn(btnSoft, 'flex-1')}>Keep it</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Details({ cafe, onDone }: { cafe: CafeDetail; onDone: Done }) {
  const hhmm = (t: string | null) => (t ?? '').slice(0, 5);
  const was = { name: cafe.name, phoneNumber: cafe.phoneNumber ?? '', addressLine1: cafe.addressLine1 ?? '', area: cafe.addressLine2 ?? '', city: cafe.city, pincode: cafe.pincode ?? '',
    googleMapsUrl: cafe.googleMapsUrl ?? '', description: cafe.description ?? '', openingTime: hhmm(cafe.openingTime), closingTime: hhmm(cafe.closingTime) };
  type Key = keyof typeof was;
  const [v, setV] = useState(was);
  const changed = (Object.keys(was) as Key[]).filter((k) => v[k].trim() !== was[k].trim());
  const save = useMutation({
    mutationFn: () => {
      const body: CafeDetailsPatch = Object.fromEntries(changed.map((k) => [k, v[k].trim()]));
      if (changed.includes('openingTime') || changed.includes('closingTime')) { body.openingTime = v.openingTime; body.closingTime = v.closingTime; }
      return editCafeDetails(cafe.id, body);
    },
    onSuccess: (r) => onDone(r.changed),
  });
  const inp = (k: Key, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Field key={k} label={label}><input className={inputCls} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} {...props} /></Field>;
  const blank = (['name', 'phoneNumber', 'addressLine1', 'city', 'pincode', 'openingTime', 'closingTime'] as Key[]).some((k) => changed.includes(k) && !v[k].trim());
  return (
    <div className="flex flex-col gap-3">
      {inp('name', 'Café name')}
      <div className="grid grid-cols-2 gap-3">{inp('phoneNumber', 'Phone', { type: 'tel', inputMode: 'tel' })}{inp('area', 'Area')}</div>
      {inp('addressLine1', 'Address')}
      <div className="grid grid-cols-2 gap-3">{inp('city', 'City')}{inp('pincode', 'PIN code', { inputMode: 'numeric', maxLength: 6 })}</div>
      <div className="grid grid-cols-2 gap-3">{inp('openingTime', 'Opens', { type: 'time' })}{inp('closingTime', 'Closes', { type: 'time' })}</div>
      {inp('googleMapsUrl', 'Google Maps link', { inputMode: 'url' })}
      <Field label="About the café"><textarea className={cn(inputCls, 'h-auto min-h-24 py-2')} rows={4} maxLength={5000} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      <div className={bar}>
        {save.isError && <p role="alert" className="mb-2 text-body font-semibold text-error">{msg(save.error)}</p>}
        <button type="button" disabled={!changed.length || blank || save.isPending} onClick={() => save.mutate()} className={cn(btnPrimary, 'w-full')}>{save.isPending ? 'Saving…' : 'Save details'}</button>
      </div>
    </div>
  );
}

function Photos({ cafe, onDone }: { cafe: CafeDetail; onDone: Done }) {
  const [off, setOff] = useState<string[]>([]);
  const save = useMutation({ mutationFn: () => editCafeDetails(cafe.id, { removePhotos: off }), onSuccess: (r) => { setOff([]); return onDone(r.changed); } });
  if (!cafe.photos.length) return <p className="text-body text-text-secondary">No photos yet.</p>;
  return (
    <>
      <p className="mb-2 text-body text-text-secondary">Tap a photo to take it off the café’s page.</p>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {cafe.photos.map((p) => {
          const gone = off.includes(p.url);
          return (
            <li key={p.url}>
              <button type="button" aria-pressed={gone} aria-label={gone ? 'Keep this photo' : 'Remove this photo'} onClick={() => setOff(gone ? off.filter((u) => u !== p.url) : [...off, p.url])} className="relative block w-full overflow-hidden rounded-xl border border-border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={(p.category ?? 'photo').replace(/_/g, ' ')} loading="lazy" className={cn('aspect-square w-full object-cover', gone && 'opacity-30')} />
                {gone && <span className="absolute inset-0 grid place-items-center"><span className="grid h-9 w-9 place-items-center rounded-full bg-error text-white"><X className="h-5 w-5" aria-hidden /></span></span>}
              </button>
            </li>
          );
        })}
      </ul>
      {off.length > 0 && (
        <div className={cn(bar, 'mt-4')}>
          {save.isError && <p role="alert" className="mb-2 text-body font-semibold text-error">{msg(save.error)}</p>}
          <button type="button" disabled={save.isPending} onClick={() => save.mutate()} className={cn(btnPrimary, 'w-full')}>{save.isPending ? 'Removing…' : `Remove ${off.length} photo${off.length > 1 ? 's' : ''}`}</button>
        </div>
      )}
    </>
  );
}

/** Deletes a café for good. The server refuses one that ever had a booking. */
export function DeleteCafe({ cafeId, name, onDeleted, className }: { cafeId: string; name: string; onDeleted: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const del = useMutation({ mutationFn: () => deleteCafe(cafeId, name), onSuccess: onDeleted });
  const close = () => { setOpen(false); setTyped(''); del.reset(); };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(btnSoft, 'text-error', className)}><Trash2 className="h-4 w-4" aria-hidden /> Delete</button>
      <BottomSheet isOpen={open} onClose={close} title={`Delete ${name}?`}>
        <p className="text-body text-text-primary">The café, its setups, prices and photos go away for good. This can’t be undone. A café that ever had a booking can’t be deleted.</p>
        <label className="mt-4 block text-body text-text-primary">Type <b>{name}</b> to confirm
          <input value={typed} onChange={(e) => setTyped(e.target.value)} className={cn(inputCls, 'mt-1')} autoComplete="off" />
        </label>
        {del.isError && <p role="alert" className="mt-3 text-body font-semibold text-error">{msg(del.error)}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={close} className={cn(btnSoft, 'flex-1')}>Keep it</button>
          <button type="button" disabled={typed.trim() !== name.trim() || del.isPending} onClick={() => del.mutate()} className="h-11 flex-1 rounded-xl bg-error px-4 text-body font-semibold text-white disabled:opacity-40">{del.isPending ? 'Deleting…' : 'Delete for good'}</button>
        </div>
      </BottomSheet>
    </>
  );
}
