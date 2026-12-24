'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { isChristmas } from '@/lib/christmas';

/** The header logo. Wears a Santa hat over Christmas and changes back by itself. */
export function BrandLogo({ size = 36, className }: { size?: number; className?: string }) {
  const src = isChristmas() ? '/brand/khelo-xmas-144.png' : '/brand/khelo-logo-64.png';
  const ref = useRef<HTMLImageElement>(null);
  const [redraw, setRedraw] = useState(0);
  // A page built during Christmas can be opened after it: draw again if the picture in it is out of date.
  useEffect(() => {
    if (ref.current && !decodeURIComponent(ref.current.currentSrc || ref.current.src).includes(src)) setRedraw(1);
  }, [src]);
  return <Image key={redraw} ref={ref} src={src} alt="" width={size} height={size} className={className} priority suppressHydrationWarning />;
}
