'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CarFront, ChevronLeft, ChevronRight, Gamepad2, Glasses, Monitor, X } from 'lucide-react';
import type { SlotChip } from '@/lib/api/counter';
import { PlayStationIcon, XboxIcon } from '@/components/icons/PlatformIcons';
import { ActivityIcon } from '@/components/icons/ActivityIcons';
import { Hint } from './Hint';
import { useSheetHabits } from '@/hooks/useDismiss';

export const rs = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export function fmt12(hhmm: string | null | undefined): string {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hh}:${String(m).padStart(2, '0')} ${ap}` : `${hh} ${ap}`;
}

export function dur(mins: number): string {
  if (!mins) return '0 min';
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

/** The Khelo checkout for exactly this slot, already filled in. `hold` ties it to the café's reservation. */
export function payLinkUrl(o: { cafeId: string; tierId: string; date: string; from: string; minutes: number; hold: string; seats?: number }) {
  const q = new URLSearchParams({
    cafeId: o.cafeId, tierId: o.tierId, date: o.date, time: `${o.from.slice(0, 5)}:00`, dayOffset: '0',
    duration: String(o.minutes / 60), seats: String(o.seats || 1), hold: o.hold,
  });
  return `${window.location.origin}/bookings/new?${q.toString()}`;
}

/** Copy the link, or open WhatsApp with it. Returns false when copying is not allowed (the caller shows the link). */
export async function shareLink(url: string, how: 'copy' | 'whatsapp', message: string, phone?: string | null): Promise<boolean> {
  if (how === 'whatsapp') { window.open(phone && phone.replace(/\D/g, '').length >= 10 ? waUrl(phone, `${message} ${url}`) : `https://wa.me/?text=${encodeURIComponent(`${message} ${url}`)}`, '_blank', 'noopener'); return true; }
  try { await navigator.clipboard.writeText(url); return true; } catch { return false; }
}

/** A WhatsApp chat with this customer, message already typed. Indian 10-digit numbers get +91. */
export function waUrl(phone: string, text: string): string {
  const d = phone.replace(/\D/g, '');
  const n = d.length === 10 ? `91${d}` : d;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

/** The warm "you're booked" message a café sends a customer: confirms the slot, asks them to be on time, and
 *  leaves a Khelo link so they can book their next game the same way. */
export function confirmMessage(o: { name: string | null; cafe: string; date: string; from: string; to: string; cafeId: string; bookingId?: string }): string {
  const first = (o.name || '').trim().split(' ')[0];
  const link = `${window.location.origin}/cafe/${o.cafeId}?utm_source=counter&utm_medium=whatsapp&utm_campaign=slot_confirmed`;
  const pass = o.bookingId ? ` Your entry pass, show it at the counter: ${window.location.origin}/bookings/${o.bookingId}.` : '';
  return `Hi${first ? ` ${first}` : ''}! Your slot at ${o.cafe} is confirmed: ${dayLabel(o.date)}, ${fmt12(o.from)} to ${fmt12(o.to)}.${pass} Please be on time. Hope you have a great game! 🎮 Book your next one in a few taps: ${link}`;
}

export const phoneFmt = (p: string | null) => (p && p.length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : p || '');
export const hhmmOf = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** A selectable pill. Selected = red outline + tick, never colour alone. */
export function Opt({ on, children, onClick, disabled, label, className = '', tourId }: {
  on?: boolean; children: ReactNode; onClick?: () => void; disabled?: boolean; label?: string; className?: string; tourId?: string;
}) {
  return (
    <button
      type="button"
      data-tour={tourId}
      aria-pressed={!!on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border-2 px-4 text-[15px] font-semibold transition-colors disabled:opacity-40 ${
        on ? 'border-primary bg-card text-text-primary' : 'border-transparent bg-surface text-text-primary hover:bg-border/60'
      } ${className}`}
    >
      {on && <span aria-hidden className="text-primary">✓</span>}
      {children}
    </button>
  );
}

/** Bottom sheet on a phone, side panel on a desktop. */
export function Sheet({ title, sub, onClose, children, footer, help }: {
  title: string; sub?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; help?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useSheetHabits(panel, true, onClose);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div ref={panel} className="absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col rounded-t-3xl bg-card shadow-2xl md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[420px] md:rounded-none md:rounded-l-3xl" data-tour="sheet">
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-border md:hidden" />
        <div className="flex items-start justify-between gap-3 px-5 pb-1 pt-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold leading-tight">{title}{help && <Hint id={help} className="ml-1" />}</h2>
            {sub && <p className="text-sm text-text-secondary">{sub}</p>}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface"><X size={20} /></button>
        </div>
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-3">{children}</div>
        {footer && <div className="border-t border-border px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-semibold text-text-secondary">{label}</span>
      {children}
    </label>
  );
}

export const inputCls = 'h-12 w-full min-w-0 rounded-xl border-2 border-border bg-card px-3 text-[15px] outline-none focus:border-primary';

/**
 * The "From what time?" strip. "Now" is its own button beside the strip (never on top of it).
 * Phone: swipe. Mouse: ‹ › arrows, click-and-drag, wheel, and the left/right keys.
 */
export function TimeStrip({ slots, value, onPick, loading, hideNow }: {
  slots: SlotChip[]; value: number | 'now'; onPick: (m: number | 'now') => void; loading?: boolean; hideNow?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; l: number; moved: boolean } | null>(null);
  const [edge, setEdge] = useState({ l: true, r: false });
  const upd = () => {
    const t = ref.current;
    if (t) setEdge({ l: t.scrollLeft <= 2, r: t.scrollLeft >= t.scrollWidth - t.clientWidth - 2 });
  };
  useEffect(() => {
    const t = ref.current;
    if (!t || !slots.length) return;
    const pick = typeof value === 'number' ? t.querySelector<HTMLElement>(`[data-min="${value}"]`) : t.querySelector<HTMLElement>('[data-first-ok="1"]');
    if (pick) t.scrollLeft = pick.offsetLeft - t.clientWidth / 2 + pick.offsetWidth / 2;
    upd();
    // centre on the first render of a slot list only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots.length]);
  useEffect(() => {
    const t = ref.current;
    if (!t) return;
    const w = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { t.scrollLeft += e.deltaY; e.preventDefault(); }
    };
    t.addEventListener('wheel', w, { passive: false });
    return () => t.removeEventListener('wheel', w);
  }, []);
  const firstOk = slots.findIndex((s) => s.ok && !s.past);
  return (
    <div className="flex items-stretch gap-2" data-tour="time">
      {!hideNow && (
        <Opt on={value === 'now'} onClick={() => onPick('now')} className="min-h-[56px] min-w-[84px] flex-col !gap-0 !px-3 leading-tight">
          <b>Now</b>
        </Opt>
      )}
      <div className="relative flex min-w-0 flex-1 items-center gap-1">
        <button type="button" tabIndex={-1} aria-label="Earlier times" disabled={edge.l} onClick={() => ref.current?.scrollBy({ left: -Math.max(120, (ref.current?.clientWidth || 0) * 0.7), behavior: 'smooth' })}
          className="hidden h-14 w-9 shrink-0 place-items-center rounded-xl bg-surface disabled:opacity-30 [@media(hover:hover)_and_(pointer:fine)]:grid"><ChevronLeft size={18} /></button>
        <div
          ref={ref}
          role="group"
          aria-label="From what time"
          onScroll={upd}
          onPointerDown={(e) => { if (e.pointerType === 'mouse' && e.button === 0 && ref.current) drag.current = { x: e.clientX, l: ref.current.scrollLeft, moved: false }; }}
          onPointerMove={(e) => { const d = drag.current; if (d && ref.current) { const dx = e.clientX - d.x; if (Math.abs(dx) > 5) d.moved = true; if (d.moved) ref.current.scrollLeft = d.l - dx; } }}
          onPointerUp={() => { setTimeout(() => { drag.current = null; }, 0); }}
          onPointerLeave={() => { drag.current = null; }}
          onClickCapture={(e) => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault(); } }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            const all = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') || []);
            const i = all.indexOf(document.activeElement as HTMLButtonElement);
            const n = all[i + (e.key === 'ArrowRight' ? 1 : -1)];
            if (n) { n.focus(); e.preventDefault(); }
          }}
          className="flex min-w-0 flex-1 cursor-grab select-none gap-2 overflow-x-auto px-3 pb-1 pt-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [-webkit-mask-image:linear-gradient(90deg,transparent,#000_14px,#000_calc(100%-36px),transparent)] [mask-image:linear-gradient(90deg,transparent,#000_14px,#000_calc(100%-36px),transparent)]"
        >
          {loading && !slots.length ? <span className="px-2 py-4 text-sm text-text-secondary">Loading times…</span> : null}
          {slots.map((s, i) => {
            const disabled = !s.ok;
            return (
              <button
                key={s.minute}
                type="button"
                data-min={s.minute}
                data-first-ok={i === firstOk ? '1' : undefined}
                disabled={disabled}
                aria-pressed={value === s.minute}
                onClick={() => onPick(s.minute)}
                className={`flex min-h-[56px] shrink-0 flex-col items-center justify-center rounded-xl border-2 px-3.5 text-[15px] font-semibold ${
                  value === s.minute ? 'border-primary bg-card' : 'border-transparent bg-surface'
                } ${disabled ? 'opacity-50' : ''} ${s.past && s.ok ? 'text-text-secondary' : ''}`}
              >
                <span>{value === s.minute ? '✓ ' : ''}{fmt12(s.label)}</span>
                {s.reason && <small className="text-[11px] font-bold uppercase tracking-wide text-primary">{s.reason}</small>}
              </button>
            );
          })}
        </div>
        <button type="button" tabIndex={-1} aria-label="Later times" disabled={edge.r} onClick={() => ref.current?.scrollBy({ left: Math.max(120, (ref.current?.clientWidth || 0) * 0.7), behavior: 'smooth' })}
          className="hidden h-14 w-9 shrink-0 place-items-center rounded-xl bg-surface disabled:opacity-30 [@media(hover:hover)_and_(pointer:fine)]:grid"><ChevronRight size={18} /></button>
      </div>
    </div>
  );
}

/** Khelo mark: booked and paid on Khelo. The real logo, never a letter. */
export function KBadge({ withText }: { withText?: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/khelo-logo-32.png" width={16} height={16} alt="" title="Booked and paid on Khelo" className="h-4 w-4 shrink-0 rounded-[5px]" />
      {withText}
    </span>
  );
}

export interface ComingItem { key: string; khelo: boolean; name: string | null; date: string; from: string; to: string; note?: string }

/** Everything booked on this machine or setup from now on (today, tomorrow, next week), folded away until tapped. */
export function ComingUp({ items, title = 'Coming up' }: { items: ComingItem[]; title?: string }) {
  if (!items.length) return null;
  return (
    <details className="group rounded-2xl border border-border bg-card px-3.5 py-2.5">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold [&::-webkit-details-marker]:hidden">
        <span>{title} · {items.length}</span>
        <ChevronRight size={16} className="transition-transform group-open:rotate-90" aria-hidden />
      </summary>
      <ul className="mt-1 divide-y divide-border">
        {items.map((i) => (
          <li key={i.key} className="flex items-start gap-2 py-2 text-sm">
            <span className="mt-0.5 shrink-0">{i.khelo ? <KBadge /> : <span className="inline-block h-4 w-4 rounded-full bg-surface ring-1 ring-border" aria-hidden />}</span>
            <span className="min-w-0">
              <b className="block truncate">{i.name || 'Customer'}</b>
              <span className="text-text-secondary">{dayLabel(i.date)} · {fmt12(i.from)} – {fmt12(i.to)}{i.note ? ` · ${i.note}` : ''}</span>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The setup's icon, the same family the customer side uses (PlayStation, Xbox, PC, racing, VR, activities). */
export function SetupIcon({ setup, className = 'h-5 w-5' }: { setup: { name: string; platform: string | null; taxonomy_key: string | null; activity_kind: string | null }; className?: string }) {
  const text = `${setup.name} ${setup.taxonomy_key || ''}`.toLowerCase();
  const p = (setup.platform || '').toLowerCase();
  if (p.includes('ps') || p.includes('playstation') || text.includes('ps5') || text.includes('ps4') || text.includes('playstation')) return <PlayStationIcon className={className} />;
  if (p.includes('xbox') || text.includes('xbox')) return <XboxIcon className={className} />;
  if (text.includes('sim') || text.includes('racing')) return <CarFront className={className} />;
  if (text.split(/\s+/).includes('vr') || text.includes('virtual')) return <Glasses className={className} />;
  if (p === 'pc' || text.split(/\s+/).includes('pc') || text.includes('gaming pc') || text.includes('rtx')) return <Monitor className={className} />;
  if (setup.activity_kind) return <ActivityIcon activityKind={setup.activity_kind} className={className} />;
  return <Gamepad2 className={className} />;
}

/* ------------------------------------------------------------------ dates (device calendar, café is in India) */
export const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayIso = () => isoOf(new Date());
export const addDaysIso = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return isoOf(d); };
export function dayLabel(iso: string): string {
  const t = todayIso();
  if (iso === t) return 'Today';
  if (iso === addDaysIso(t, 1)) return 'Tomorrow';
  return new Date(`${iso}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Today / Tomorrow / any day, up to `maxDays` ahead. */
export function DateRow({ value, onChange, maxDays = 30 }: { value: string; onChange: (iso: string) => void; maxDays?: number }) {
  const t = todayIso();
  const tm = addDaysIso(t, 1);
  const other = value !== t && value !== tm;
  return (
    <div className="flex flex-wrap items-stretch gap-2" role="group" aria-label="Day" data-tour="day">
      <Opt on={value === t} onClick={() => onChange(t)}>Today</Opt>
      <Opt on={value === tm} onClick={() => onChange(tm)}>Tomorrow</Opt>
      <label className={`relative inline-flex min-h-[48px] min-w-[150px] items-center gap-1.5 rounded-xl border-2 px-3 text-[15px] font-semibold ${other ? 'border-primary bg-card' : 'border-transparent bg-surface'}`}>
        {other && <span aria-hidden className="text-primary">✓</span>}
        <span className="pointer-events-none">{other ? dayLabel(value) : 'Pick a day'}</span>
        <input type="date" aria-label="Pick a day" min={t} max={addDaysIso(t, maxDays)} value={value}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* older browsers open it on their own */ } }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
    </div>
  );
}
