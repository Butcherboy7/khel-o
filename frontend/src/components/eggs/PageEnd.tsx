'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';

const Toy = dynamic(() => import('@/components/eggs/PageEndToy').then((x) => x.PageEndToy), { ssr: false });

/** Holds its space from the start and downloads the toy only when someone is nearly there. */
export function PageEnd() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new IntersectionObserver((e) => {
      if (!e.some((x) => x.isIntersecting)) return;
      setNear(true);
      watch.disconnect();
    }, { rootMargin: '900px 0px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return <div ref={ref} data-page-end className="h-[232px] w-full">{near && <Toy />}</div>;
}
