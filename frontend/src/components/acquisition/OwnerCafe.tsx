'use client';

import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import { AlertCircle, BellRing, CheckCircle2, MessageCircle, Phone } from 'lucide-react';
import { internNudgesOwner, type OwnerJob, type OwnerRow } from '@/lib/api/acquisition';
import type { ApiError } from '@/lib/api/errors';
import { askLabel, messageLine, whereTheyAre } from '@/lib/acquisition/ownerGaps';
import { cn } from '@/lib/cn';
import { waNumber } from '@/lib/acquisition/phone';
import { btnPrimary, btnSoft } from './bits';
import { LinkOpened } from './LinkOpened';
import { btnWhatsApp, useOwnerWhatsApp } from './ContactButtons';

function Row({ r }: { r: OwnerRow }) {
  const bad = r.missing.length > 0;
  const Icon = bad ? AlertCircle : CheckCircle2;
  // "Opening hours: Opening hours" says nothing twice.
  const items = r.missing.filter((m) => m !== r.label);
  return (
    <li className="flex gap-3 py-2.5">
      <Icon className={cn('mt-0.5 h-5 w-5 flex-none', bad ? 'text-error' : 'text-success')} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-body font-semibold text-text-primary">{r.label}{bad && !items.length && <span className="text-error"> missing</span>}</p>
        {items.map((m) => <p key={m} className="break-words text-body text-error">{m}</p>)}
        {r.value && <p className="break-words text-caption text-text-secondary">{bad ? 'They gave: ' : ''}{r.value}</p>}
      </div>
    </li>
  );
}

/** One owner: what is missing on top, what they gave below. The same in the popup, on a phone and on a computer. */
export function OwnerCafe({ j }: { j: OwnerJob }) {
  const nudge = useMutation({ mutationFn: () => internNudgesOwner(j.cafeId) });
  const err = nudge.error as unknown as ApiError | null;
  const filled = ['sent_gaps', 'fix', 'press_send', 'started'].includes(j.state);
  const missing = j.rows.filter((r) => r.missing.length);
  const gave = j.rows.filter((r) => !r.missing.length && r.value);
  return (
    <div className="space-y-4" data-testid="owner-cafe">
      <div>
        <p className="text-h3 text-text-primary">{whereTheyAre(j)}</p>
        <p className={cn('mt-0.5 text-body', j.due ? 'font-semibold text-error' : 'text-text-secondary')} role="status">{messageLine(j)}</p>
        <div className="mt-1.5 empty:hidden"><LinkOpened opens={j.opens} /></div>
      </div>
      {filled && missing.length > 0 && (
        <section aria-label="Missing">
          <h3 className="text-h3 text-text-primary">Missing</h3>
          <ul className="divide-y divide-border">{missing.map((r) => <Row key={r.key} r={r} />)}</ul>
        </section>
      )}
      {j.done.length > 0 && j.state === 'fix' && <p className="text-body text-text-primary">Filled but not sent yet: {j.done.join(', ')}.</p>}
      {gave.length > 0 && (
        <section aria-label="What we have">
          <h3 className="text-h3 text-text-primary">{filled ? 'They gave us' : 'What we know so far'}</h3>
          <ul className="divide-y divide-border">{gave.map((r) => <Row key={r.key} r={r} />)}</ul>
        </section>
      )}
      {j.extra.length > 0 && <p className="text-caption text-text-secondary">Not asked for, but good to get on a call: {j.extra.join(', ')}.</p>}
      <div className="flex flex-wrap gap-x-5">
        <Link href={`/intern/cafes/${j.cafeId}`} className="inline-flex min-h-11 items-center text-body font-semibold text-primary-dark underline">They told me on a call, I’ll fill it in</Link>
        {j.alertsOn && j.state !== 'sent_gaps' && <button type="button" disabled={nudge.isPending || !!nudge.data} onClick={() => nudge.mutate()} className="inline-flex min-h-11 items-center gap-1.5 text-body font-semibold text-primary-dark underline disabled:no-underline"><BellRing className="h-4 w-4" aria-hidden /> {nudge.data ? (nudge.data.sent ? 'Notification sent' : 'Already notified today') : 'Also send a notification'}</button>}
      </div>
      {err && <p className="text-caption text-error" role="alert">{err.message || 'That didn’t work. Try again.'}</p>}
    </div>
  );
}

/** Red Call left, green WhatsApp right, like every intern screen. The message with the missing list is already typed. */
export function OwnerActions({ j, onSent }: { j: OwnerJob; onSent?: () => void }) {
  const wa = useOwnerWhatsApp(j.cafeId, j.phone, onSent);
  const err = wa.error as unknown as ApiError | null;
  return (
    <div>
      <div className="flex gap-2">
        {j.phone
          ? <a href={`tel:+${waNumber(j.phone)}`} aria-label={`Call ${j.name}`} className={cn(btnPrimary, 'h-12 flex-1 whitespace-nowrap')}><Phone className="h-4 w-4 flex-none" aria-hidden /> Call</a>
          : <Link href={`/intern/cafes/${j.cafeId}#sec-call`} className={cn(btnSoft, 'h-12 flex-1 whitespace-nowrap px-2')}>Find a number</Link>}
        <button type="button" disabled={wa.isPending} onClick={() => wa.mutate()} data-testid="ask-owner" className={cn(btnWhatsApp, 'h-12 flex-[2] whitespace-nowrap px-2')}><MessageCircle className="h-4 w-4 flex-none" aria-hidden /> {wa.isPending ? 'Opening…' : askLabel(j)}</button>
      </div>
      {wa.isSuccess
        ? <p className="mt-2 text-caption font-semibold text-success" role="status">WhatsApp opened with the message typed. Press send there.</p>
        : <p className="mt-2 text-caption text-text-secondary">{j.need.length && ['sent_gaps', 'fix', 'started'].includes(j.state) ? 'The missing list and their link are already typed.' : 'The message and their link are already typed.'}</p>}
      {err && <p className="mt-1 text-caption text-error" role="alert">{err.message || 'That didn’t work. Try again.'}</p>}
    </div>
  );
}
