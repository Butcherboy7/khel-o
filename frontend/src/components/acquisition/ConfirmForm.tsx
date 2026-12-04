'use client';

import { Field, Section, inputCls } from './bits';
import type { Draft, Listing, PricingExtras } from '@/lib/api/acquisition';

interface P { eff: Listing; canEdit: boolean; update: (d: Draft) => void; status?: React.ReactNode }
const WHAT = [['inventory', 'The setups and how many'], ['pricing', 'The prices'], ['hours', 'Opening hours'], ['photos', 'That we may use the photos']] as const;

export function ConfirmForm({ eff, canEdit, update, status }: P) {
  const x = eff.pricingExtras;
  const set = (p: Partial<PricingExtras>) => update({ pricingExtras: { ...x, ...p } });
  const what = eff.ownerConfirmed.what ?? [];
  const toggle = (k: string) => update({ ownerConfirmed: { ...eff.ownerConfirmed, what: what.includes(k) ? what.filter((w) => w !== k) : [...what, k] } });
  const T = (k: keyof PricingExtras, label: string, ph: string) => (
    <Field label={label}><input className={inputCls} disabled={!canEdit} value={(x[k] as string) ?? ''} placeholder={ph} onChange={(e) => set({ [k]: e.target.value })} /></Field>
  );
  return (
    <Section id="sec-confirm" title="Special prices and owner OK" hint="Optional: weekend prices, memberships, what the owner confirmed" status={status} defaultOpen={false} help="confirm">
      <div className="grid gap-4 sm:grid-cols-2">
        {T('weekend', 'Weekend pricing', 'e.g. ₹20 more on Sat–Sun')}
        {T('peak', 'Peak hours', 'e.g. 6–10 pm')}
        {T('offPeak', 'Off-peak / morning offers', 'e.g. 10 am–2 pm ₹60/hr')}
        {T('memberships', 'Memberships', 'e.g. ₹999 for 15 hours')}
        {T('dayPass', 'Day pass', '')}
        {T('groupOffers', 'Group / party offers', '')}
        <Field label="Are taxes included in the prices?">
          <select className={inputCls} disabled={!canEdit} value={x.taxesIncluded ?? 'unknown'} onChange={(e) => set({ taxesIncluded: e.target.value as PricingExtras['taxesIncluded'] })}>
            <option value="unknown">Don’t know yet</option><option value="yes">Yes, included</option><option value="no">No, extra</option>
          </select>
        </Field>
      </div>
      <fieldset className="mt-6">
        <legend className="mb-2 text-caption font-semibold text-text-primary">The owner has confirmed (tick only what they said clearly)</legend>
        <div className="space-y-2">
          {WHAT.map(([k, l]) => (
            <label key={k} className="flex items-center gap-2 text-body text-text-primary"><input type="checkbox" className="h-5 w-5" disabled={!canEdit} checked={what.includes(k)} onChange={() => toggle(k)} />{l}</label>
          ))}
        </div>
      </fieldset>
    </Section>
  );
}
