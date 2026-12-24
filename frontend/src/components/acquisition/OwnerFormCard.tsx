'use client';

import { useState } from 'react';
import { CheckCircle2, Copy, FileText, Loader2, MessageCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { makeOwnerFormLink } from '@/lib/api/ownerForm';
import type { ApiError } from '@/lib/api/errors';
import { ago } from '@/lib/acquisition/words';
import { waNumber } from './CallPanel';
import { btnSoft } from './bits';
import { btnWhatsApp, isMobile } from './ContactButtons';

interface FormState { sentAt?: string | null; openedAt?: string | null; lastOpenedAt?: string | null; submittedAt?: string | null; skipped?: string[] | null; ownerName?: string | null }

/** The private details form for this café: send it on WhatsApp, see if the owner opened / filled it. */
export function OwnerFormCard({ cafeId, phone, whatsapp, state, onSent }: { cafeId: string; phone?: string | null; whatsapp?: string | null; state?: FormState | null; onSent?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const st = state ?? {};
  const to = whatsapp || phone;

  const get = async () => {
    setBusy(true); setMsg('');
    try { return await makeOwnerFormLink(cafeId); } catch (e) { setMsg((e as ApiError)?.message || 'Couldn’t make the link. Try again.'); return null; } finally { setBusy(false); }
  };
  const send = async () => {
    // Open the WhatsApp tab first (synchronously) so phones don't block it as a pop-up, then point it at the message.
    const w = to ? window.open('', '_blank') : null;
    const l = await get();
    if (!l) { w?.close(); return; }
    const url = `https://wa.me/${to ? waNumber(to) : ''}?text=${encodeURIComponent(l.message)}`;
    if (w) w.location.href = url; else window.location.href = url;
    onSent?.();
  };
  const copy = async () => {
    const l = await get();
    if (!l) return;
    try { await navigator.clipboard.writeText(l.message); setMsg('Message with the link copied. Paste it in WhatsApp or Instagram.'); } catch { setMsg(l.url); }
    onSent?.();
  };

  const status = st.submittedAt
    ? { tone: 'bg-emerald-50 text-emerald-900 border-emerald-200', text: `Owner filled it ${ago(st.submittedAt)}${st.ownerName ? ` (${st.ownerName})` : ''}. Their answers are in the boxes below: check them and tap Send to founder.` }
    : st.openedAt ? { tone: 'bg-amber-50 text-amber-900 border-amber-200', text: `Owner opened it ${ago(st.lastOpenedAt ?? st.openedAt)} but hasn’t sent it yet. A gentle reminder on WhatsApp helps.` }
    : st.sentAt ? { tone: 'bg-surface text-text-secondary border-border', text: `Sent ${ago(st.sentAt)}. Not opened yet.` }
    : null;

  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-label="Details form for the owner" data-tour="owner-form">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><FileText className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-h3 text-text-primary">Let the owner fill it</p>
          <p className="text-caption text-text-secondary">The green WhatsApp button sends them the form. They tap what they have, add prices and photos, and it fills this café for you.</p>
        </div>
      </div>
      {status && <p className={cn('mt-3 flex gap-2 rounded-xl border p-3 text-caption', status.tone)}>{st.submittedAt && <CheckCircle2 className="h-4 w-4 shrink-0" />}{status.text}</p>}
      {st.submittedAt && st.skipped && st.skipped.length > 0 && <p className="mt-2 text-caption text-text-secondary">They skipped: {st.skipped.join(', ')}. Ask on the next call.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {/* With a mobile number, the green WhatsApp button at the top already sends this form: one button for one job. */}
        {!isMobile(to) && <button type="button" disabled={busy} onClick={send} className={cn(btnWhatsApp, 'flex-1 sm:flex-none')}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />} {st.sentAt ? 'Send again on WhatsApp' : 'Send form on WhatsApp'}
        </button>}
        <button type="button" disabled={busy} onClick={copy} className={btnSoft}><Copy className="h-4 w-4" /> Copy the form link</button>
      </div>
      {msg && <p className="mt-2 break-all text-caption text-text-secondary" role="status">{msg}</p>}
    </section>
  );
}
