import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';

const btn = 'inline-flex h-11 min-w-11 flex-none items-center justify-center gap-1 rounded-xl border border-border bg-card px-3 text-body font-semibold text-text-primary hover:bg-surface disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
type Stop = { id: string; name: string } | null;

/** Back and Next through a list, with where you are in the middle. Same place on every screen. */
export function StepBar({ title, place, prev, next, onGo, className }: { title: string; place: string; prev: Stop; next: Stop; onGo: (id: string) => void; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2', className)} data-testid="step-bar">
      <button type="button" className={btn} disabled={!prev} onClick={() => prev && onGo(prev.id)} aria-label={prev ? `Previous: ${prev.name}` : 'No café before this one'}><ChevronLeft className="h-5 w-5" aria-hidden /></button>
      <p className="min-w-0 flex-1 truncate text-center text-caption font-semibold text-text-secondary">{[title, place].filter(Boolean).join(' · ')}</p>
      <button type="button" className={btn} disabled={!next} onClick={() => next && onGo(next.id)} aria-label={next ? `Next: ${next.name}` : 'No café after this one'} data-testid="step-next">Next <ChevronRight className="h-5 w-5" aria-hidden /></button>
    </div>
  );
}
