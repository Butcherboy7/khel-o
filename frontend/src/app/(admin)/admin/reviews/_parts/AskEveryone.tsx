'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { reviewAsksAll, markAsked, type AskAllRow } from '@/lib/api/adminReviews';
import { reviewPageLink } from '@/lib/api/reviews';

/** A founder's note, not a form letter. {name}, {cafe} and {link} are filled in. */
const MESSAGE =
  'Hi {name}, this is Abdullah, founder of KHEL-O 🙏 You played at {cafe} using KHEL-O. Could you give me your honest feedback on the KHEL-O app and on {cafe}? You can rate the café here: {link} And just reply to this message with anything about the app, good or bad. Thank you a lot, it helps us more than you know.';

function waLink(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

/** Every past customer at every café, one tap to open WhatsApp with the message ready. */
export function AskEveryone() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['admin', 'review-asks-all'], queryFn: reviewAsksAll, staleTime: 20_000 });
  const asked = useMutation({
    mutationFn: (row: AskAllRow) => markAsked({ cafeId: row.cafeId, userId: row.userId, phone: row.phone as string }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'review-asks-all'] }),
  });
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://khel-o.com';

  function ask(row: AskAllRow) {
    if (!row.phone) return;
    const text = MESSAGE.replace('{name}', row.name).replace(/\{cafe\}/g, row.cafeName).replace('{link}', reviewPageLink(origin, row.cafeSlug, 'whatsapp'));
    window.open(waLink(row.phone, text), '_blank', 'noopener,noreferrer');
    asked.mutate(row);
  }

  const todo = data?.items.filter((r) => r.status === 'new' && r.phone).length ?? 0;
  return (
    <section aria-label="Ask everyone who played" className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
      <h2 className="font-heading text-h3 font-bold text-text-primary">Ask everyone who played</h2>
      <p className="text-caption text-text-secondary">
        Every customer whose booking day has passed, at any café. Tap WhatsApp for a ready message from you asking about the KHEL-O app and the café they visited. They are marked Asked so nobody is asked twice.
        {data ? ` ${todo} still to ask.` : ''}{data?.withoutPhone ? ` ${data.withoutPhone} have no phone number.` : ''}
      </p>
      {isLoading && <div className="h-16 animate-pulse rounded-xl bg-surface" />}
      {data?.items.length === 0 && <p className="text-body text-text-secondary">Nobody yet.</p>}
      <div className="flex max-h-[420px] flex-col gap-2 overflow-auto">
        {data?.items.map((row) => (
          <div key={`${row.userId}-${row.cafeId}`} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3">
            <div className="min-w-0">
              <p className="truncate font-bold text-text-primary">{row.name} <span className="font-normal text-text-secondary">· {row.cafeName}</span></p>
              <p className="text-caption text-text-secondary">{row.phone ?? 'No phone number'}{row.lastVisit ? ` · played ${row.lastVisit.slice(0, 10)}` : ''}</p>
            </div>
            {row.status === 'reviewed' ? (
              <span className="rounded-full bg-success/15 px-3 py-1 text-caption font-bold text-success">Reviewed</span>
            ) : (
              <div className="flex items-center gap-2">
                {row.status === 'asked' && <span className="text-caption font-semibold text-text-secondary">Asked</span>}
                <button type="button" disabled={!row.phone} onClick={() => ask(row)} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#25D366] px-3 font-bold text-[#06210F] disabled:opacity-40">
                  <WhatsAppIcon className="h-4 w-4" /> {row.status === 'asked' ? 'Ask again' : 'WhatsApp'}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
