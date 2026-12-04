'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Clock, Home, Loader2, Plus, Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { getCafes, getToday } from '@/lib/api/acquisition';
import { StageBadge } from './bits';

/** Opens the finder from anywhere: dispatch this, or press Ctrl+K or "/". */
export const openQuickFind = () => window.dispatchEvent(new Event('acq-find'));

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
const looksLikePhone = (s: string) => s.replace(/\D/g, '').length >= 4 && /^[\d\s+()-]+$/.test(s.trim());

interface Row { key: string; label: string; sub?: string; href: string; icon?: React.ReactNode; badge?: React.ReactNode }

/**
 * One search for the whole intern desk: café name, area, phone (an incoming call's number), or Instagram.
 * Empty, it offers the cafés opened last and the main places, so the next move is one tap away.
 */
export function QuickFind() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const show = () => { setOpen(true); setQ(''); setSel(0); };
    const key = (e: KeyboardEvent) => {
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); show(); }
      else if (e.key === '/' && !isTyping(e.target)) { e.preventDefault(); show(); }
    };
    window.addEventListener('acq-find', show);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('acq-find', show); window.removeEventListener('keydown', key); };
  }, []);
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 20); }, [open]);
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 180); return () => clearTimeout(t); }, [q]);

  const today = useQuery({ queryKey: ['acq', 'today'], queryFn: getToday, staleTime: 30_000, enabled: open });
  const res = useQuery({ queryKey: ['acq', 'cafes', 'find', term], queryFn: () => getCafes({ q: term, sort: 'priority', pageSize: 8 }), enabled: open && term.length >= 2, placeholderData: (p) => p });

  const close = () => setOpen(false);
  const go = (href: string) => { close(); router.push(href); };

  let rows: Row[];
  if (term.length >= 2) {
    rows = (res.data?.items ?? []).slice(0, 8).map((c) => ({
      key: c.id, label: c.name + (c.isPractice ? ' (practice)' : ''), sub: [c.area, c.city, looksLikePhone(term) ? c.phone : null].filter(Boolean).join(' · '),
      href: `/intern/cafes/${c.id}`, badge: <StageBadge stage={c.stage} label={c.stageLabel} />,
    }));
    rows.push({ key: 'add', label: looksLikePhone(term) ? 'Add a new café with this number' : `Add “${term}” as a new café`, href: `/intern/cafes?add=${encodeURIComponent(term)}`, icon: <Plus className="h-4 w-4" /> });
  } else {
    const recent = today.data?.recent ?? [];
    rows = [
      ...(today.data?.next ? [{ key: 'next', label: `Call next: ${today.data.next.name}`, sub: today.data.next.why, href: `/intern/cafes/${today.data.next.id}`, icon: <Home className="h-4 w-4" /> }] : []),
      ...recent.slice(0, 5).map((c) => ({ key: c.id, label: c.name, sub: c.area ?? undefined, href: `/intern/cafes/${c.id}`, icon: <Clock className="h-4 w-4" />, badge: <StageBadge stage={c.stage} label={c.stageLabel} /> })),
      { key: 'fu', label: 'Follow-ups', sub: today.data?.dueCount ? `${today.data.dueCount} due` : undefined, href: '/intern/follow-ups', icon: <CalendarClock className="h-4 w-4" /> },
      { key: 'add', label: 'Add a café', href: '/intern/cafes?add=', icon: <Plus className="h-4 w-4" /> },
    ];
  }
  useEffect(() => setSel(0), [term]);

  if (!open) return null;
  const searching = term.length >= 2 && res.isFetching;
  const nothing = term.length >= 2 && res.data && res.data.items.length === 0;

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/50 p-0 sm:p-4 sm:pt-[12vh]" role="dialog" aria-modal="true" aria-label="Find a café" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="flex h-full w-full flex-col bg-card shadow-xl sm:h-auto sm:max-h-[70vh] sm:max-w-lg sm:rounded-2xl">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <Search className="h-5 w-5 flex-shrink-0 text-text-secondary" aria-hidden />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search cafés"
            placeholder="Café name, area, phone or @instagram" inputMode="search" enterKeyHint="go"
            className="h-12 min-w-0 flex-1 bg-transparent text-body text-text-primary placeholder:text-text-secondary/70 focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(rows.length - 1, s + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              else if (e.key === 'Enter' && rows[sel]) { e.preventDefault(); go(rows[sel].href); }
            }} />
          {searching && <Loader2 className="h-4 w-4 animate-spin text-text-secondary" aria-hidden />}
          <button type="button" onClick={close} className="rounded-lg px-2 py-1 text-caption font-semibold text-text-secondary hover:bg-surface sm:hidden">Cancel</button>
          <button type="button" onClick={close} aria-label="Close" className="hidden rounded-lg p-1.5 text-text-secondary hover:bg-surface sm:block"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {term.length < 2 && <p className="px-2 pb-1 pt-1 text-caption font-semibold text-text-secondary">{(today.data?.recent?.length ?? 0) > 0 ? 'Pick up where you left off' : 'Go to'}</p>}
          {nothing && <p className="px-2 py-2 text-body text-text-secondary">No café matches “{term}”.{looksLikePhone(term) ? ' If someone is calling from this number, add the café.' : ' Check the spelling, or add it.'}</p>}
          <ul role="listbox" aria-label="Results">
            {rows.map((r, i) => (
              <li key={r.key} role="option" aria-selected={i === sel}>
                <button type="button" onMouseEnter={() => setSel(i)} onClick={() => go(r.href)}
                  className={cn('flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left', i === sel ? 'bg-primary/10' : 'hover:bg-surface')}>
                  {r.icon && <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-surface text-text-secondary">{r.icon}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-semibold text-text-primary">{r.label}</span>
                    {r.sub && <span className="block truncate text-caption text-text-secondary">{r.sub}</span>}
                  </span>
                  {r.badge && <span className="hidden flex-shrink-0 sm:block">{r.badge}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <p className="hidden border-t border-border px-4 py-2 text-caption text-text-secondary sm:block">Enter opens · ↑ ↓ to move · Esc to close · Ctrl+K or / opens this from anywhere</p>
      </div>
    </div>
  );
}
