'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const pretty = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Monday-to-Sunday week with previous/next arrows. `start` is the Monday (ISO date). */
export function WeekPicker({ start, end, onChange }: { start: string; end: string; onChange: (monday: string) => void }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface p-1">
      <button type="button" aria-label="Previous week" onClick={() => onChange(addDays(start, -7))} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-text-secondary hover:bg-card"><ChevronLeft className="h-4 w-4" /></button>
      <span className="min-w-[10rem] text-center text-caption font-semibold text-text-primary">{pretty(start)} to {pretty(end)}</span>
      <button type="button" aria-label="Next week" onClick={() => onChange(addDays(start, 7))} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-text-secondary hover:bg-card"><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
}
