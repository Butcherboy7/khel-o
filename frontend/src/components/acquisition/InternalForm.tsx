'use client';

import { useEffect, useRef, useState } from 'react';
import { Field, Section, btnSmall, inputCls } from './bits';
import { cn } from '@/lib/cn';
import type { Research, Workspace } from '@/lib/api/acquisition';

interface P { ws: Workspace; canEdit: boolean; save: (body: Record<string, unknown>) => Promise<unknown>; status?: React.ReactNode }
const TAGS: [string, string][] = [['customer_acquisition', 'Getting customers'], ['low_weekday_footfall', 'Quiet weekdays'], ['booking_management', 'Managing bookings'], ['payment_management', 'Payments'], ['pos_requirements', 'Billing / POS'], ['inventory_management', 'Tracking inventory'], ['marketing', 'Marketing'], ['tournaments', 'Tournaments'], ['staff_management', 'Staff'], ['other', 'Something else']];
const CHECKS: [keyof Research, string][] = [['mapsChecked', 'Checked on Google Maps'], ['instagramChecked', 'Checked Instagram'], ['hoursFound', 'Found opening hours'], ['photosSeen', 'Looked at their photos']];

/** Saves the contact and research notes (internal only, never shown to gamers). */
export function InternalForm({ ws, canEdit, save, status }: P) {
  const i = ws.internal;
  const [f, setF] = useState({ ownerName: i.ownerName ?? '', ownerPhone: i.ownerPhone ?? '', instagram: i.instagram ?? '', followers: i.followers?.toString() ?? '', notes: i.notes ?? '' });
  const [fb, setFb] = useState({ tag: 'customer_acquisition', text: '' });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void save({ leadOwnerName: f.ownerName, leadOwnerPhone: f.ownerPhone || undefined, leadInstagram: f.instagram || undefined, leadIgFollowers: f.followers ? Number(f.followers) : undefined, leadNotes: f.notes }); }, 900);
    return () => { if (timer.current) clearTimeout(timer.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);
  const r = ws.record.research;
  const ob = r.onboarding ?? {};
  const setR = (p: Record<string, unknown>) => save({ research: p });
  return (
    <Section id="sec-internal" title="E · Contact and notes (only we see this)" hint="Who you spoke to, what you learned, what they struggle with" status={status} defaultOpen={false}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Owner / manager name"><input className={inputCls} disabled={!canEdit} value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} /></Field>
        <Field label="Owner’s phone"><input className={inputCls} inputMode="tel" disabled={!canEdit} value={f.ownerPhone} onChange={(e) => setF({ ...f, ownerPhone: e.target.value })} /></Field>
        <Field label="Instagram handle"><input className={inputCls} disabled={!canEdit} value={f.instagram} onChange={(e) => setF({ ...f, instagram: e.target.value })} /></Field>
        <Field label="Instagram followers"><input className={inputCls} inputMode="numeric" disabled={!canEdit} value={f.followers} onChange={(e) => setF({ ...f, followers: e.target.value.replace(/\D/g, '') })} /></Field>
      </div>
      <div className="mt-4"><Field label="Notes"><textarea className={cn(inputCls, 'h-24 py-2')} maxLength={4000} disabled={!canEdit} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Anything useful. Never write passwords, OTPs or card details." /></Field></div>

      <fieldset className="mt-5"><legend className="mb-2 text-caption font-semibold text-text-primary">Research done</legend>
        <div className="grid gap-2 sm:grid-cols-2">{CHECKS.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-body"><input type="checkbox" className="h-5 w-5" disabled={!canEdit} checked={r[k] === true} onChange={(e) => setR({ [k]: e.target.checked })} />{l}</label>)}</div>
      </fieldset>

      <fieldset className="mt-5"><legend className="mb-2 text-caption font-semibold text-text-primary">For the founder’s onboarding call</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-body"><input type="checkbox" className="h-5 w-5" disabled={!canEdit} checked={ob.wantsBookings === true} onChange={(e) => setR({ onboarding: { ...ob, wantsBookings: e.target.checked } })} />Wants to take bookings on KHEL-O</label>
          <Field label="Owner’s email (for their login)"><input className={inputCls} type="email" disabled={!canEdit} defaultValue={ob.ownerEmail ?? ''} onBlur={(e) => setR({ onboarding: { ...ob, ownerEmail: e.target.value } })} /></Field>
          <Field label="Who runs the counter?"><input className={inputCls} disabled={!canEdit} defaultValue={ob.opsName ?? ''} onBlur={(e) => setR({ onboarding: { ...ob, opsName: e.target.value } })} /></Field>
          <Field label="Their phone"><input className={inputCls} inputMode="tel" disabled={!canEdit} defaultValue={ob.opsPhone ?? ''} onBlur={(e) => setR({ onboarding: { ...ob, opsPhone: e.target.value } })} /></Field>
        </div>
      </fieldset>

      <div className="mt-5">
        <p className="mb-2 text-caption font-semibold text-text-primary">What does the owner struggle with?</p>
        <ul className="mb-2 space-y-1">{ws.record.ownerFeedback.map((x, k) => <li key={k} className="rounded-lg bg-surface px-3 py-2 text-body"><b className="text-caption text-text-secondary">{TAGS.find((t) => t[0] === x.tag)?.[1]}: </b>{x.text}</li>)}</ul>
        {canEdit && (
          <div className="grid gap-2 sm:grid-cols-[200px_1fr_auto]">
            <select aria-label="Topic" className={inputCls} value={fb.tag} onChange={(e) => setFb({ ...fb, tag: e.target.value })}>{TAGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <input aria-label="What they said" className={inputCls} value={fb.text} maxLength={600} onChange={(e) => setFb({ ...fb, text: e.target.value })} placeholder="What they said, in their words" />
            <button type="button" className={btnSmall} disabled={!fb.text.trim()} onClick={() => { void save({ ownerFeedbackAdd: fb }); setFb({ ...fb, text: '' }); }}>Add</button>
          </div>
        )}
      </div>
    </Section>
  );
}
