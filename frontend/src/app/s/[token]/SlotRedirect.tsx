'use client';

import { useEffect } from 'react';

/** People land on the checkout straight away; link previews (no JavaScript) stop on the page above. */
export function SlotRedirect({ to }: { to: string }) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return null;
}
