'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { GuideId } from '@/lib/acquisition/guides';
import { HelpTip } from './Guide';
import { cn } from '@/lib/cn';
import { STAGE_TONE } from '@/lib/acquisition/words';
import type { Stage } from '@/lib/api/acquisition';

export function StageBadge({ stage, label }: { stage: Stage | string; label: string }) {
  return <span className={cn('inline-flex max-w-full items-center truncate whitespace-nowrap rounded-full px-2.5 py-0.5 text-caption font-semibold', STAGE_TONE[stage] ?? 'bg-surface text-text-secondary')}>{label}</span>;
}

export function Bar({ pct, label, tone = 'primary' }: { pct: number; label?: string; tone?: 'primary' | 'success' }) {
  return (
    <div className="w-full" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="h-2 w-full overflow-hidden rounded-full bg-border">
        <div className={cn('h-full rounded-full transition-all duration-500', tone === 'success' || pct >= 100 ? 'bg-success' : 'bg-primary')} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
      </div>
    </div>
  );
}

export function Section({ id, title, hint, status, children, defaultOpen = true, help }: { id?: string; title: string; hint?: string; status?: ReactNode; children: ReactNode; defaultOpen?: boolean; help?: GuideId }) {
  // On a phone every form starts as one line, so a café is a short list of headings instead of nine screens.
  const [open, setOpen] = useState(() => defaultOpen && (typeof window === 'undefined' || window.innerWidth >= 1024));
  const ref = useRef<HTMLElement>(null);
  // A "what's missing" jump opens a folded section.
  useEffect(() => {
    const el = ref.current;
    const onOpen = () => setOpen(true);
    el?.addEventListener('acq-open', onOpen);
    return () => el?.removeEventListener('acq-open', onOpen);
  }, []);
  return (
    <section ref={ref} id={id} className="scroll-mt-20 rounded-2xl border border-border bg-card">
      <div className="flex items-center gap-1 pr-2">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-3 py-3.5 pl-4 pr-1 text-left">
          <div className="min-w-0 flex-1">
            <h2 className="text-h3 text-text-primary">{title}</h2>
            {hint && <p className="mt-0.5 text-caption text-text-secondary">{hint}</p>}
          </div>
          {status}
          <ChevronDown aria-hidden className={cn('h-5 w-5 flex-shrink-0 text-text-secondary transition-transform', open && 'rotate-180')} />
        </button>
        {help && <HelpTip id={help} />}
      </div>
      {open && <div className="border-t border-border px-4 pb-4 pt-4">{children}</div>}
    </section>
  );
}

/** A plain card on a computer; on a phone it folds to one line, so a long page is a short list of headings. */
export function PhoneFold({ title, hint, children, className, defaultOpen = false }: { title: string; hint?: string; children: ReactNode; className?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section aria-label={title} className={cn('min-w-0 rounded-2xl border border-border bg-card lg:p-4', className)}>
      <h2 className="hidden text-h3 lg:mb-3 lg:block">{title}</h2>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left lg:hidden">
        <span className="min-w-0 flex-1 text-h3 text-text-primary">{title}</span>
        {hint && <span className="flex-none text-caption text-text-secondary">{hint}</span>}
        <ChevronDown aria-hidden className={cn('h-5 w-5 flex-none text-text-secondary transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      <div className={cn('px-4 pb-4 lg:block lg:p-0', !open && 'hidden')}>{children}</div>
    </section>
  );
}

export function Field({ label, hint, children, error }: { label: string; hint?: string; children: ReactNode; error?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-caption font-semibold text-text-primary">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-caption text-text-secondary">{hint}</span>}
      {error && <span className="mt-1 block text-caption text-error">{error}</span>}
    </label>
  );
}

export const inputCls = 'h-11 w-full rounded-xl border border-border bg-surface px-3 text-body text-text-primary placeholder:text-text-secondary/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-60';
export const btnPrimary = 'btn-depth inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-body font-semibold text-white disabled:opacity-40';
export const btnSoft = 'btn-depth-soft inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-body font-semibold text-text-primary disabled:opacity-40';
export const btnSmall = 'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-caption font-semibold text-text-primary hover:bg-surface disabled:opacity-40';

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'bad'; undo?: () => void } | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.undo ? 8000 : 3500);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg ? (
    <div role="status" className={cn('fixed inset-x-4 bottom-36 z-[70] mx-auto flex max-w-md items-center gap-3 rounded-xl px-4 py-3 text-body font-semibold shadow-lg lg:bottom-6', msg.tone === 'ok' ? 'bg-text-primary text-surface' : 'bg-error text-white')}>
      <span className="flex-1">{msg.text}</span>
      {msg.undo && <button type="button" onClick={() => { msg.undo?.(); setMsg(null); }} className="rounded-lg bg-white/20 px-3 py-1 text-caption">Undo</button>}
    </div>
  ) : null;
  return { toast: (text: string, tone: 'ok' | 'bad' = 'ok', undo?: () => void) => setMsg({ text, tone, undo }), node };
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-border p-8 text-center">
      <p className="text-h3 text-text-primary">{title}</p>
      {body && <p className="mx-auto mt-1 max-w-sm text-body text-text-secondary">{body}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/** Back / Next for a long list. It stays in one place, so going through pages is one repeated tap and never a long scroll. */
export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  if (total <= size) return null;
  const pages = Math.ceil(total / size);
  return (
    <nav aria-label="Pages" className="flex items-center gap-2 border-t border-border px-4 py-3">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={cn(btnSoft, 'flex-1 sm:flex-none')}>Back</button>
      <span className="flex-1 whitespace-nowrap text-center text-caption text-text-secondary" aria-live="polite">{(page - 1) * size + 1}–{Math.min(total, page * size)} of {total}</span>
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className={cn(btnSoft, 'flex-1 sm:flex-none')}>Next</button>
    </nav>
  );
}

export function Skeleton({ className = 'h-24' }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-2xl bg-border/60', className)} aria-hidden />;
}
