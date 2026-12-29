'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Circle, Phone, Star } from 'lucide-react';
import { savePriority, type OwnerJob } from '@/lib/api/acquisition';
import type { ApiError } from '@/lib/api/errors';
import { waNumber } from '@/lib/acquisition/phone';
import { ago } from '@/lib/acquisition/words';
import { cn } from '@/lib/cn';
import { btnPrimary } from './bits';
import { ContactButtons } from './ContactButtons';
import { useOwnerJobs } from './OwnerJobs';

const phoneText = (p: string) => { const d = waNumber(p).slice(-10); return `${d.slice(0, 5)} ${d.slice(5)}`; };
const place = (j: OwnerJob) => [j.ownerName, j.area, j.city].filter(Boolean).join(', ');

function PriorityCafe({ j, open, onToggle }: { j: OwnerJob; open: boolean; onToggle: () => void }) {
  const p = j.priority!;
  const qc = useQueryClient();
  const [got, setGot] = useState<number[]>(p.got);
  const [note, setNote] = useState(p.note);
  const save = useMutation({
    mutationFn: () => savePriority(j.cafeId, { got, note, done: true }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['acq'] }),
  });
  const tick = useMutation({
    mutationFn: (next: number[]) => savePriority(j.cafeId, { got: next, note }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['acq', 'owner-jobs'] }),
    onError: () => setGot(p.got),
  });
  // Saved as she types, so a refresh or a phone call in the middle loses nothing.
  const saved = useRef(p.note);
  const { mutate: saveTick } = tick;
  useEffect(() => {
    if (note === saved.current) return;
    const t = setTimeout(() => { saved.current = note; saveTick(got); }, 700);
    return () => clearTimeout(t);
  }, [note, got, saveTick]);
  const err = (save.error ?? tick.error) as unknown as ApiError | null;
  const all = got.length === p.ask.length;
  const toggle = (i: number) => {
    const next = got.includes(i) ? got.filter((x) => x !== i) : [...got, i];
    setGot(next); tick.mutate(next);
  };
  return (
    <li data-testid="priority-cafe">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface">
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-text-primary">{j.name}</span>
          <span className="block text-caption text-text-secondary">{p.why}</span>
          <span className={cn('block text-caption font-semibold', all ? 'text-success' : 'text-error')}>{got.length} of {p.ask.length} answers in</span>
        </span>
        <ChevronDown aria-hidden className={cn('h-5 w-5 flex-none text-text-secondary transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-4 px-4 pb-5">
          <p className="text-body text-text-primary">{place(j)}{j.phone && <> · <a href={`tel:+${waNumber(j.phone)}`} className="whitespace-nowrap underline">{phoneText(j.phone)}</a></>}</p>
          <div>
            <p className="mb-2 text-body text-text-primary"><b>1.</b> Send the message. It is already typed.</p>
            <ContactButtons cafeId={j.cafeId} name={j.name} phone={j.phone ? `+${waNumber(j.phone)}` : null} />
            {j.messagedAt && <p className="mt-1.5 text-caption text-text-secondary">Last message: {ago(j.messagedAt)}</p>}
          </div>
          <fieldset>
            <legend className="mb-1 text-body text-text-primary"><b>2.</b> Tick each answer when it comes.</legend>
            {p.ask.map((a, i) => (
              <label key={a} className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5 text-body text-text-primary">
                <input type="checkbox" checked={got.includes(i)} onChange={() => toggle(i)} className="mt-0.5 h-5 w-5 flex-none accent-primary" />
                <span className={cn(got.includes(i) && 'text-text-secondary line-through')}>{a}</span>
              </label>
            ))}
          </fieldset>
          <div>
            <label htmlFor={`note-${j.id}`} className="mb-1.5 block text-body text-text-primary"><b>3.</b> Write what they told you.</label>
            <textarea id={`note-${j.id}`} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="Example: 4 PS5 Slim, open 11 AM to 11 PM" className="w-full rounded-xl border border-border bg-card px-3 py-2.5 text-body text-text-primary" />
            <Link href={`/intern/cafes/${j.cafeId}`} className="inline-flex min-h-11 items-center text-body font-semibold text-primary-dark underline">Add photos and prices on the café page</Link>
          </div>
          {all
            ? <button type="button" disabled={save.isPending} onClick={() => save.mutate()} className={cn(btnPrimary, 'w-full')}>{save.isPending ? 'Sending…' : 'All done, tell the founder'}</button>
            : <p className="text-caption text-text-secondary">When every answer is ticked, you can tell the founder here.</p>}
          {err && <p className="text-caption text-error" role="alert">{err.message || 'That didn’t save. Try again.'}</p>}
        </div>
      )}
    </li>
  );
}

/** The founder's own picks: what to ask each owner, the message ready, one tick per answer. Gone once every café is finished. */
export function HighPriority() {
  const { data } = useOwnerJobs();
  const jobs = (data?.items ?? []).filter((j) => j.priority);
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  if (!jobs.length) return null;
  const shown = open === undefined ? jobs[0].id : open;
  return (
    <section aria-labelledby="hp-title" data-tour="high-priority">
      <h2 id="hp-title" className="flex items-center gap-2 text-h2 text-text-primary"><Star className="h-5 w-5 flex-none fill-primary text-primary" aria-hidden /> High priority: {jobs.length} café{jobs.length === 1 ? '' : 's'}</h2>
      <p className="mb-3 mt-1 text-body text-text-secondary">Do these first. They want to join KHEL-O and we only need a few answers. Send the WhatsApp message. You don’t need to call.</p>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {jobs.map((j) => <PriorityCafe key={j.id} j={j} open={shown === j.id} onToggle={() => setOpen(shown === j.id ? null : j.id)} />)}
      </ul>
      {(data?.onHold ?? []).map((h) => <p key={h.id} className="mt-3 text-body text-text-secondary"><b className="text-text-primary">On hold: {h.name}.</b> Do not message them now. {h.why}</p>)}
    </section>
  );
}

const TAKE: [string, string][] = [
  ['Owner’s name and mobile number', 'Ask if the same number is on WhatsApp'],
  ['Price card or menu photo', 'Ask them to send it on WhatsApp'],
  ['What setups they have', 'PS5, PS4, Xbox, PC, simulator, VR, pool. How many of each, and which model'],
  ['Price of each setup', 'For 1, 2, 3 and 4 players. Also 30 minutes, if they do it'],
  ['Happy hours or offers', 'Which days, what time, what price'],
  ['Opening and closing time', 'Every day the same? Any day closed?'],
  ['Address and Google Maps link', 'Area and a landmark'],
  ['Photos of the café', 'Outside, inside and each setup'],
];

/** They said yes and got the form but never filled it: a big note to stop waiting, call, and take the details herself. */
export function CallAndFill() {
  const jobs = (useOwnerJobs().data?.items ?? []).filter((j) => j.callNow);
  if (!jobs.length) return null;
  return (
    <section aria-labelledby="caf-title" data-tour="call-and-fill" className="overflow-hidden rounded-2xl border-2 border-primary bg-card">
      <div className="p-4 lg:p-5">
        <h2 id="caf-title" className="flex items-start gap-2.5 text-h2 text-text-primary"><Phone className="mt-1 h-5 w-5 flex-none text-primary" aria-hidden /> Call {jobs.length === 1 ? 'this café' : `these ${jobs.length} cafés`} and take the details on the phone</h2>
        <p className="mt-1.5 text-body text-text-primary">We sent them the form, but they have not filled it. Don’t wait for the form. Call them, ask everything below, and fill it in yourself.</p>
        <h3 className="mt-4 text-h3 text-text-primary">Ask for all of this</h3>
        <ul className="mt-2 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
          {TAKE.map(([what, how]) => (
            <li key={what} className="flex gap-2.5">
              <Circle className="mt-2 h-2 w-2 flex-none fill-primary text-primary" aria-hidden />
              <span className="min-w-0"><span className="block text-body font-semibold text-text-primary">{what}</span><span className="block text-caption text-text-secondary">{how}</span></span>
            </li>
          ))}
        </ul>
      </div>
      <ul className="divide-y divide-border border-t border-border">
        {jobs.map((j) => (
          <li key={j.id} data-testid="call-and-fill-cafe" className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center lg:px-5">
            <div className="min-w-0 flex-1">
              <p className="text-body font-semibold text-text-primary">{j.name}</p>
              <p className="text-caption text-text-secondary">{[place(j), j.phone && phoneText(j.phone)].filter(Boolean).join(' · ')}</p>
              <p className="text-caption text-text-secondary">Form sent {ago(j.sentAt!)}. {j.state === 'not_opened' ? 'Not opened.' : 'Opened, not filled.'}</p>
              {!j.saidYes && <p className="text-caption font-semibold text-text-primary">Nobody has spoken to them yet. First ask if they want to join KHEL-O.</p>}
              <Link href={`/intern/cafes/${j.cafeId}`} className="inline-flex min-h-11 items-center text-body font-semibold text-primary-dark underline">Fill in their details</Link>
            </div>
            <ContactButtons cafeId={j.cafeId} name={j.name} phone={j.phone ? `+${waNumber(j.phone)}` : null} openCafe />
          </li>
        ))}
      </ul>
    </section>
  );
}
