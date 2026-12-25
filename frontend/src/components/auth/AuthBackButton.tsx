'use client';

import { ArrowLeft } from 'lucide-react';
import { useGoBack } from '@/lib/goBack';

/** Back to wherever the visitor came from; home when the page was opened directly. */
export function AuthBackButton() {
  const back = useGoBack();
  return (
    <button
      type="button"
      onClick={back}
      className="absolute left-3 top-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-body font-semibold text-text-secondary transition-colors hover:bg-card hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      Back
    </button>
  );
}
