'use client';

import { ArrowRight, CheckCircle2, Phone, Send, Search, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { Readiness } from '@/lib/api/acquisition';
import { btnPrimary, btnSoft } from './bits';
import { jump } from './SidePanel';
import { HelpTip } from './Guide';

interface P {
  readiness: Readiness; phone: string | null | undefined; interest: string | null; reviewState: string;
  canEdit: boolean; unresolved: number; sending: boolean; onSend: () => void; onNext: () => void; finding: boolean;
}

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
