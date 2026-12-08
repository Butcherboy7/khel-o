'use client';

import Link from 'next/link';
import { MessageSquare, Star } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';

/**
 * Shown only to an admin who opens a page meant for customers (a review link, a café page): what an admin
 * wants to do about THIS page, one tap away. Customers and signed-out visitors never see it.
 */
export function AdminContextBar({ cafeId, label, count }: { cafeId?: string; label: string; count?: number }) {
  const user = useAuthStore((s) => s.user);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  if (!isHydrated || !user || !(user.roles ?? []).includes('admin' as never)) return null;
  const reviews = `/admin/reviews?view=cafe${cafeId ? `&cafe=${cafeId}` : ''}`;
  const cls = 'inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-caption font-bold';
  return (
    <div role="region" aria-label="Admin view" className="sticky top-0 z-nav flex flex-wrap items-center gap-2 border-b border-white/10 bg-secondary px-4 py-2 text-white">
      <span className="text-[11px] font-extrabold uppercase tracking-wider text-white/70">Admin view</span>
      <span className="min-w-0 flex-1 truncate text-caption font-semibold">{label}{typeof count === 'number' ? ` · ${count} review${count === 1 ? '' : 's'}` : ''}</span>
      <Link href={reviews} className={`${cls} bg-white text-secondary`}><Star className="h-4 w-4" aria-hidden /> Reviews, reply and hide</Link>
      <Link href="/admin/whatsapp" className={`${cls} bg-[#25D366] text-[#06210F]`}><MessageSquare className="h-4 w-4" aria-hidden /> WhatsApp</Link>
    </div>
  );
}
