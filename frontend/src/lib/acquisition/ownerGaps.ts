import type { OwnerJob } from '@/lib/api/acquisition';
import { ago } from '@/lib/acquisition/words';

const things = (n: number) => `${n} thing${n === 1 ? '' : 's'}`;

/** Where this owner is, in one sentence. */
export function whereTheyAre(j: OwnerJob): string {
  const n = j.need.length;
  switch (j.state) {
    case 'sent_gaps': return `They sent the form, but ${things(n)} ${n === 1 ? 'is' : 'are'} missing.`;
    case 'fix': return j.done.length ? `${things(j.done.length)} filled, ${n} still missing.` : `${things(n)} still missing.`;
    case 'press_send': return 'They filled everything but didn’t press Send.';
    case 'started': return n ? `They started the form. ${things(n)} left.` : 'They filled the form but didn’t press Send.';
    case 'opened': return 'They opened the form but haven’t filled it.';
    case 'not_opened': return 'They haven’t opened the form yet.';
    default: return 'They said yes. Send them the form.';
  }
}

/** One short line for a list: the missing things by name, so she knows before opening it. */
export function shortLine(j: OwnerJob): string {
  if (!['sent_gaps', 'fix', 'started'].includes(j.state) || !j.need.length) return whereTheyAre(j);
  const more = j.need.length - 2;
  return `Missing: ${j.need.slice(0, 2).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}

/** Whether anyone wrote to them, and what that means for her now. */
export function messageLine(j: OwnerJob): string {
  if (!j.messagedAt) return j.state === 'send_form' ? 'Form not sent yet.' : 'Nobody has asked them yet.';
  return j.due ? `Messaged ${ago(j.messagedAt)}, no reply. Call them now.` : `Messaged ${ago(j.messagedAt)}. Give them a day.`;
}

export const askLabel = (j: OwnerJob): string =>
  j.state === 'send_form' ? 'Send the form' : j.messagedAt || j.state === 'not_opened' || j.state === 'opened' ? 'Remind on WhatsApp' : 'Ask on WhatsApp';

/** What the popup has already shown today, so it comes back for a new problem but not for the same one. */
export const seenKey = (j: OwnerJob): string => `${j.id}:${j.state}:${j.need.length}`;
export const popupQueue = (jobs: OwnerJob[], seen: string[]): OwnerJob[] => {
  const due = jobs.filter((j) => j.due);
  return due.some((j) => !seen.includes(seenKey(j))) ? due : [];
};
