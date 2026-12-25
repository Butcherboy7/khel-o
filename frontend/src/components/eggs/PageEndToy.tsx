'use client';

import { useEffect, useRef, useState } from 'react';
import { CODE, findSecret, foundSecrets, nextInCode, OPEN_SECRETS_EVENT, SECRET_EVENT, SECRETS, scrollDistance, type Push } from '@/lib/secrets';
import { scrolledPixels } from '@/lib/scrolled';
import { Stick } from '@/components/eggs/Stick';

/**
 * Past the last link on the page. The joystick is lying down; reach it and it stands up and tells you how far your
 * thumb really travelled. It is a working stick, and it knows one famous code.
 */
export function PageEndToy() {
  const box = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  const [far, setFar] = useState('');
  const [touch, setTouch] = useState(true);
  const [at, setAt] = useState(0);
  const [found, setFound] = useState(0);
  const pos = useRef(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const count = () => setFound(foundSecrets().length);
    count();
    window.addEventListener(SECRET_EVENT, count);
    const isTouch = window.matchMedia('(pointer: coarse)').matches;
    setTouch(isTouch);
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      setFar(scrollDistance(scrolledPixels(), isTouch));
      setUp(true);
      findSecret('bottom');
    }, { threshold: 0.7 });
    seen.observe(el);
    return () => { seen.disconnect(); window.removeEventListener(SECRET_EVENT, count); };
  }, []);

  const onPush = (p: Push) => {
    pos.current = nextInCode(pos.current, p);
    setAt(pos.current);
    if (pos.current < CODE.length) return;
    pos.current = 0;
    window.setTimeout(() => setAt(0), 1600);
    window.dispatchEvent(new Event('khelo:cheat'));
  };

  const all = found === SECRETS.length;
  return (
    <div ref={box} className="flex h-full flex-col items-center justify-end gap-1 text-center">
      <div className={`egg-stick ${up ? 'egg-stick-up' : ''}`}>
        <Stick onPush={onPush} gold={all} className="block h-[108px] w-[112px]" />
      </div>
      {/* Shows itself only once someone is clearly on to it. */}
      <div aria-hidden className={`flex h-3 items-center gap-1.5 transition-opacity duration-200 ${at >= 2 ? 'opacity-100' : 'opacity-0'}`}>
        {CODE.map((_, i) => <span key={i} className={`h-1.5 w-1.5 rounded-full transition-colors ${i < at ? 'bg-primary' : 'bg-border'}`} />)}
      </div>
      <p className="font-heading text-body-emphasis font-bold text-text-primary">{all ? 'You found everything.' : 'That was the whole page.'}</p>
      <p className="min-h-[20px] text-caption text-text-secondary">
        {all ? 'Nothing left to find here. Go play.' : far && `${touch ? 'Your thumb travelled' : 'You scrolled'} about ${far} to get here.`}
      </p>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(OPEN_SECRETS_EVENT))}
        className={`min-h-[44px] px-4 text-caption font-bold text-primary-dark underline underline-offset-4 ${found ? '' : 'invisible'}`}
      >
        {found} of {SECRETS.length} secrets found
      </button>
    </div>
  );
}
