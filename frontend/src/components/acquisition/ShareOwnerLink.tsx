'use client';

import { useState } from 'react';
import { Check, Copy, Loader2, MessageCircle } from 'lucide-react';
import { makeOwnerFormLink } from '@/lib/api/ownerForm';
import type { ApiError } from '@/lib/api/errors';
import { cn } from '@/lib/cn';
import { waNumber } from './CallPanel';
import { btnPrimary, btnSoft } from './bits';

/**
 * Two buttons that get an owner's details: WhatsApp the form link, or copy it.
 * With a café it is that café's own private link; without one it is the open "list your café" link, tagged so the café comes to this intern.
 */
export function ShareOwnerLink({ cafeId, phone, internId, message, compact }: { cafeId?: string; phone?: string | null; internId?: string; message?: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');
  const open = `${typeof window === 'undefined' ? 'https://khel-o.com' : window.location.origin}/list-your-cafe${internId ? `?by=${internId}` : ''}`;
  const get = async (): Promise<{ url: string; message: string } | null> => {
    if (!cafeId) return { url: open, message: `Hi! Get your gaming café listed on KHEL-O, free. It takes about 5 minutes on your phone:\n${open}` };
    setBusy(true); setErr('');
    try { const l = await makeOwnerFormLink(cafeId); return { url: l.url, message: message ? `${message}\n${l.url}` : l.message }; }
    catch (e) { setErr((e as ApiError)?.message || 'Couldn’t make the link. Try again.'); return null; } finally { setBusy(false); }
  };
  const send = async () => {
    const w = cafeId ? window.open('', '_blank') : null;      // opened inside the tap, so phones don't block it
    const l = await get();
    if (!l) { w?.close(); return; }
    const url = `https://wa.me/${phone ? waNumber(phone) : ''}?text=${encodeURIComponent(l.message)}`;
    if (w) w.location.href = url; else window.open(url, '_blank', 'noopener');
  };
  const copy = async () => {
    const l = await get();
    if (!l) return;
    try { await navigator.clipboard.writeText(l.url); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setErr(l.url); }
  };
  return (
    <div>
      <div className={cn('flex flex-wrap gap-2', compact && 'gap-1.5')}>
        <button type="button" disabled={busy} onClick={() => void copy()} className={cn(btnSoft, 'min-h-11 flex-1 justify-center sm:flex-none')}>{copied ? <Check className="h-4 w-4 text-success" /> : busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />} {copied ? 'Link copied' : 'Copy link'}</button>
        <button type="button" disabled={busy} onClick={() => void send()} className={cn(btnPrimary, 'min-h-11 flex-1 justify-center border-transparent bg-[#1f7d47] [--edge:#14522f] hover:bg-[#1a6b3c] sm:flex-none')}><MessageCircle className="h-4 w-4" /> WhatsApp it</button>
      </div>
      {err && <p className="mt-1 break-all text-caption text-error" role="alert">{err}</p>}
    </div>
  );
}
