'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { festivePhase } from '@/lib/festive';

/** The header logo. Wears a Santa hat from 24 Dec to 3 Jan and changes back by itself. */
export function BrandLogo({ size = 36, className }: { size?: number; className?: string }) {
  const src = festivePhase() ? '/brand/khelo-xmas-v3.png' : size > 64 ? '/brand/khelo-logo-192.png' : '/brand/khelo-logo-64.png';
  const ref = useRef<HTMLImageElement>(null);
  const [redraw, setRedraw] = useState(0);
  // A page built during the holidays can be opened after it: draw again if the picture in it is out of date.
  useEffect(() => {
    if (ref.current && !decodeURIComponent(ref.current.currentSrc || ref.current.src).includes(src)) setRedraw(1);
  }, [src]);
  return <Image key={redraw} ref={ref} src={src} alt="" width={size} height={size} className={className} priority unoptimized={src.includes('xmas') || size > 64} suppressHydrationWarning />;
}
