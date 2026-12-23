'use client';

import { useState } from 'react';
import { Check, ChevronDown, Copy, Instagram, Pencil, Phone } from 'lucide-react';
import { HelpTip } from './Guide';
import { cn } from '@/lib/cn';
import { btnPrimary, btnSmall, btnSoft, Field, inputCls } from './bits';
import { ago } from '@/lib/acquisition/words';
import { CallScript } from './CallScript';
import { ContactButtons } from './ContactButtons';
import type { CallBody } from '@/lib/api/acquisition';

interface P {
  cafeId: string; onSent?: () => void;
  /** Other ways in, for when the main number doesn't answer. */
  second?: { phone: string; from?: string } | null; instagram?: string | null;
  phone: string | null | undefined; whatsapp?: string | null; lastContactedAt: string | null; ownerName: string | null; disabled?: boolean;
  /** Save a corrected number right here (same autosave as the form below). Absent = read-only. */
  onPhone?: (phone: string) => void;
  onLog: (b: CallBody, message: string) => Promise<boolean>; busy: boolean;
  script?: { cafe: string; city: string; me: string; votes: number; open: boolean };
}

function inHours(h: number) { return new Date(Date.now() + h * 3_600_000); }
function atTime(dayOffset: number, hour: number) { const d = new Date(); d.setDate(d.getDate() + dayOffset); d.setHours(hour, 0, 0, 0); return d; }
/** "This evening" after 6 pm means tomorrow evening. */
const evening = () => (atTime(0, 18) > new Date() ? atTime(0, 18) : atTime(1, 18));
function daysFromNow(n: number) { return atTime(n, 11); }
export { waNumber } from '@/lib/acquisition/phone';
const local = (d: Date) => { const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

export function CallPanel({ cafeId, onSent, second, instagram, phone, whatsapp, lastContactedAt, ownerName, disabled, onLog, busy, script, onPhone }: P) {
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState(phone ?? '');
  const digits = typed.replace(/\D/g, '');
  const typedOk = digits.length >= 10 && !/^0+$/.test(digits.slice(-10));
  const savePhone = () => { if (!typedOk || !onPhone) return; onPhone(typed.trim()); setEditing(false); };
  const [mode, setMode] = useState<null | 'callback' | 'owner' | 'staff' | 'note' | 'no' | 'maybe'>(null);
  const [when, setWhen] = useState(local(evening()));
  const [note, setNote] = useState('');
  const [name, setName] = useState(ownerName ?? '');
  const [reason, setReason] = useState('');
  const [retry, setRetry] = useState('');
  const [copied, setCopied] = useState(false);
  const [more, setMore] = useState(false);
  const [setups, setSetups] = useState('');
  const [gta6, setGta6] = useState<'' | 'yes' | 'no' | 'unsure'>('');
  const [photosBy, setPhotosBy] = useState('');
  const [competitor, setCompetitor] = useState('');
  const [founder, setFounder] = useState(false);
  const [hoursAgo, setHoursAgo] = useState(0);
  const done = () => { setMode(null); setNote(''); setReason(''); setRetry(''); setSetups(''); setGta6(''); setPhotosBy(''); setCompetitor(''); setFounder(false); setHoursAgo(0); };
  // What the founder needs from every real conversation. Sent with every owner outcome.
  const extra = (): Partial<CallBody> => ({
    setups: setups.trim() || undefined, gta6: gta6 || undefined, photosBy: photosBy || undefined, competitor: competitor.trim() || undefined,
    founderCall: founder || undefined, calledAt: hoursAgo ? new Date(Date.now() - hoursAgo * 3_600_000).toISOString() : undefined,
  });
  const chip = (on: boolean) => cn('h-9 rounded-full border px-3 text-caption font-semibold', on ? 'border-primary bg-primary text-white' : 'border-border bg-card text-text-primary');
  // Keep what was typed if saving fails, so nothing has to be typed twice.
  const fire = async (b: CallBody, msg: string) => { if (await onLog(b, msg)) done(); };
  const past = !!when && new Date(when).getTime() < Date.now() - 60_000;
  const quick = (kind: string, label: string, tone = '') => (
    <button type="button" key={kind} disabled={disabled || busy} onClick={() => fire({ kind }, label)} className={cn(btnSoft, 'h-12 justify-start', tone)}>{label}</button>
  );
  return (
    <section className="scroll-mt-32 rounded-2xl border-2 border-primary/30 bg-card p-4" aria-label="Call this café" id="sec-call">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <p className="flex items-center text-caption text-text-secondary"><span className="flex-1">Last contact {ago(lastContactedAt)}</span><HelpTip id="call" className="-my-2 sm:hidden" /></p>
          {editing || (!phone && onPhone) ? (
            <div className="mt-1 flex gap-2">
              <input aria-label="Café phone number" className={cn(inputCls, 'font-data')} inputMode="tel" autoFocus={editing} placeholder="Type the number, e.g. 98765 43210"
                value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') savePhone(); if (e.key === 'Escape') { setEditing(false); setTyped(phone ?? ''); } }} />
              <button type="button" disabled={!typedOk} onClick={savePhone} className={cn(btnPrimary, 'shrink-0')}><Check className="h-4 w-4" /> Save</button>
              {editing && <button type="button" onClick={() => { setEditing(false); setTyped(phone ?? ''); }} className={cn(btnSmall, 'shrink-0')}>Cancel</button>}
            </div>
          ) : (
            <p className="flex items-center gap-2">
              <span className="font-data text-h2 text-text-primary">{phone || 'No phone yet'}</span>
              {phone && onPhone && <button type="button" onClick={() => { setTyped(phone); setEditing(true); }} className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-caption font-semibold text-text-secondary hover:bg-surface hover:text-text-primary" aria-label="Change the phone number"><Pencil className="h-3.5 w-3.5" /> Edit</button>}
            </p>
          )}
          {!phone && !second && !instagram && <p className="mt-1 text-caption text-text-secondary">No number? Find it on Google Maps or the café’s Instagram, type it here and tap Save.</p>}
          {editing && typed && !typedOk && <p className="mt-1 text-caption text-text-secondary">Type all 10 digits.</p>}
        </div>
        {phone && !editing && (
          <div className="flex-1 sm:flex-none" data-tour="call-buttons"><ContactButtons cafeId={cafeId} name={script?.cafe ?? 'the café'} phone={phone} whatsapp={whatsapp} onSent={onSent} /></div>
        )}
        <HelpTip id="call" className="hidden sm:inline-flex" />
      </div>

      {(second || instagram || phone) && !editing && (
        <ul className="mt-3 divide-y divide-border rounded-xl border border-border" aria-label="Other ways to reach them" data-testid="other-ways">
          {second && (
            <li><a href={`tel:${second.phone}`} className="flex min-h-12 items-center gap-3 px-3 py-1.5 hover:bg-surface">
              <Phone className="h-5 w-5 flex-none text-primary" aria-hidden />
              <span className="min-w-0 flex-1"><span className="block text-body font-semibold text-text-primary">Second number <span className="whitespace-nowrap font-data">{second.phone}</span></span>{second.from && <span className="block text-caption text-text-secondary">{second.from}</span>}</span>
              <span className="text-caption font-semibold text-primary-dark">Call</span>
            </a></li>
          )}
          {instagram && (
            <li><a href={`https://ig.me/m/${instagram}`} target="_blank" rel="noreferrer" className="flex min-h-12 items-center gap-3 px-3 py-1.5 hover:bg-surface">
              <Instagram className="h-5 w-5 flex-none text-primary" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-body font-semibold text-text-primary">@{instagram}</span>
              <span className="text-caption font-semibold text-primary-dark">Message</span>
            </a></li>
          )}
          {phone && (
            <li className="hidden lg:block"><button type="button" className="flex min-h-12 w-full items-center gap-3 px-3 py-1.5 text-left hover:bg-surface" onClick={async () => { try { await navigator.clipboard.writeText(phone); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* no clipboard */ } }}>
              <Copy className="h-5 w-5 flex-none text-primary" aria-hidden /><span className="text-body font-semibold text-text-primary">{copied ? 'Copied' : 'Copy the number'}</span>
            </button></li>
          )}
        </ul>
      )}

      {script && <CallScript cafe={script.cafe} city={script.city} me={script.me} votes={script.votes} defaultOpen={script.open} />}

      <p className="mb-2 mt-4 text-caption font-semibold text-text-primary">After the call: what happened? Tap one.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-tour="call-outcomes">
        {quick('no_answer', 'No answer')}
        {quick('busy', 'Line busy')}
        <button type="button" disabled={disabled || busy} onClick={() => setMode('callback')} className={cn(btnSoft, 'h-12 justify-start')}>Call back later</button>
        {quick('wrong_number', 'Wrong number')}
        <button type="button" disabled={disabled || busy} onClick={() => setMode('staff')} className={cn(btnSoft, 'h-12 justify-start')}>Spoke to staff</button>
        <button type="button" disabled={disabled || busy} onClick={() => setMode('owner')} className={cn(btnPrimary, 'h-12 justify-start')} data-testid="spoke-owner">Spoke to owner</button>
      </div>
      <div className="mt-2" data-tour="call-more">
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="inline-flex h-10 items-center gap-1 rounded-lg px-1 text-caption font-semibold text-text-secondary hover:text-text-primary">
          Something else happened <ChevronDown className={cn('h-4 w-4 transition-transform', more && 'rotate-180')} aria-hidden />
        </button>
        {more && (
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" disabled={disabled || busy} className={btnSmall} onClick={() => fire({ kind: 'whatsapp_sent' }, 'WhatsApp message noted')}>I sent a WhatsApp</button>
            <button type="button" disabled={disabled || busy} className={btnSmall} onClick={() => fire({ kind: 'ig_dm_sent' }, 'Instagram message noted')}>I sent an Instagram message</button>
            <button type="button" disabled={disabled || busy} className={btnSmall} onClick={() => fire({ kind: 'wa_requested' }, 'Noted: owner wants it on WhatsApp')}>Owner wants details on WhatsApp</button>
            <button type="button" disabled={disabled || busy} className={btnSmall} onClick={() => setMode('note')}>Write a note</button>
          </div>
        )}
      </div>

      {mode === 'callback' && (
        <div className="mt-4 space-y-3 rounded-xl bg-surface p-3">
          <p className="text-caption font-semibold">When should we call back?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnSmall} onClick={() => setWhen(local(inHours(1)))}>In 1 hour</button>
            <button type="button" className={btnSmall} onClick={() => setWhen(local(evening()))}>{atTime(0, 18) > new Date() ? 'This evening' : 'Tomorrow evening'}</button>
            <button type="button" className={btnSmall} onClick={() => setWhen(local(atTime(1, 11)))}>Tomorrow 11 am</button>
            <button type="button" className={btnSmall} onClick={() => setWhen(local(atTime(2, 11)))}>In 2 days</button>
          </div>
          <input type="datetime-local" aria-label="Call back at" className={cn(inputCls, past && 'border-error')} min={local(new Date())} value={when} onChange={(e) => setWhen(e.target.value)} />
          {past && <p className="text-caption text-error" role="alert">That time has already passed.</p>}
          <input aria-label="Note" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note, e.g. owner is in a meeting" />
          <div className="flex gap-2"><button className={btnSoft} onClick={done}>Cancel</button><button className={cn(btnPrimary, 'flex-1')} disabled={!when || past || busy} onClick={() => fire({ kind: 'call_back', callbackAt: new Date(when).toISOString(), note: note || undefined }, 'Call back scheduled')}>Schedule call back</button></div>
        </div>
      )}

      {mode === 'staff' && (
        <div className="mt-4 space-y-3 rounded-xl bg-surface p-3">
          <input aria-label="Note" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did they say? e.g. owner comes at 6 pm" />
          <div className="flex gap-2"><button className={btnSoft} onClick={done}>Cancel</button><button className={cn(btnPrimary, 'flex-1')} disabled={busy} onClick={() => fire({ kind: 'spoke_staff', note: note || undefined }, 'Saved: spoke to staff')}>Save</button></div>
        </div>
      )}

      {mode === 'owner' && (
        <div className="mt-4 space-y-3 rounded-xl bg-surface p-3">
          <Field label="Owner / manager name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="What do they have? (how many, which)"><input className={inputCls} value={setups} maxLength={120} onChange={(e) => setSetups(e.target.value)} placeholder="e.g. 12 PCs (RTX 3060, 165 Hz), 3 PS5, 1 pool table" /></Field>
          <div><p className="mb-1 text-caption font-semibold">GTA 6?</p><div className="flex flex-wrap gap-2">{([['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={gta6 === v} className={chip(gta6 === v)} onClick={() => setGta6(gta6 === v ? '' : v)}>{l}</button>)}</div></div>
          <div><p className="mb-1 text-caption font-semibold">Photos and price card: when?</p><div className="flex flex-wrap gap-2">{['Already sent', 'Today', 'Tomorrow', 'This week', 'Not agreed'].map((v) => <button key={v} type="button" aria-pressed={photosBy === v} className={chip(photosBy === v)} onClick={() => setPhotosBy(photosBy === v ? '' : v)}>{v}</button>)}</div></div>
          <div><p className="mb-1 text-caption font-semibold">When was the call?</p><div className="flex flex-wrap gap-2">{([[0, 'Just now'], [1, '1 hour ago'], [3, 'Earlier today'], [24, 'Yesterday']] as const).map(([h, l]) => <button key={h} type="button" aria-pressed={hoursAgo === h} className={chip(hoursAgo === h)} onClick={() => setHoursAgo(h)}>{l}</button>)}</div></div>
          <label className="flex items-center gap-2 text-body"><input type="checkbox" className="h-5 w-5" checked={founder} onChange={(e) => setFounder(e.target.checked)} /> The founder should call this owner</label>
          <p className="text-caption font-semibold">How did it go?</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <button className={cn(btnPrimary, 'h-12')} disabled={busy || note.trim().length < 5 || !gta6 || !photosBy} title={note.trim().length < 5 || !gta6 || !photosBy ? 'Answer GTA 6, photos and write a short note first' : undefined} onClick={() => fire({ kind: 'interested', interest: 'interested', ownerName: name || undefined, note: note || undefined, ...extra() }, 'Great, they’re interested!')}>Interested</button>
            <button className={cn(btnSoft, 'h-12')} disabled={busy} onClick={() => setMode('maybe')}>Maybe later</button>
            <button className={cn(btnSoft, 'h-12')} disabled={busy} onClick={() => setMode('no')}>Not interested</button>
          </div>
          <Field label="What did they say? Why are they interested?">
            <textarea className={cn(inputCls, 'h-20 py-2')} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Has 12 PCs and 2 PS5. Wants more evening customers. Will send photos tomorrow." />
          </Field>
          <p className="text-caption text-text-secondary">For “Interested”: pick GTA 6 and photos, and write a line. The founder gets this on their phone.</p>
          <button className={btnSmall} onClick={() => fire({ kind: 'spoke_owner', ownerName: name || undefined, note: note || undefined, ...extra() }, 'Saved: spoke to the owner')}>Just save that I spoke to them</button>
          <button className={cn(btnSmall, 'ml-2')} onClick={done}>Cancel</button>
        </div>
      )}

      {(mode === 'no' || mode === 'maybe') && (
        <div className="mt-4 space-y-3 rounded-xl bg-surface p-3">
          <Field label={mode === 'no' ? 'Why not?' : 'What did they say?'}>
            <select className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Choose…</option><option>Already uses another platform</option><option>Doesn’t want to share prices</option><option>Too busy right now</option><option>Not interested in online bookings</option><option>Wants to talk to the owner</option><option>Other</option>
            </select>
          </Field>
          {reason === 'Already uses another platform' && <Field label="Which one?"><input className={inputCls} value={competitor} maxLength={80} onChange={(e) => setCompetitor(e.target.value)} placeholder="Name of the app or website" /></Field>}
          <Field label={mode === 'no' ? 'Try again in…' : 'Call them again in…'}><select className={inputCls} value={retry} onChange={(e) => setRetry(e.target.value)}><option value="">Don’t schedule</option>{mode === 'maybe' && <option value="2">2 days</option>}<option value="7">1 week</option><option value="14">2 weeks</option><option value="30">1 month</option></select></Field>
          <input aria-label="Note" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" />
          <div className="flex gap-2"><button className={btnSoft} onClick={done}>Cancel</button>
            <button className={cn(btnPrimary, 'flex-1')} disabled={busy}
              onClick={() => fire(mode === 'no'
                ? { kind: 'not_interested', interest: 'not_interested', reason: reason || undefined, retryInDays: retry ? Number(retry) : undefined, ownerName: name || undefined, note: note || undefined, ...extra() }
                : { kind: 'spoke_owner', interest: 'maybe', reason: reason || undefined, ownerName: name || undefined, note: note || undefined, callbackAt: retry ? daysFromNow(Number(retry)).toISOString() : undefined, ...extra() },
              mode === 'no' ? 'Saved: not interested' : retry ? 'Saved: maybe later, follow-up added' : 'Saved: maybe later')}>Save</button></div>
        </div>
      )}

      {mode === 'note' && (
        <div className="mt-4 space-y-3 rounded-xl bg-surface p-3">
          <textarea aria-label="Note" className={cn(inputCls, 'h-24 py-2')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Never write passwords, OTPs or card details." />
          <div className="flex gap-2"><button className={btnSoft} onClick={done}>Cancel</button><button className={cn(btnPrimary, 'flex-1')} disabled={!note.trim() || busy} onClick={() => fire({ kind: 'note', note }, 'Note saved')}>Save note</button></div>
        </div>
      )}
    </section>
  );
}
