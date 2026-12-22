'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronLeft, X } from 'lucide-react';
import { forgetOwnerForm, readOwnerForm, type OpenOwnerForm } from '@/lib/ownerFormReturn';

/** On every KHEL-O page while this phone has a café form half filled: one tap back to the same step. */
export function BackToOwnerForm() {
  const pathname = usePathname();
  const [form, setForm] = useState<OpenOwnerForm | null>(null);
  useEffect(() => { setForm(readOwnerForm()); }, [pathname]);
  const show = !!form && pathname !== '/list-your-cafe';
  // Sticky headers below read this, so they stop under the bar and not behind it.
  useEffect(() => {
    if (!show) return;
    document.documentElement.style.setProperty('--back-bar', '48px');
    return () => { document.documentElement.style.removeProperty('--back-bar'); };
  }, [show]);
  if (!show || !form) return null;
  return (
    <div className="sticky top-0 z-nav flex h-12 items-center bg-text-primary text-white" role="region" aria-label="Your café form">
      <Link href={`/details/${form.token}`} className="flex h-12 min-w-0 flex-1 items-center gap-1.5 pl-3 text-body font-semibold">
        <ChevronLeft className="h-5 w-5 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">Back to {form.name} form</span>
        {form.n > 0 && <span className="shrink-0 text-caption font-normal text-white/80">· step {form.n} of {form.of}</span>}
      </Link>
      <button type="button" aria-label="Hide this bar" onClick={() => { forgetOwnerForm(); setForm(null); }} className="grid h-12 w-12 shrink-0 place-items-center text-white/80"><X className="h-5 w-5" /></button>
    </div>
  );
}
