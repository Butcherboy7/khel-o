'use client';

import { useState } from 'react';
import { Check, Circle } from 'lucide-react';
import { CafeCard } from '@/components/customer/CafeCard';
import { Bar } from './bits';
import { HelpTip } from './Guide';
import { cn } from '@/lib/cn';
import { KIND_TEXT, fmtWhen } from '@/lib/acquisition/words';
import { buildPreviewCafe } from '@/lib/acquisition/preview';
import type { Listing, LogEntry, Readiness, Workspace } from '@/lib/api/acquisition';

const LVL = { basic: 'Basic', verified: 'Verified', full: 'Full' } as const;
const LVL_SUB = { basic: 'Needed to send', verified: 'Photos + owner OK', full: 'Founder’s step' } as const;
const SECTION_OF: Record<string, string> = { name: 'sec-profile', area: 'sec-profile', address: 'sec-profile', maps: 'sec-profile', phone: 'sec-profile', hours: 'sec-profile', inventory: 'sec-setups', prices: 'sec-setups', gpu: 'sec-setups', games: 'sec-setups', photos: 'sec-photos', confirmed: 'sec-confirm', owner_confirmed: 'sec-confirm', founder_call: 'sec-internal', onboarding: 'sec-internal', owner_spoke: 'sec-call', spoke: 'sec-call', console_model: 'sec-setups', cover: 'sec-photos', exterior: 'sec-photos', pc: 'sec-photos', pincode: 'sec-profile', owner_email: 'sec-internal', ops_contact: 'sec-internal', wants_bookings: 'sec-internal', price: 'sec-setups', what: 'sec-confirm' };

/** Open the right form section and put the cursor in the exact box when we know it. */
export function jump(key: string) { window.dispatchEvent(new CustomEvent('acq-jump', { detail: { id: SECTION_OF[key] ?? 'sec-profile', key } })); }

export function PreviewCard({ ws, eff }: { ws: Workspace; eff: Listing }) {
  return (
    <div aria-label="How the café card will look" data-tour="preview">
      <h3 className="mb-2 text-h3 text-text-primary">How gamers will see it</h3>
      <div className="pointer-events-none select-none" aria-hidden={false}><CafeCard cafe={buildPreviewCafe(ws, eff)} /></div>
      <p className="mt-2 text-caption text-text-secondary">Updates as you type. Photos with “permission pending” are left out.</p>
    </div>
  );
}

export function Checklist({ readiness }: { readiness: Readiness }) {
  const [lvl, setLvl] = useState<'basic' | 'verified' | 'full'>('basic');
  const L = readiness.levels[lvl];
  return (
    <div className="rounded-2xl border border-border bg-card p-4" aria-label="Readiness" data-tour="checklist">
      <div className="mb-3 flex items-center"><h3 className="flex-1 text-h3 text-text-primary">What’s missing</h3><HelpTip id="checklist" className="-my-2" /></div>
      <div className="grid grid-cols-3 gap-2" role="tablist">
        {(Object.keys(LVL) as (keyof typeof LVL)[]).map((k) => (
          <button key={k} role="tab" aria-selected={lvl === k} onClick={() => setLvl(k)} className={cn('rounded-xl border p-2 text-left', lvl === k ? 'border-primary bg-primary/5' : 'border-border')}>
            <p className="text-caption font-semibold text-text-primary">{LVL[k]}</p>
            <p className="text-[11px] leading-tight text-text-secondary">{LVL_SUB[k]}</p>
            <p className="font-heading text-h3 text-text-primary">{readiness.levels[k].pct}%</p>
            <Bar pct={readiness.levels[k].pct} label={`${LVL[k]} readiness`} />
          </button>
        ))}
      </div>
      <p className="mt-3 text-caption text-text-secondary">{lvl === 'basic' ? (L.pct >= 100 ? 'Basic is done. You can send it for review.' : 'Tap anything with an orange circle to fill it in.') : lvl === 'verified' ? 'Optional, but cafés with photos get many more bookings.' : 'Your founder finishes this part on a call with the owner.'}</p>
      <ul className="mt-2 space-y-1.5">
        {L.checks.map((c) => (
          <li key={c.key}>
            <button type="button" disabled={c.ok} onClick={() => jump(c.key)} className="flex w-full items-start gap-2 text-left">
              {c.ok ? <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-success" aria-hidden /> : <Circle className="mt-0.5 h-4 w-4 flex-shrink-0 text-warning" aria-hidden />}
              <span className="text-body">
                <span className={c.ok ? 'text-text-secondary' : 'font-semibold text-text-primary'}>{c.label}</span>
                {!c.ok && <span className="block text-caption text-text-secondary">{c.hint}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function History({ items, onUndo, meId, onMore, hasMore }: { items: LogEntry[]; onUndo: (l: LogEntry) => void; meId?: string; onMore?: () => void; hasMore?: boolean }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4" aria-label="History" data-tour="history">
      <h3 className="mb-2 text-h3 text-text-primary">History</h3>
      {items.length === 0 && <p className="text-body text-text-secondary">Nothing yet. Your first call will show up here.</p>}
      <ol className="space-y-3">
        {items.map((l) => {
          const recent = l.byId === meId && Date.now() - new Date(l.createdAt).getTime() < 60_000 && !['submitted', 'review', 'stage_change'].includes(l.kind);
          return (
            <li key={l.id} className="border-l-2 border-border pl-3">
              <p className="text-body font-semibold text-text-primary">{KIND_TEXT[l.kind] ?? l.kind}</p>
              {l.note && <p className="text-body text-text-secondary">{l.note}</p>}
              <p className="text-caption text-text-secondary">{fmtWhen(l.createdAt)} · {l.by || 'System'} {recent && <button type="button" onClick={() => onUndo(l)} className="ml-2 font-semibold text-primary underline">Undo</button>}</p>
            </li>
          );
        })}
      </ol>
      {hasMore && onMore && <button type="button" onClick={onMore} className="mt-3 text-caption font-semibold text-primary">Show older</button>}
    </div>
  );
}
