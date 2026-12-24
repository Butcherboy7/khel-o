import { Eye, EyeOff } from 'lucide-react';
import type { LinkOpens } from '@/lib/api/acquisition';
import { ago } from '@/lib/acquisition/words';
import { cn } from '@/lib/cn';

/** Whether the owner opened what we sent, in a few words. Null when nothing was sent, or we can't know. */
export function openedText(o?: LinkOpens | null): { seen: boolean; text: string } | null {
  if (!o) return null;
  if (o.askedAt) {
    if (!o.askKnown) return null;
    return o.askSeenAt ? { seen: true, text: `Opened your request ${ago(o.askSeenAt)}` } : { seen: false, text: 'Hasn’t opened your request' };
  }
  if (o.lastAt) return { seen: true, text: `Opened the form ${ago(o.lastAt)}${o.count > 1 ? ` (${o.count} times)` : ''}` };
  return o.sentAt ? { seen: false, text: 'Hasn’t opened the form' } : null;
}

export function LinkOpened({ opens }: { opens?: LinkOpens | null }) {
  const o = openedText(opens);
  if (!o) return null;
  const Icon = o.seen ? Eye : EyeOff;
  return <span data-testid="link-opened" className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-caption font-semibold', o.seen ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900')}><Icon className="h-3.5 w-3.5" aria-hidden />{o.text}</span>;
}
