'use client';

import { ArrowRight, BellRing, CheckCircle2, MessageCircle, Phone, PhoneMissed, Send, Search, Sparkles } from 'lucide-react';
import { fmtWhen } from '@/lib/acquisition/words';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { Readiness } from '@/lib/api/acquisition';
import { btnPrimary, btnSmall, btnSoft } from './bits';
import { jump } from './SidePanel';
import { HelpTip } from './Guide';

interface P {
  readiness: Readiness; phone: string | null | undefined; interest: string | null; reviewState: string;
  canEdit: boolean; unresolved: number; sending: boolean; onSend: () => void; onNext: () => void; finding: boolean;
  /** Where the owner's details form is: not sent, sent, opened or filled. */
  form?: 'not_sent' | 'sent' | 'opened' | 'filled';
  /** The latest call outcome, so the card can say what to do after it. */
  last?: { kind: string; at: string } | null;
  /** The next open reminder on this café, if any. */
  reminder?: { dueAt: string } | null;
  onRemind?: (when: Date) => void;
  /** Opens WhatsApp with the form message typed. Absent when the café has no mobile number. */
  onWhatsApp?: () => void;
  /** No main number, but we do have a second number or an Instagram: use that first. */
  other?: { href: string; label: string } | null;
}

const NO_PICKUP = ['no_answer', 'busy', 'switched_off'];
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000);
const tomorrowAt = (h: number) => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(h, 0, 0, 0); return d; };

/**
 * One sentence, one button: what the intern should do right now on this café.
 * Everything else on the page is there to support this one step.
 */
export function NextStep(p: P) {
  const missing = p.readiness.levels.basic.checks.filter((c) => !c.ok);
  const notSpoken = missing.some((c) => c.key === 'spoke');
  const fill = missing.filter((c) => c.key !== 'spoke');

  let icon: ReactNode = <Sparkles className="h-5 w-5" />;
  let title = '';
  let body = '';
  let action: ReactNode = null;
  let tone: 'go' | 'wait' | 'done' = 'go';

  const next = <button type="button" className={btnSoft} onClick={p.onNext} disabled={p.finding}>{p.finding ? 'Finding…' : 'Call the next café'} <ArrowRight className="h-4 w-4" /></button>;

  if (p.reviewState === 'submitted') {
    tone = 'wait'; icon = <CheckCircle2 className="h-5 w-5" />;
    title = 'Sent! Your founder is checking it.';
    body = 'Nothing more to do here. You’ll see it on Today if they ask for a change.';
    action = next;
  } else if (p.reviewState === 'changes_requested' && p.unresolved > 0) {
    title = 'Your founder asked for a few changes';
    body = 'They are listed just below. Fix each one, then tap “Resubmit for review” at the bottom.';
  } else if (p.reviewState === 'published' && !missing.length) {
    tone = 'done'; icon = <CheckCircle2 className="h-5 w-5" />;
    title = 'This café is live on KHEL-O';
    body = 'If the owner tells you something new (a price, a new PS5), change it here and send it again.';
    action = next;
  } else if (p.interest === 'not_interested') {
    tone = 'wait';
    title = 'They said no for now. That’s okay.';
    body = 'We’ll remind you if you set a “try again” date. Move on to the next café.';
    action = next;
  } else if (p.interest === 'maybe' && (p.form ?? 'not_sent') === 'not_sent') {
    tone = 'wait';
    title = 'Neutral: they haven’t decided yet';
    body = 'We’ll remind you if you picked a day to call again. If they say yes, log the call as “Interested”.';
    action = next;
  } else if (notSpoken && p.last && Date.now() - new Date(p.last.at).getTime() < 12 * 3_600_000 && [...NO_PICKUP, 'wrong_number', 'call_back', 'whatsapp_sent', 'ig_dm_sent'].includes(p.last.kind)) {
    const k = p.last.kind;
    if (k === 'wrong_number') {
      icon = <Search className="h-5 w-5" />;
      title = 'That number was wrong';
      body = 'Find the right one on their Google Maps page or Instagram, then type it in the phone box. Then call again.';
      action = <button type="button" className={btnPrimary} onClick={() => jump('phone')}>Change the number <ArrowRight className="h-4 w-4" /></button>;
    } else if (k === 'call_back' || p.reminder) {
      tone = 'wait'; icon = <BellRing className="h-5 w-5" />;
      title = p.reminder ? `We’ll remind you: ${fmtWhen(p.reminder.dueAt)}` : 'Call back is set';
      body = 'It is in your Follow-ups. Nothing more to do here for now.';
      action = next;
    } else if (NO_PICKUP.includes(k)) {
      icon = <PhoneMissed className="h-5 w-5" />;
      title = k === 'busy' ? 'Line was busy' : 'No answer this time';
      body = 'That’s normal. Many cafés pick up in the evening. Set a reminder, or send a WhatsApp, then move on.';
      action = (
        <div className="flex flex-wrap gap-2">
          {p.onRemind && <button type="button" className={btnSmall} onClick={() => p.onRemind!(inHours(2))}><BellRing className="h-3.5 w-3.5" /> In 2 hours</button>}
          {p.onRemind && <button type="button" className={btnSmall} onClick={() => p.onRemind!(tomorrowAt(18))}>Tomorrow evening</button>}
          {p.onWhatsApp && <button type="button" className={btnSmall} onClick={p.onWhatsApp}><MessageCircle className="h-3.5 w-3.5" /> WhatsApp</button>}
          <button type="button" className={btnPrimary} onClick={p.onNext} disabled={p.finding}>{p.finding ? 'Finding…' : 'Next café'} <ArrowRight className="h-4 w-4" /></button>
        </div>
      );
    } else {
      tone = 'wait'; icon = <MessageCircle className="h-5 w-5" />;
      title = 'Message sent. Waiting for a reply';
      body = 'When they reply, open this café and fill in what they said. Meanwhile, call the next one.';
      action = next;
    }
  } else if (!p.phone && p.other) {
    icon = <Phone className="h-5 w-5" />;
    title = 'Step 1: reach them another way';
    body = 'We have no main number for this café. Try this first, and ask them for the number gamers can call.';
    action = <a href={p.other.href} target={p.other.href.startsWith('http') ? '_blank' : undefined} rel="noreferrer" className={btnPrimary}>{p.other.label} <ArrowRight className="h-4 w-4" /></a>;
  } else if (!p.phone) {
    icon = <Search className="h-5 w-5" />;
    title = 'Step 1: find their phone number';
    body = 'Search the café on Google Maps or Instagram. Copy the number into “Phone gamers can call”.';
    action = <button type="button" className={btnPrimary} onClick={() => jump('phone')}>Go to the phone box <ArrowRight className="h-4 w-4" /></button>;
  } else if (notSpoken) {
    icon = <Phone className="h-5 w-5" />;
    title = 'Step 1: call the café';
    body = 'Read “What to say” below while it rings. After the call, tap what happened.';
    action = <a href={`tel:${p.phone}`} className={btnPrimary}><Phone className="h-4 w-4" /> Call now</a>;
  } else if (fill.length && p.interest === 'interested' && (p.form ?? 'not_sent') === 'not_sent') {
    // Fastest path: the owner fills prices, photos and timings themselves. One WhatsApp link.
    icon = <MessageCircle className="h-5 w-5" />;
    title = 'Step 2: send the owner the details form';
    body = 'They said yes, so send one WhatsApp link now, while they remember you. They tap their prices, photos and timings in about 3 minutes, and it fills this page for you.';
    action = <button type="button" className={btnPrimary} onClick={p.onWhatsApp ?? (() => document.querySelector('[data-tour="owner-form"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }))}>Send the form <ArrowRight className="h-4 w-4" /></button>;
  } else if (fill.length && p.form === 'sent') {
    tone = 'wait'; icon = <MessageCircle className="h-5 w-5" />;
    title = 'Form sent. Waiting for the owner';
    body = 'You’ll get a bell when they open it and when they send it. Meanwhile, call the next café.';
    action = next;
  } else if (fill.length) {
    title = fill.length === 1 ? `Almost there: ${fill[0].label}` : `Step 2: fill in ${fill.length} things`;
    body = fill.length === 1 ? fill[0].hint : `Still needed: ${fill.map((c) => c.label).join(' · ')}. Ask the owner, or check their Google Maps page.`;
    action = <button type="button" className={btnPrimary} onClick={() => jump(fill[0].key)}>Fill it in <ArrowRight className="h-4 w-4" /></button>;
  } else if (p.canEdit) {
    tone = 'done'; icon = <Send className="h-5 w-5" />;
    title = 'All done! Send it to your founder';
    body = 'They check it and put it live. Photos and owner confirmation make it even better, but they’re optional.';
    action = <button type="button" className={btnPrimary} onClick={p.onSend} disabled={p.sending} data-testid="next-send"><Send className="h-4 w-4" /> {p.sending ? 'Sending…' : 'Send for review'}</button>;
  } else {
    return null;
  }

  return (
    <section aria-label="What to do next" data-testid="next-step" data-tour="next-step"
      className={cn('flex flex-col gap-3 rounded-2xl border-2 p-4 sm:flex-row sm:items-center',
        tone === 'go' && 'border-primary/40 bg-primary/5', tone === 'wait' && 'border-border bg-card', tone === 'done' && 'border-emerald-300 bg-emerald-50')}>
      <div className="flex min-w-0 flex-1 gap-3">
        <span className={cn('mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full', tone === 'done' ? 'bg-emerald-600 text-white' : tone === 'wait' ? 'bg-surface text-text-secondary' : 'bg-primary text-white')}>{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-h3 text-text-primary">{title}</p>
          <p className="text-body text-text-secondary">{body}</p>
        </div>
      </div>
      <div className="flex flex-shrink-0 items-center gap-1">
        {action && <div className="flex-1 sm:flex-none [&>*]:w-full sm:[&>*]:w-auto">{action}</div>}
        <HelpTip id="cafe" className={action ? '' : 'ml-auto'} />
      </div>
    </section>
  );
}
