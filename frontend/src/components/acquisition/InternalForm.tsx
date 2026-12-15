'use client';

import { useEffect, useRef, useState } from 'react';
import { Field, Section, btnSmall, inputCls } from './bits';
import { cn } from '@/lib/cn';
import type { Research, Workspace } from '@/lib/api/acquisition';

interface P { ws: Workspace; canEdit: boolean; save: (body: Record<string, unknown>) => Promise<unknown>; status?: React.ReactNode }
const TAGS: [string, string][] = [['customer_acquisition', 'Getting customers'], ['low_weekday_footfall', 'Quiet weekdays'], ['booking_management', 'Managing bookings'], ['payment_management', 'Payments'], ['pos_requirements', 'Billing / POS'], ['inventory_management', 'Tracking inventory'], ['marketing', 'Marketing'], ['tournaments', 'Tournaments'], ['staff_management', 'Staff'], ['other', 'Something else']];
const CHECKS: [keyof Research, string][] = [['mapsChecked', 'Checked on Google Maps'], ['instagramChecked', 'Checked Instagram'], ['hoursFound', 'Found opening hours'], ['photosSeen', 'Looked at their photos']];

type Fields = { ownerName: string; ownerPhone: string; followers: string; notes: string };
const API_KEY: Record<keyof Fields, string> = { ownerName: 'leadOwnerName', ownerPhone: 'leadOwnerPhone', followers: 'leadIgFollowers', notes: 'leadNotes' };

/**
 * Contact and research notes (internal only, never shown to gamers).
 * Only the boxes the intern actually changed are sent, so a box that is out of date on this screen
 * (say, the owner's name logged from the call panel a moment ago) can never wipe the newer value on the server.
 */
export function InternalForm({ ws, canEdit, save, status }: P) {
  const i = ws.internal;
  const fromServer = (): Fields => ({ ownerName: i.ownerName ?? '', ownerPhone: i.ownerPhone ?? '', followers: i.followers?.toString() ?? '', notes: i.notes ?? '' });
  const [f, setF] = useState<Fields>(fromServer);
  const dirty = useRef<Set<keyof Fields>>(new Set());
  const [fb, setFb] = useState({ tag: 'customer_acquisition', text: '' });
  const [feedback, setFeedback] = useState(ws.record.ownerFeedback);
  const [res, setRes] = useState<Research>(ws.record.research);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Newer values from the server (a call just logged, a refresh) fill any box the intern isn't editing.
  useEffect(() => {
    const srv = fromServer();
    setF((cur) => { const out = { ...cur }; (Object.keys(srv) as (keyof Fields)[]).forEach((k) => { if (!dirty.current.has(k)) out[k] = srv[k]; }); return out; });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i.ownerName, i.ownerPhone, i.followers, i.notes]);
  useEffect(() => { setRes(ws.record.research); }, [ws.record.research]);
  useEffect(() => { setFeedback(ws.record.ownerFeedback); }, [ws.record.ownerFeedback]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const change = (k: keyof Fields, v: string) => {
    setF((cur) => ({ ...cur, [k]: v }));
    dirty.current.add(k);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setF((cur) => {
        const body: Record<string, unknown> = {};
        dirty.current.forEach((key) => { body[API_KEY[key]] = key === 'followers' ? (cur.followers ? Number(cur.followers) : null) : cur[key]; });
        dirty.current.clear();
        void save(body);
        return cur;
      });
    }, 900);
  };

  const r = res;
  const ob = r.onboarding ?? {};
  // Research ticks and onboarding answers: update this screen at once, send only what changed.
  const setR = (p: Record<string, unknown>) => {
    setRes((cur) => ({ ...cur, ...p, onboarding: p.onboarding ? { ...(cur.onboarding ?? {}), ...(p.onboarding as object) } : cur.onboarding } as Research));
    void save({ research: p });
  };
  return (
    <Section id="sec-internal" title="Owner details and private notes" hint="Owner’s email, who runs the counter, wants bookings? Only you and your founder see this" status={status} defaultOpen={ws.record.interest === 'interested' && !ws.record.research?.onboarding?.ownerEmail} help="internal">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Owner / manager name"><input className={inputCls} disabled={!canEdit} value={f.ownerName} onChange={(e) => change('ownerName', e.target.value)} /></Field>
        <Field label="Owner’s own phone" hint="If different from the café’s number"><input className={inputCls} inputMode="tel" disabled={!canEdit} value={f.ownerPhone} onChange={(e) => change('ownerPhone', e.target.value)} placeholder="98765 43210" /></Field>
        <Field label="Instagram followers (roughly)" hint="The café’s Instagram goes in “The café” above"><input className={inputCls} inputMode="numeric" disabled={!canEdit} value={f.followers} onChange={(e) => change('followers', e.target.value.replace(/\D/g, '').slice(0, 9))} placeholder="e.g. 2400" /></Field>
      </div>
      <div className="mt-4"><Field label="Notes"><textarea className={cn(inputCls, 'h-24 py-2')} maxLength={4000} disabled={!canEdit} value={f.notes} onChange={(e) => change('notes', e.target.value)} placeholder="Anything useful. Never write passwords, OTPs or card details." /></Field></div>

      <fieldset className="mt-5"><legend className="mb-2 text-caption font-semibold text-text-primary">Research done</legend>
        <div className="grid gap-2 sm:grid-cols-2">{CHECKS.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-body"><input type="checkbox" className="h-5 w-5" disabled={!canEdit} checked={r[k] === true} onChange={(e) => setR({ [k]: e.target.checked })} />{l}</label>)}</div>
      </fieldset>

      <fieldset className="mt-5"><legend className="mb-2 text-caption font-semibold text-text-primary">For the founder’s onboarding call</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-body"><input type="checkbox" className="h-5 w-5" disabled={!canEdit} checked={ob.wantsBookings === true} onChange={(e) => setR({ onboarding: { wantsBookings: e.target.checked } })} />Wants to take bookings on KHEL-O</label>
          <Field label="Owner’s email (for their login)"><input className={inputCls} type="email" inputMode="email" autoCapitalize="none" disabled={!canEdit} defaultValue={ob.ownerEmail ?? ''} placeholder="name@gmail.com" onBlur={(e) => { if (e.target.value.trim() !== (ob.ownerEmail ?? '')) setR({ onboarding: { ownerEmail: e.target.value.trim() } }); }} /></Field>
          <Field label="Who runs the counter?"><input className={inputCls} disabled={!canEdit} defaultValue={ob.opsName ?? ''} onBlur={(e) => { if (e.target.value.trim() !== (ob.opsName ?? '')) setR({ onboarding: { opsName: e.target.value.trim() } }); }} /></Field>
          <Field label="Their phone"><input className={inputCls} inputMode="tel" disabled={!canEdit} defaultValue={ob.opsPhone ?? ''} placeholder="98765 43210" onBlur={(e) => { if (e.target.value.trim() !== (ob.opsPhone ?? '')) setR({ onboarding: { opsPhone: e.target.value.trim() } }); }} /></Field>
        </div>
      </fieldset>

      <div className="mt-5">
        <p className="mb-2 text-caption font-semibold text-text-primary">What does the owner struggle with?</p>
        <ul className="mb-2 space-y-1">{feedback.map((x, k) => <li key={k} className="rounded-lg bg-surface px-3 py-2 text-body"><b className="text-caption text-text-secondary">{TAGS.find((t) => t[0] === x.tag)?.[1]}: </b>{x.text}</li>)}</ul>
        {canEdit && (
          <div className="grid gap-2 sm:grid-cols-[200px_1fr_auto]">
            <select aria-label="Topic" className={inputCls} value={fb.tag} onChange={(e) => setFb({ ...fb, tag: e.target.value })}>{TAGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <input aria-label="What they said" className={inputCls} value={fb.text} maxLength={600} onChange={(e) => setFb({ ...fb, text: e.target.value })} placeholder="What they said, in their words" />
            <button type="button" className={btnSmall} disabled={!fb.text.trim()} onClick={() => { const item = { tag: fb.tag, text: fb.text.trim() }; void save({ ownerFeedbackAdd: item }).then((ok) => { if (ok) setFeedback((cur) => [...cur, { ...item, at: new Date().toISOString(), by: '' } as (typeof cur)[number]]); }); setFb({ ...fb, text: '' }); }}>Add</button>
          </div>
        )}
      </div>
    </Section>
  );
}
