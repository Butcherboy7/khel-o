'use client';

import { useState } from 'react';
import { cn } from '@/lib/cn';

export interface BarPoint { label: string; value: number }

/** One series of thin bars on a zero baseline, with a hover/tap readout and a table view. One colour: the title names the series. */
export function MiniBars({ title, data, format, color = 'var(--primary)', height = 140 }: { title: string; data: BarPoint[]; format: (n: number) => string; color?: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => d.value));
  const min = Math.min(0, ...data.map((d) => d.value));
  const W = 600;
  const pad = { l: 4, r: 4, t: 8, b: 20 };
  const innerH = height - pad.t - pad.b;
  const slot = (W - pad.l - pad.r) / Math.max(1, data.length);
  const range = max - min;
  const zeroY = pad.t + innerH * (max / range);
  const bw = Math.max(2, Math.min(28, slot - 2));
  const tickEvery = Math.max(1, Math.ceil(data.length / 6));
  const shown = hover != null ? data[hover] : null;
  const total = data.reduce((a, d) => a + d.value, 0);

  return (
    <figure className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
      <figcaption className="flex items-start justify-between gap-3">
        <span>
          <span className="block font-heading text-body-emphasis font-bold text-text-primary">{title}</span>
          <span className="block min-h-[18px] text-caption text-text-secondary" aria-live="polite">
            {shown ? `${shown.label}: ${format(shown.value)}` : `Total ${format(total)}`}
          </span>
        </span>
        <button type="button" onClick={() => setTable((t) => !t)} className="min-h-[32px] rounded-full px-3 text-caption font-semibold text-primary hover:bg-surface">
          {table ? 'Chart' : 'Table'}
        </button>
      </figcaption>
      {table ? (
        <div className="max-h-[200px] overflow-auto rounded-xl border border-border">
          <table className="w-full text-caption">
            <tbody>
              {data.map((d) => (
                <tr key={d.label} className="border-b border-border last:border-0">
                  <td className="px-3 py-1.5 text-text-secondary">{d.label}</td>
                  <td className="px-3 py-1.5 text-right font-data font-semibold tabular-nums text-text-primary">{format(d.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`${title}, ${data.length} points`} className="w-full" onMouseLeave={() => setHover(null)}>
          <line x1={pad.l} x2={W - pad.r} y1={pad.t} y2={pad.t} stroke="var(--border)" strokeWidth="1" />
          <line x1={pad.l} x2={W - pad.r} y1={zeroY} y2={zeroY} stroke="var(--border)" strokeWidth="1.5" />
          {data.map((d, i) => {
            const h = d.value !== 0 ? Math.max(2, (Math.abs(d.value) / range) * innerH) : 0;
            const x = pad.l + i * slot + (slot - bw) / 2;
            const y = d.value >= 0 ? zeroY - h : zeroY;
            return (
              <g key={d.label + i}>
                <rect x={pad.l + i * slot} y={pad.t} width={slot} height={innerH + pad.b} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} onTouchStart={() => setHover(i)} />
                {h > 0 && <rect x={x} y={y} width={bw} height={h} rx={Math.min(4, bw / 2)} fill={d.value < 0 ? 'var(--error)' : color} opacity={hover == null || hover === i ? 1 : 0.35} pointerEvents="none" />}
                {i % tickEvery === 0 && (
                  <text x={x + bw / 2} y={height - 5} textAnchor="middle" fontSize="11" fill="var(--text-secondary)">{d.label}</text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </figure>
  );
}

/** Horizontal bars for "where each rupee goes": labelled with the value, signed, in ink not series colour. */
export function MoneyFlow({ rows }: { rows: { label: string; value: number; kind: 'gain' | 'cost' | 'result'; note?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => {
        const w = Math.max(r.value !== 0 ? 2 : 0, (Math.abs(r.value) / max) * 100);
        return (
          <li key={r.label} className={cn('flex flex-col gap-1', r.kind === 'result' && 'rounded-xl bg-surface p-2.5')}>
            <div className="flex items-baseline justify-between gap-3">
              <span className={cn('text-body', r.kind === 'result' ? 'font-bold text-text-primary' : 'text-text-primary')}>{r.label}</span>
              <span className="font-data text-body-emphasis font-bold tabular-nums text-text-primary">
                {(r.kind === 'cost' && r.value > 0) || r.value < 0 ? '−' : ''}₹{Math.round(Math.abs(r.value)).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-border/60" aria-hidden>
              <div className="h-full rounded-full" style={{ width: `${w}%`, background: r.kind === 'cost' ? 'var(--error)' : r.kind === 'gain' ? 'var(--text-secondary)' : r.value < 0 ? 'var(--error)' : 'var(--success)' }} />
            </div>
            {r.note && <span className="text-caption text-text-secondary">{r.note}</span>}
          </li>
        );
      })}
    </ul>
  );
}
