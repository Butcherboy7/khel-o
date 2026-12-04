'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardPaste, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { btnPrimary, btnSmall, inputCls } from './bits';
import { isFiller, parsePaste, sameAs, toPatch, withPhoneFromWhatsapp, type Found } from '@/lib/acquisition/smartPaste';
import type { ProfileDraft } from '@/lib/api/acquisition';

interface P { profile: ProfileDraft; onFill: (p: Partial<ProfileDraft>) => void; disabled?: boolean }

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/**
 * "Paste what the owner sent": one box that reads a WhatsApp message, a Maps share or an Instagram link
 * and offers to fill every matching box at once. Pasting anywhere on the page (not in a box) opens it too.
 */
export function SmartPaste({ profile, onFill, disabled }: P) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [off, setOff] = useState<Set<string>>(new Set());
  const [done, setDone] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);

  const cur = profile as Record<string, unknown>;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const found = useMemo(() => withPhoneFromWhatsapp(parsePaste(text), cur), [text]);
  const fresh = found.filter((f) => !sameAs(cur[f.key], f));
  // A box that already holds something different stays unticked until the intern chooses to replace it.
  // Only when the pasted text changes, not on every save of the boxes below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setOff(new Set(fresh.filter((f) => !isFiller(f.key, cur[f.key])).map((f) => f.key))); }, [text]);
  const picked = fresh.filter((f) => !off.has(f.key));

  const start = (t = '') => { setText(t); setDone(0); setOpen(true); if (!t) setTimeout(() => box.current?.focus(), 30); };
  const tryClipboard = async () => {
    try { const t = await navigator.clipboard.readText(); if (t.trim()) { start(t); return; } } catch { /* blocked: fall back to the box */ }
    start();
  };

  useEffect(() => {
    if (disabled) return;
    const on = (e: ClipboardEvent) => {
      if (isTyping(e.target)) return;
      const t = e.clipboardData?.getData('text') ?? '';
      if (t.trim() && parsePaste(t).length) { e.preventDefault(); start(t); }
    };
    document.addEventListener('paste', on);
    return () => document.removeEventListener('paste', on);
  }, [disabled]);

  const fill = () => { onFill(toPatch(picked)); setDone(picked.length); setText(''); };

  if (disabled) return null;
  if (!open) {
    return (
      <button type="button" onClick={tryClipboard} data-tour="smart-paste" className="flex w-full items-center gap-3 rounded-xl border border-dashed border-primary/50 bg-primary/5 p-3 text-left hover:bg-primary/10">
        <ClipboardPaste className="h-5 w-5 flex-shrink-0 text-primary" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-text-primary">Paste what the owner sent</span>
          <span className="block text-caption text-text-secondary">A WhatsApp message, Maps link or Instagram link. We fill the boxes for you.</span>
        </span>
      </button>
    );
  }
  return (
    <div className="rounded-xl border border-primary/40 bg-primary/5 p-3" data-tour="smart-paste">
      <div className="mb-2 flex items-center gap-2">
        <ClipboardPaste className="h-4 w-4 text-primary" aria-hidden />
        <p className="flex-1 text-caption font-semibold text-text-primary">{done ? `Filled ${done} box${done === 1 ? '' : 'es'}. Check them below.` : 'Paste the message or link here'}</p>
        <button type="button" aria-label="Close" onClick={() => { setOpen(false); setText(''); }} className="rounded-lg p-1.5 hover:bg-card"><X className="h-4 w-4" /></button>
      </div>
      <textarea ref={box} aria-label="Paste the owner's message" className={cn(inputCls, 'h-24 py-2')} value={text} onChange={(e) => { setText(e.target.value); setDone(0); }}
        placeholder={'e.g. Open 11 am to 11 pm, Monday closed. Call 98480 12345. insta @respawn.hyd'} />
      {text.trim() && (
        fresh.length === 0 ? (
          <p className="mt-2 text-caption text-text-secondary" role="status">{found.length ? 'Everything here is already filled in.' : 'We couldn’t find a phone, link, timings or Instagram in this. Type those in the boxes below.'}</p>
        ) : (
          <div className="mt-3 space-y-2" role="group" aria-label="What we found">
            <p className="text-caption font-semibold text-text-primary">We found:</p>
            <ul className="space-y-1.5">
              {fresh.map((f: Found) => {
                const had = cur[f.key];
                const on = !off.has(f.key);
                return (
                  <li key={f.key}>
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-card px-3 py-2">
                      <input type="checkbox" className="mt-0.5 h-4 w-4" checked={on} onChange={() => setOff((s) => { const n = new Set(s); if (n.has(f.key)) n.delete(f.key); else n.add(f.key); return n; })} />
                      <span className="min-w-0 flex-1 text-body">
                        <span className="text-text-secondary">{f.label}: </span><span className="break-all font-semibold text-text-primary">{f.show}</span>
                        {!isFiller(f.key, had) && <span className="block text-caption text-text-secondary">Replaces “{String(had)}”</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <button type="button" className={cn(btnPrimary, 'w-full sm:w-auto')} disabled={!picked.length} onClick={fill}><Check className="h-4 w-4" /> Fill in {picked.length} box{picked.length === 1 ? '' : 'es'}</button>
          </div>
        )
      )}
      {!text.trim() && !done && <p className="mt-2 text-caption text-text-secondary">On a phone: press and hold in the box, then tap Paste.</p>}
      {done > 0 && !text && <button type="button" className={cn(btnSmall, 'mt-2')} onClick={() => box.current?.focus()}>Paste another</button>}
    </div>
  );
}
