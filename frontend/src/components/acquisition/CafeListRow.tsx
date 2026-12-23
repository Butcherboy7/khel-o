'use client';

import Link from 'next/link';
import type { CafeRow } from '@/lib/api/acquisition';
import { ago } from '@/lib/acquisition/words';
import { StageBadge } from './bits';
import { ContactButtons } from './ContactButtons';

/** One café, drawn the same on Today and My cafés: tap the name to open it, Call left, WhatsApp right. */
export function CafeListRow({ c, n, badge = false }: { c: CafeRow; n?: number; badge?: boolean }) {
  return (
    <li className="px-4 py-3 sm:flex sm:items-center sm:gap-4" data-testid="cafe-row" data-tour="cafe-card">
      <Link href={`/intern/cafes/${c.id}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg hover:bg-surface">
        {n !== undefined && <span className="w-6 flex-none text-right font-data text-body font-semibold text-text-secondary">{n}</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold text-text-primary">{c.name}{c.isPractice ? ' (practice)' : ''}</span>
          <span className="block truncate text-caption text-text-secondary">{[c.area, c.city].filter(Boolean).join(', ')}{c.lastContactedAt ? ` · ${ago(c.lastContactedAt)}` : ''}</span>
        </span>
        {badge && <span className="max-w-[45%] flex-none"><StageBadge stage={c.stage} label={c.stageLabel} /></span>}
      </Link>
      <ContactButtons cafeId={c.id} name={c.name} phone={c.phone} whatsapp={c.whatsapp} openCafe className="mt-2 sm:mt-0 sm:flex-none" />
    </li>
  );
}
