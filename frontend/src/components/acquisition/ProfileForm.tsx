'use client';

import { MapPin, Search } from 'lucide-react';
import { Field, Section, btnSmall, inputCls } from './bits';
import { AMENITY_OPTIONS } from '@/lib/constants';
import { cn } from '@/lib/cn';
import type { Draft, Listing, ProfileDraft } from '@/lib/api/acquisition';
import { show12 } from '@/lib/acquisition/smartPaste';
import { SmartPaste } from './SmartPaste';

interface P { eff: Listing; canEdit: boolean; update: (d: Draft) => void; status?: React.ReactNode }

/** The hours most gaming cafés keep; one tap fills both boxes. */
const HOURS: [string, string][] = [['10:00', '22:00'], ['11:00', '23:00'], ['12:00', '00:00'], ['10:00', '00:00'], ['11:00', '02:00']];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const chip = (on: boolean) => cn('rounded-full border px-3 py-1.5 text-caption font-semibold disabled:opacity-60', on ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-text-secondary hover:bg-surface');

export function ProfileForm({ eff, canEdit, update, status }: P) {
  const p = eff.profile;
  const set = (patch: Partial<ProfileDraft>) => update({ profile: patch });
  const amen = p.amenities ?? [];
  const look = [p.name, p.area, p.city].filter(Boolean).join(' ');
  const time = (key: 'openingTime' | 'closingTime', label: string) => (
    <Field label={label}><input type="time" data-check={key === 'openingTime' ? 'hours' : undefined} className={inputCls} disabled={!canEdit || !!p.open24h} value={p[key] ?? ''} onChange={(e) => set({ [key]: e.target.value } as Partial<ProfileDraft>)} /></Field>
  );
  return (
    <Section id="sec-profile" title="The café" hint="Name, address, phone, opening hours" status={status} help="profile">
      <div className="mb-3"><SmartPaste profile={p} disabled={!canEdit} onFill={set} /></div>
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-surface p-3" data-tour="lookup">
        <p className="w-full text-caption text-text-secondary sm:w-auto sm:flex-1">Don’t know something? Look it up first. Most of this is on their Google page.</p>
        <a className={btnSmall} target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/${encodeURIComponent(look)}`}><MapPin className="h-3.5 w-3.5" /> Find on Google Maps</a>
        <a className={btnSmall} target="_blank" rel="noopener noreferrer" href={`https://www.google.com/search?q=${encodeURIComponent(`${look} instagram`)}`}><Search className="h-3.5 w-3.5" /> Find their Instagram</a>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Café name"><input data-check="name" className={inputCls} disabled={!canEdit} value={p.name ?? ''} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Area / locality" hint="e.g. Kompally, Gachibowli"><input className={inputCls} disabled={!canEdit} value={p.area ?? ''} onChange={(e) => set({ area: e.target.value })} /></Field>
        <Field label="Street address"><input data-check="address" className={inputCls} disabled={!canEdit} value={p.addressLine1 ?? ''} onChange={(e) => set({ addressLine1: e.target.value })} /></Field>
        <Field label="City"><input className={inputCls} disabled={!canEdit} value={p.city ?? ''} onChange={(e) => set({ city: e.target.value })} /></Field>
        <Field label="Pincode (optional)"><input className={inputCls} inputMode="numeric" disabled={!canEdit} value={p.pincode ?? ''} onChange={(e) => set({ pincode: e.target.value })} /></Field>
        <Field label="Google Maps link" hint="Open the café on Google Maps → Share → Copy link"><input data-check="maps" className={inputCls} disabled={!canEdit} value={p.googleMapsUrl ?? ''} onChange={(e) => set({ googleMapsUrl: e.target.value })} placeholder="https://maps.app.goo.gl/…" /></Field>
        <Field label="Phone gamers can call" hint="The café’s public number"><input data-check="phone" className={inputCls} inputMode="tel" disabled={!canEdit} value={p.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="WhatsApp (if different)"><input className={inputCls} inputMode="tel" disabled={!canEdit} value={p.whatsapp ?? ''} onChange={(e) => set({ whatsapp: e.target.value })} /></Field>
        <Field label="Instagram" hint="Just the handle, like abc.gaming"><input className={inputCls} disabled={!canEdit} value={p.instagram ?? ''} onChange={(e) => set({ instagram: e.target.value })} /></Field>
        <Field label="Website (optional)"><input className={inputCls} disabled={!canEdit} value={p.website ?? ''} onChange={(e) => set({ website: e.target.value })} /></Field>
      </div>

      {canEdit && (
        <div className="mt-5" role="group" aria-label="Common opening hours">
          <p className="mb-1.5 text-caption font-semibold text-text-primary">Opening hours: tap one, or set them below</p>
          <div className="flex flex-wrap gap-2">
            {HOURS.map(([o, c]) => {
              const on = !p.open24h && p.openingTime === o && p.closingTime === c;
              return <button key={o + c} type="button" aria-pressed={on} onClick={() => set({ openingTime: o, closingTime: c, open24h: false })} className={chip(on)}>{show12(o)} – {show12(c)}</button>;
            })}
            <button type="button" aria-pressed={!!p.open24h} onClick={() => set({ open24h: !p.open24h })} className={chip(!!p.open24h)}>24 hours</button>
          </div>
        </div>
      )}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {time('openingTime', 'Opens at')}
        {time('closingTime', 'Closes at')}
      </div>
      <div className="mt-4">
        <p className="mb-1.5 text-caption font-semibold text-text-primary">Weekly off (optional)</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Weekly off">
          {DAYS.map((d) => {
            const cur = (p.weeklyOff ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
            const on = cur.includes(d.toLowerCase());
            const next = on ? cur.filter((x) => x !== d.toLowerCase()) : [...cur, d.toLowerCase()];
            return <button key={d} type="button" disabled={!canEdit} aria-pressed={on} onClick={() => set({ weeklyOff: DAYS.filter((x) => next.includes(x.toLowerCase())).join(', ') })} className={chip(on)}>{d.slice(0, 3)}</button>;
          })}
          {p.weeklyOff && !(p.weeklyOff ?? '').split(',').every((x) => DAYS.some((d) => d.toLowerCase() === x.trim().toLowerCase())) && <span className={chip(true)}>{p.weeklyOff}</span>}
        </div>
        <p className="mt-1 text-caption text-text-secondary">Leave empty if they are open every day.</p>
      </div>
      <label className="mt-3 flex items-center gap-2 text-body text-text-primary">
        <input type="checkbox" className="h-5 w-5" disabled={!canEdit} checked={!!p.open24h} onChange={(e) => set({ open24h: e.target.checked })} /> Open 24 hours
      </label>
      {!p.open24h && !!p.openingTime && p.openingTime === p.closingTime && <p className="mt-2 text-caption text-error" role="alert">Opening and closing time are the same. If it never closes, tick Open 24 hours.</p>}
      {!p.open24h && !!p.openingTime && !!p.closingTime && p.closingTime < p.openingTime && <p className="mt-2 text-caption text-text-secondary">Closes after midnight, got it.</p>}

      <div className="mt-5">
        <Field label="One-line description (optional)"><textarea className={cn(inputCls, 'h-24 py-2')} maxLength={400} disabled={!canEdit} value={p.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></Field>
      </div>

      <fieldset className="mt-5">
        <legend className="mb-2 text-caption font-semibold text-text-primary">What the café has</legend>
        <div className="flex flex-wrap gap-2">
          {AMENITY_OPTIONS.map((a) => {
            const on = amen.includes(a);
            return (
              <button key={a} type="button" disabled={!canEdit} aria-pressed={on} onClick={() => set({ amenities: on ? amen.filter((x) => x !== a) : [...amen, a] })}
                className={cn('rounded-full border px-3 py-1.5 text-caption font-semibold disabled:opacity-60', on ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-text-secondary')}>{a}</button>
            );
          })}
        </div>
      </fieldset>
    </Section>
  );
}
