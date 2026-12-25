'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { plainAsk, useMyApplication } from '@/hooks/useMyApplication';
import { useBackCloses } from '@/hooks/useDismiss';

const LATER = 'khelo.fix-later';
// Never over a booking, a payment or the "booking confirmed" moment, and never over the form that does the fixing.
const quiet = (p: string) => /^\/(bookings\/.|drops\/|details\/|list-your-cafe|login|register)/.test(p);
const things = (n: number) => (n === 1 ? 'one thing' : `${n} things`);

/** One line on every page while KHEL-O waits for something from this café's owner. Gone once they send it. */
export function OwnerFixStrip() {
  const pathname = usePathname();
  const { data: mine } = useMyApplication();
  if (mine?.phase !== 'fix' || !mine.fixes?.length || !mine.url || quiet(pathname) || pathname === '/profile') return null;
  return (
    <Link href={mine.url} data-testid="owner-fix-strip" className="mb-4 flex min-h-12 items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2 text-body text-amber-950">
      <span className="min-w-0 flex-1"><b className="break-words">{mine.cafeName}</b> needs {things(mine.fixes.length)} from you</span>
      <span className="inline-flex flex-none items-center font-semibold">Do it <ChevronRight className="h-5 w-5" aria-hidden /></span>
    </Link>
  );
}

/**
 * "NexGen needs 3 things from you", full screen, each time they open KHEL-O, on any phone, until they send it.
 * "Later" hides it for this visit only; a new request from KHEL-O shows it again.
 */
export function OwnerFixGate() {
  const pathname = usePathname();
  const { data: mine } = useMyApplication();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const due = mine?.phase === 'fix' && !!mine.fixes?.length && !!mine.url && !quiet(pathname);
  const round = mine?.askedAt ?? '1';

  useEffect(() => {
    if (!due) { setOpen(false); return; }
    try { if (sessionStorage.getItem(LATER) === round) return; } catch { /* storage blocked: show it */ }
    let timer = 0;
    // Another pop-up is up: wait until it closes, never stack two.
    const show = () => { if (document.querySelector('[role="dialog"][aria-modal="true"]')) timer = window.setTimeout(show, 1500); else setOpen(true); };
    show();
    return () => window.clearTimeout(timer);
  }, [due, round]);

  useEffect(() => {
    if (!open) return;
    const was = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = overflow; was?.focus?.({ preventScroll: true }); };
  }, [open]);

  const later = () => { try { sessionStorage.setItem(LATER, round); } catch { /* it will ask again */ } setOpen(false); };
  useBackCloses(open, later);

  if (!open || !due || !mine) return null;
  const trap = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') return later();
    if (e.key !== 'Tab') return;
    const f = box.current?.querySelectorAll<HTMLElement>('a[href],button');
    if (!f?.length) return;
    const [first, last] = [f[0], f[f.length - 1]];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  return (
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="fix-gate-title" onKeyDown={trap} data-testid="owner-fix-gate"
      className="fixed inset-0 z-[80] flex flex-col bg-card outline-none">
      <div className="mx-auto w-full max-w-lg flex-1 overflow-y-auto px-5 pb-6 pt-[max(40px,env(safe-area-inset-top))]">
        <h2 id="fix-gate-title" className="break-words font-heading text-[26px] font-bold leading-tight text-text-primary [text-wrap:balance]">{mine.cafeName} needs {things(mine.fixes!.length)} from you</h2>
        <p className="mt-2 text-body text-text-secondary">Send {mine.fixes!.length === 1 ? 'it' : 'these'} and we check your café again. Everything else you filled is saved.</p>
        <ul className="mt-5 divide-y divide-border border-y border-border">
          {mine.fixes!.map((f, n) => <li key={`${n}-${f}`} className="break-words py-3 text-body font-semibold text-text-primary">{plainAsk(f)}</li>)}
        </ul>
        <p className="mt-4 text-body text-text-secondary">Can’t do one of them? You can tell us why on the next screen.</p>
      </div>
      <div className="border-t border-border bg-card pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto flex w-full max-w-lg gap-3 px-5">
          <button type="button" onClick={later} className="min-h-12 flex-none rounded-2xl px-5 text-body font-semibold text-text-secondary active:bg-surface">Later</button>
          <Link href={mine.url!} onClick={() => setOpen(false)} className="btn-depth inline-flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-primary px-6 text-body font-bold text-white">Do it now</Link>
        </div>
      </div>
    </div>
  );
}
