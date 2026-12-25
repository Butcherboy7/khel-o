'use client';

import dynamic from 'next/dynamic';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { usePageLoaded } from '@/hooks/usePageLoaded';
import { watchBack } from '@/lib/dismiss';
import { countPage } from '@/lib/goBack';
import { countScrolling } from '@/lib/scrolled';

const Eggs = dynamic(() => import('@/components/eggs/Eggs'), { ssr: false });

/** Things hands do without thinking, on every page: back closes what is open, "/" jumps to the search box. */
export function Habits() {
  const loaded = usePageLoaded();
  const pathname = usePathname();
  useEffect(() => countPage(pathname), [pathname]);
  useEffect(() => {
    watchBack();
    countScrolling();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const at = e.target as HTMLElement | null;
      if (at?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const box = Array.from(document.querySelectorAll<HTMLInputElement>('[data-site-search]')).find((x) => x.offsetParent);
      if (!box) return;
      e.preventDefault();
      box.focus();
      box.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return loaded ? <Eggs /> : null;
}
