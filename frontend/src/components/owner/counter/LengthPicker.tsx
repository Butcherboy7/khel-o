'use client';

import { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { dur, Opt } from './ui';

export type Len = number | 'open' | 'day';

/**
 * How long: a slider you can drag, a plus and minus for 15 minutes, or type the hours. Beside it, two buttons for the
 * lengths that are not a number: Day pass and Until they leave. One compact block instead of six chips.
 */
export function LengthPicker({ value, onChange, min = 15, cap = 480, defaultMinutes = 60, openOff, dayOff }: {
  value: Len; onChange: (v: Len) => void; min?: number; cap?: number; defaultMinutes?: number; openOff?: boolean; dayOff?: boolean;
}) {
  const floor = Math.max(5, Math.min(min, 15));
  const top = Math.max(floor, cap);
  const num = typeof value === 'number';
  const mins = num ? value : defaultMinutes;
  const clamp = (n: number) => Math.min(top, Math.max(floor, Math.round(n / 5) * 5));
  const [text, setText] = useState('');
  useEffect(() => { setText(num ? String(Math.round((value / 60) * 100) / 100) : ''); }, [value, num]);

  const commit = () => {
    const h = parseFloat(text.replace(',', '.'));
    if (!isFinite(h) || h <= 0) { setText(num ? String(value / 60) : ''); return; }
    onChange(clamp(h * 60));
  };
  const step = (d: number) => onChange(clamp((num ? value : mins) + d));

  return (
    <div className="flex flex-col gap-2.5" role="group" aria-label="How long" data-tour="length">
      <div className="flex items-center gap-2">
        <button type="button" aria-label="15 minutes less" disabled={num && value <= floor} onClick={() => step(-15)}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-surface font-bold disabled:opacity-40"><Minus size={18} /></button>
        <div className={`flex min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border-2 px-3 ${num ? 'border-primary bg-card' : 'border-transparent bg-surface opacity-60'}`}>
          <input
            inputMode="decimal" aria-label="Hours" value={text} placeholder="–"
            onChange={(e) => setText(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 5))}
            onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
            onFocus={(e) => e.currentTarget.select()}
            className="h-12 w-16 bg-transparent text-center font-display text-2xl font-bold outline-none"
          />
          <span className="text-sm font-semibold text-text-secondary">hr{num && value % 60 ? ` · ${dur(value)}` : ''}</span>
        </div>
        <button type="button" aria-label="15 minutes more" disabled={num && value >= top} onClick={() => step(15)}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-surface font-bold disabled:opacity-40"><Plus size={18} /></button>
      </div>
      <input
        type="range" aria-label="Slide to choose the time" min={floor} max={top} step={15} value={Math.min(top, Math.max(floor, mins))}
        onChange={(e) => onChange(clamp(Number(e.target.value)))}
        className={`h-2 w-full cursor-pointer accent-primary ${num ? '' : 'opacity-50'}`}
      />
      <div className="flex justify-between text-xs font-semibold text-text-secondary"><span>{dur(floor)}</span><span>{dur(top)}</span></div>
      <div className="flex flex-wrap gap-2">
        <Opt on={value === 'day'} disabled={dayOff} onClick={() => onChange(value === 'day' ? clamp(defaultMinutes) : 'day')}>Day pass</Opt>
        <Opt on={value === 'open'} disabled={openOff} onClick={() => onChange(value === 'open' ? clamp(defaultMinutes) : 'open')}>Until they leave</Opt>
      </div>
    </div>
  );
}
