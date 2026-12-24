'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, MessageCircle, Pencil, Phone } from 'lucide-react';
import { GTA6_WORDS, getPriceUpdates, logPriceCheck, type PriceUpdateItem } from '@/lib/api/cafeEdit';
import type { ApiError } from '@/lib/api/errors';
import { hoursText } from '@/lib/format';
import { holidayDaysAhead } from '@/lib/festive';
import { ago } from '@/lib/acquisition/words';
import { waNumber } from '@/components/acquisition/CallPanel';
import { Skeleton, btnPrimary, btnSoft, useToast } from '@/components/acquisition/bits';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { CafeEditSheet } from './CafeEditSheet';
import { cn } from '@/lib/cn';

type Group = PriceUpdateItem['group'];
const GROUPS: { key: Group; title: string }[] = [{ key: 'ask', title: 'Ask these owners' }, { key: 'waiting', title: 'Waiting for their reply' }, { key: 'done', title: 'Up to date' }];
const day = (iso: string) => new Date(`${iso}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const hi = (c: PriceUpdateItem) => `Hi${c.ownerName ? ` ${c.ownerName.split(' ')[0]}` : ''}, this is Abdullah from KHEL-O.`;
const wa = (n: string, text: string) => `https://wa.me/${waNumber(n)}?text=${encodeURIComponent(text)}`;
const prices = (c: PriceUpdateItem) => c.setups.map((s) => `• ${s.name}: ${s.prices}`).join('\n');

const timings = (c: PriceUpdateItem) => (c.openingTime && c.closingTime ? hoursText(c.openingTime, c.closingTime, ' to ') : null);

function askText(c: PriceUpdateItem): string {
  const days = holidayDaysAhead();
  const hours = timings(c);
  const holiday = days.length ? `\n\nWhat time will you open and close on ${days.length > 1 ? `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]}` : days[0]}?` : '';
  const gta = c.gta6 === 'na' ? '' : c.gta6 === 'set' || c.gta6 === 'live' ? '\n\nIs the GTA 6 price still the same?'
    : `\n\nDo you charge a different price for GTA 6? ${c.gta6Listing ? `Before, it was ₹${c.gta6Listing.price}/hr.` : 'If yes, how much for 1 hour?'}`;
  return `${hi(c)} Quick check on ${c.name} so players see the right timings and prices.\n\nTimings on KHEL-O: ${hours ?? 'not added yet. What time do you open and close?'}${holiday}\n\nPrices on KHEL-O:\n${prices(c)}${gta}\n\nIf anything changed, send me the new timings or a photo of your price menu. If not, just reply "same".`;
}
const doneText = (c: PriceUpdateItem) => `${hi(c)} On KHEL-O now:\n${timings(c) ? `• Timings: ${timings(c)}\n` : ''}${prices(c)}${c.slug ? `\n\nSee your page: https://khel-o.com/cafe/${c.slug}` : ''}\n\nTell me if anything is wrong.`;

/** The one line under a café's name. */
function line(c: PriceUpdateItem): string {
  if (c.group === 'waiting') return `Asked ${ago(c.askedAt!)}`;
  if (c.group === 'done') return `Checked ${ago(c.checkedAt!)}`;
  if (c.gta6 === 'ended' && c.gta6Listing?.endsOn) return `GTA 6 ₹${c.gta6Listing.price} ended ${day(c.gta6Listing.endsOn)}`;
  return `${timings(c) ?? 'No timings added'} · ${GTA6_WORDS[c.gta6]}`;
}

function gta6Sentence(c: PriceUpdateItem): string {
  const l = c.gta6Listing;
  if (c.gta6 === 'ended' && l) return `The GTA 6 price (₹${l.price}/hr) ended${l.endsOn ? ` on ${day(l.endsOn)}` : ''}. GTA 6 is charged at the normal price now.`;
  if (c.gta6 === 'live' && l) return `GTA 6 listing running at ₹${l.price}/hr${l.endsOn ? ` until ${day(l.endsOn)}` : ''}.`;
  if (c.gta6 === 'set') return 'GTA 6 has its own price.';
  if (c.gta6 === 'part') return 'One of the setups that runs GTA 6 has no GTA 6 price.';
  return 'No GTA 6 price. GTA 6 is charged at the normal price.';
}

/** Ask owners whether their timings or prices changed, and update them on the spot. */
export function PriceUpdates() {
  const qc = useQueryClient();
  const { toast, node } = useToast();
  const q = useQuery({ queryKey: ['admin', 'price-updates'], queryFn: getPriceUpdates, staleTime: 15_000 });
  const [openId, setOpenId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editTab, setEditTab] = useState<'prices' | 'details'>('prices');
  const edit = (id: string, tab: 'prices' | 'details') => { setEditTab(tab); setEditId(id); };
  const [shown, setShown] = useState<Group | null | undefined>(undefined);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin', 'price-updates'] });
  const note = useMutation({
    mutationFn: ({ id, outcome }: { id: string; outcome: 'asked' | 'same' }) => logPriceCheck(id, outcome),
    onSuccess: (_r, { outcome }) => { toast(outcome === 'asked' ? 'Marked as asked.' : 'Marked up to date.'); if (outcome === 'same') setOpenId(null); refresh(); },
    onError: (e) => toast((e as unknown as ApiError).message || 'That didn’t save. Try again.', 'bad'),
  });
  if (q.isError) return <p className="rounded-2xl border border-border bg-card px-4 py-3 text-body">Couldn’t load the cafés. <button type="button" className="font-semibold text-primary-dark underline" onClick={() => void q.refetch()}>Try again</button></p>;
  if (!q.data) return <Skeleton className="h-48" />;
  const items = q.data.items;
  if (!items.length) return <p className="rounded-2xl border border-border bg-card px-4 py-6 text-body text-text-secondary">No café is live yet.</p>;
  const urgent = (x: PriceUpdateItem) => Number(x.gta6 === 'ended');
  const groups = GROUPS.map((g) => ({ ...g, items: items.filter((c) => c.group === g.key).sort((a, b) => urgent(b) - urgent(a)) })).filter((g) => g.items.length);
  const openGroup = shown === undefined ? groups[0]?.key ?? null : shown;
  const c = items.find((x) => x.cafeId === openId) ?? null;
  return (
    <>
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card" data-testid="price-updates">
        {groups.map((g) => {
          const on = openGroup === g.key;
          return (
            <section key={g.key}>
              <h2>
                <button type="button" aria-expanded={on} onClick={() => setShown(on ? null : g.key)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left">
                  <span className="min-w-0 flex-1 text-h3 text-text-primary">{g.title}</span>
                  <span className="flex-none rounded-full bg-surface px-2.5 py-0.5 text-caption font-bold text-text-primary">{g.items.length}</span>
                  <ChevronDown className={cn('h-5 w-5 flex-none text-text-secondary transition-transform motion-reduce:transition-none', on && 'rotate-180')} aria-hidden />
                </button>
              </h2>
              {on && (
                <ul className="divide-y divide-border border-t border-border bg-surface/60">
                  {g.items.map((x) => (
                    <li key={x.cafeId}>
                      <button type="button" onClick={() => setOpenId(x.cafeId)} data-testid="price-row" className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-body font-semibold text-text-primary">{x.name}</span>
                          <span className={cn('block truncate text-caption', x.gta6 === 'ended' && x.group === 'ask' ? 'font-semibold text-error' : 'text-text-secondary')}>{line(x)}</span>
                        </span>
                        <ChevronRight className="h-5 w-5 flex-none text-text-secondary" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <BottomSheet isOpen={!!c && !editId} onClose={() => setOpenId(null)} title={c?.name} description={c ? [c.area, c.city, c.ownerName && `Owner: ${c.ownerName}`].filter(Boolean).join(' · ') : undefined}>
        {c && (
          <div className="flex flex-col gap-3" data-testid="price-sheet">
            <div className="flex items-center gap-3 rounded-xl bg-surface py-1 pl-3 pr-1" data-testid="timings">
              <p className="min-w-0 flex-1 text-body text-text-primary"><b className="font-semibold">Timings:</b> {timings(c) ?? <span className="font-semibold text-error">not added</span>}</p>
              <button type="button" onClick={() => edit(c.cafeId, 'details')} className="min-h-11 flex-none rounded-xl px-3 text-body font-semibold text-primary-dark underline">Change</button>
            </div>
            <div className="rounded-xl bg-surface px-3 py-2">
              <p className="text-caption font-semibold text-text-primary">Prices on KHEL-O now</p>
              <ul className="text-body text-text-primary">{c.setups.map((s) => <li key={s.id}><b className="font-semibold">{s.name}:</b> {s.prices}</li>)}</ul>
            </div>
            {c.gta6 !== 'na' && <p className={cn('text-body', c.gta6 === 'set' || c.gta6 === 'live' ? 'text-text-primary' : 'font-semibold text-error')}>{gta6Sentence(c)}</p>}
            {(c.askedAt || c.checkedAt) && <p className="text-caption text-text-secondary">{[c.askedAt && `Asked ${ago(c.askedAt)}`, c.checkedAt && `Checked ${ago(c.checkedAt)}`].filter(Boolean).join(' · ')}</p>}
            {c.phones.length === 0 && <p className="text-body font-semibold text-error">No phone number for this owner.</p>}
            {c.phones.map((p) => (
              <div key={p.number} className="flex items-center gap-2">
                <span className="min-w-0 flex-1"><span className="block text-caption text-text-secondary">{p.label}</span><span className="block font-data text-body text-text-primary">{p.number}</span></span>
                <a href={wa(p.number, askText(c))} target="_blank" rel="noopener noreferrer" onClick={() => note.mutate({ id: c.cafeId, outcome: 'asked' })} className={btnPrimary}><MessageCircle className="h-4 w-4" aria-hidden /> Ask</a>
                <a href={`tel:${p.number}`} onClick={() => note.mutate({ id: c.cafeId, outcome: 'asked' })} aria-label={`Call ${p.number}`} className={cn(btnSoft, 'px-3')}><Phone className="h-4 w-4" aria-hidden /></a>
              </div>
            ))}
            {c.group === 'done' && c.phones[0] && <a href={wa(c.phones[0].number, doneText(c))} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-body font-semibold text-primary-dark underline">Send the owner their timings and prices</a>}
            <div className="sticky -bottom-5 -mx-6 -mb-5 flex gap-2 border-t border-border bg-card px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
              <button type="button" disabled={note.isPending} onClick={() => note.mutate({ id: c.cafeId, outcome: 'same' })} className={cn(btnSoft, 'flex-1')}>No change</button>
              <button type="button" onClick={() => edit(c.cafeId, 'prices')} className={cn(btnPrimary, 'flex-1 whitespace-nowrap')}><Pencil className="h-4 w-4" aria-hidden /> Update prices</button>
            </div>
          </div>
        )}
      </BottomSheet>
      <CafeEditSheet cafeId={editId} start={editTab} old={items.find((x) => x.cafeId === editId)?.gta6Listing ?? null} onClose={() => { setEditId(null); refresh(); }} onSaved={refresh} />
      {node}
    </>
  );
}
