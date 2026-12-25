'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Check, X } from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { trackAction } from '@/lib/api/analyticsEvents';
import { eggQuiet, findSecret, foundSecrets, OPEN_SECRETS_EVENT, SECRET_EVENT, SECRETS, type SecretId } from '@/lib/secrets';

const FestiveFall = dynamic(() => import('@/components/layout/FestiveFall').then((x) => x.FestiveFall), { ssr: false });

const KEYS = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
const PAGES_KEY = 'khelo.pages-seen';
const PAGES_FOR_TOUR = 10;
const LOGO_TAPS = 7;
const SHOW_MS = 6500;

const busy = () => Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
const typing = (e: KeyboardEvent) => Boolean((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]'));
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Watches for the hidden things. Arrives after the page has finished loading, says one short line when something is
 * found, and never appears on paying, signing in or café-running screens, or over an open pop-up.
 */
export default function Eggs() {
  const pathname = usePathname();
  const quiet = eggQuiet(pathname);
  const quietNow = useRef(quiet);
  quietNow.current = quiet;
  const [note, setNote] = useState<string | null>(null);
  const [list, setList] = useState(false);
  const [found, setFound] = useState<SecretId[]>([]);
  const [rain, setRain] = useState(0);
  const timer = useRef(0);

  const say = useCallback((text: string) => {
    if (quietNow.current || busy()) return;
    window.clearTimeout(timer.current);
    setNote(text);
    timer.current = window.setTimeout(() => setNote(null), SHOW_MS);
  }, []);

  useEffect(() => {
    const sync = () => setFound(foundSecrets());
    sync();
    const onFound = (e: Event) => {
      const id = (e as CustomEvent<SecretId>).detail;
      const total = foundSecrets().length;
      sync();
      trackAction('secret_found', { secret: id, total });
      if (id === 'lost') say('Ten in a row, on a page that is not even here.');
      if (total === SECRETS.length && !still()) setRain((n) => n + 1);
    };
    const open = () => { sync(); setNote(null); setList(true); };
    window.addEventListener(SECRET_EVENT, onFound);
    window.addEventListener(OPEN_SECRETS_EVENT, open);
    // For the ones who open the developer tools.
    console.log('%cKHEL-O%c\nReading the code? We should talk: khel-o.com/careers', 'font:700 28px sans-serif;color:#D5483D', 'font:14px sans-serif');
    return () => {
      window.removeEventListener(SECRET_EVENT, onFound);
      window.removeEventListener(OPEN_SECRETS_EVENT, open);
      window.clearTimeout(timer.current);
    };
  }, [say]);

  // The famous code, on a keyboard or on the stick at the end of the page.
  useEffect(() => {
    let pos = 0;
    const win = () => {
      if (quietNow.current) return;
      findSecret('cheat');
      say('Cheat code accepted: +30 lives. Spend them at a café near you.');
      if (!still()) setRain((n) => n + 1);
    };
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || (e.target as HTMLElement | null)?.closest?.('[data-egg-stick]')) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === KEYS[pos]) pos += 1;
      else pos = key === KEYS[0] ? (pos === 2 ? 2 : 1) : 0;
      if (pos === KEYS.length) { pos = 0; win(); }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('khelo:cheat', win);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('khelo:cheat', win); };
  }, [say]);

  // The logo gives a small wobble when tapped, and gets dizzy if you keep at it.
  useEffect(() => {
    let taps = 0;
    let last = 0;
    const onTap = (e: MouseEvent) => {
      const logo = (e.target as Element | null)?.closest?.('[data-brand-home]')?.firstElementChild;
      if (!logo) return;
      taps = e.timeStamp - last < 1500 ? taps + 1 : 1;
      last = e.timeStamp;
      const dizzy = taps >= LOGO_TAPS;
      if (!still()) {
        logo.getAnimations().forEach((a) => a.cancel());
        logo.animate(
          dizzy
            ? [{ rotate: '0deg' }, { rotate: '380deg', offset: 0.45 }, { rotate: '340deg', offset: 0.6 }, { rotate: '370deg', offset: 0.75 }, { rotate: '354deg', offset: 0.88 }, { rotate: '360deg' }]
            : [{ rotate: '0deg', scale: '1' }, { rotate: '-9deg', scale: '.94' }, { rotate: '7deg', scale: '1.02' }, { rotate: '-3deg', scale: '1' }, { rotate: '0deg', scale: '1' }],
          { duration: dizzy ? 1500 : 380, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
        );
      }
      if (!dizzy) return;
      taps = 0;
      findSecret('logo');
      say('Okay, okay. The logo is dizzy now.');
    };
    document.addEventListener('click', onTap, true);
    return () => document.removeEventListener('click', onTap, true);
  }, [say]);

  // Ten different pages in one visit.
  useEffect(() => {
    if (quiet) return;
    try {
      const seen = new Set<string>(JSON.parse(sessionStorage.getItem(PAGES_KEY) ?? '[]') as string[]);
      seen.add(pathname);
      sessionStorage.setItem(PAGES_KEY, JSON.stringify(Array.from(seen).slice(0, 40)));
      if (seen.size < PAGES_FOR_TOUR || foundSecrets().includes('stalker')) return;
    } catch { return; }
    // Let them see the page they came for first.
    const t = window.setTimeout(() => {
      if (busy() || !findSecret('stalker')) return;
      say('Ten pages in one visit. You know us better than our families do.');
    }, 2500);
    return () => window.clearTimeout(t);
  }, [pathname, quiet, say]);

  useEffect(() => {
    if (quiet) return;
    const t = window.setTimeout(() => {
      const now = new Date();
      if (now.getHours() < 1 || now.getHours() > 3 || busy() || !findSecret('night')) return;
      say(`It's ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')} AM. One more match, then sleep.`);
    }, 15_000);
    return () => window.clearTimeout(t);
  }, [quiet, pathname, say]);

  useEffect(() => { if (quiet) setNote(null); }, [quiet]);

  return (
    <>
      {rain > 0 && <FestiveFall key={rain} phase="newyear" heavy onDone={() => setRain(0)} />}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom,0px)+0.75rem)] z-[45] flex justify-center px-4 md:bottom-6" data-egg-note>
        {note && (
          <div className="egg-note pointer-events-auto flex max-w-md items-center gap-1 rounded-2xl bg-secondary py-1.5 pl-4 pr-1.5 text-white shadow-overlay">
            <div className="flex-1 py-1.5 text-caption font-semibold">
              <p>{note}</p>
              <button type="button" onClick={() => { setNote(null); setList(true); }} className="-mb-2 block min-h-[40px] text-left font-bold text-[#FFC9C3] underline underline-offset-4">
                {found.length} of {SECRETS.length} secrets found
              </button>
            </div>
            <button type="button" aria-label="Close" onClick={() => setNote(null)} className="flex h-11 w-11 flex-none items-center justify-center rounded-xl text-white/70 hover:text-white">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        )}
      </div>
      <BottomSheet isOpen={list} onClose={() => setList(false)} title={`Secrets: ${found.length} of ${SECRETS.length}`} description="Hidden around KHEL-O. Remembered on this device only." centered>
        <ul className="flex flex-col divide-y divide-border">
          {SECRETS.map((s) => {
            const got = found.includes(s.id);
            return (
              <li key={s.id} className="flex items-center gap-3 py-3">
                <span aria-hidden className={`flex h-9 w-9 flex-none items-center justify-center rounded-full ${got ? 'bg-primary text-white' : 'border-2 border-dashed border-border font-heading font-bold text-text-secondary'}`}>
                  {got ? <Check className="h-4 w-4" /> : '?'}
                </span>
                <span className="min-w-0">
                  <span className="block text-body font-bold text-text-primary">{got ? s.name : 'Not found yet'}</span>
                  <span className="block text-caption text-text-secondary">{got ? s.found : s.hint}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </BottomSheet>
    </>
  );
}
