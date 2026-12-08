'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { saveReviewReply } from '@/lib/api/adminReviews';

/** WhatsApp replies stay in the founder's phone, so paste what they wrote back and it is kept beside their name. */
export function ReplyNote({ target, phone, note, onSaved }: { target: { cafeId?: string; subject?: string }; phone: string; note?: string | null; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(note ?? '');
  const save = useMutation({
    mutationFn: () => saveReviewReply({ ...target, phone, note: text }),
    onSuccess: () => { setOpen(false); onSaved(); },
  });

  if (!open) {
    return (
      <div className="flex flex-col gap-1">
        {note && <p className="whitespace-pre-wrap break-words rounded-lg bg-surface p-2 text-caption text-text-primary"><span className="font-bold">They replied:</span> {note}</p>}
        <button type="button" onClick={() => { setText(note ?? ''); setOpen(true); }} className="w-fit text-caption font-bold text-primary hover:underline">
          {note ? 'Edit reply' : 'Reply received? Paste it'}
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <label className="sr-only" htmlFor={`reply-${phone}`}>What they replied</label>
      <textarea id={`reply-${phone}`} value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} placeholder="Paste what they wrote back on WhatsApp"
        className="w-full rounded-xl border border-border bg-card px-3 py-2 text-body text-text-primary focus:border-primary focus:outline-none" />
      {save.isError && <p className="text-caption font-semibold text-error">Could not save. Tap WhatsApp first so they are marked Asked, then try again.</p>}
      <div className="flex gap-2">
        <button type="button" disabled={save.isPending} onClick={() => save.mutate()} className="inline-flex h-10 items-center rounded-xl bg-primary px-4 font-bold text-white disabled:opacity-60">{save.isPending ? 'Saving…' : 'Save reply'}</button>
        <button type="button" onClick={() => setOpen(false)} className="inline-flex h-10 items-center rounded-xl border border-border px-4 font-bold text-text-secondary">Cancel</button>
      </div>
    </div>
  );
}
