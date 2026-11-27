'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { trackAction } from '@/lib/api/analyticsEvents';

const CHOICES = [
  { id: 'yes', label: 'Yes, on PC' },
  { id: 'maybe', label: 'Maybe, I will see' },
  { id: 'no', label: 'No, console is fine' },
] as const;

/** One-tap interest poll. Stored only as an anonymous count of answers (no name, no number). */
export function PcPoll({ source }: { source: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <section aria-labelledby="pc-poll-h" className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-4 md:p-6">
      <h2 id="pc-poll-h" className="font-heading text-h2 text-text-primary text-balance">Would you play GTA VI on PC?</h2>
      {picked ? (
        <p role="status" className="flex items-center gap-2 text-body text-text-primary">
          <Check aria-hidden="true" className="h-5 w-5 text-[#1C9E50]" />
          Counted. We share PC news the moment Rockstar confirms any.
        </p>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row" role="group" aria-label="Your answer">
          {CHOICES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setPicked(c.id);
                trackAction('gta6_pc_poll', { answer: c.id, source });
              }}
              className="min-h-[48px] rounded-2xl border-[1.5px] border-border bg-card px-4 text-body font-semibold text-text-primary transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
      <p className="text-caption text-text-secondary">One tap. We keep only the count of each answer.</p>
    </section>
  );
}
