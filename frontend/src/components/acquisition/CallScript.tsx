'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, MessageSquareText } from 'lucide-react';
import { cn } from '@/lib/cn';

type Lang = 'en' | 'hi';
const KEY = 'acq-script-lang';

interface P { cafe: string; city: string; me: string; votes: number; defaultOpen: boolean }

/**
 * What to say on the call, in the order the form asks for it. English or Hindi (Roman script, the way people type it).
 * Money questions always go to the founder: interns never promise prices, commission or payouts.
 */
export function CallScript({ cafe, city, me, votes, defaultOpen }: P) {
  const [open, setOpen] = useState(defaultOpen);
  const [lang, setLang] = useState<Lang>('en');
  // Open while the café hasn't been reached yet; folds away once the call is logged.
  useEffect(() => { setOpen(defaultOpen); }, [defaultOpen]);
  useEffect(() => { try { const v = localStorage.getItem(KEY); if (v === 'hi' || v === 'en') setLang(v); } catch { /* private mode */ } }, []);
  const pick = (l: Lang) => { setLang(l); try { localStorage.setItem(KEY, l); } catch { /* private mode */ } };

  const name = me || 'your name';
  const demandEn = votes > 0 ? ` ${votes} gamer${votes === 1 ? ' has' : 's have'} already asked for ${cafe} on KHEL-O.` : '';
  const demandHi = votes > 0 ? ` KHEL-O pe ${votes} gamers ne already ${cafe} ke liye request kiya hai.` : '';

  const steps: { title: string; en: string; hi: string }[] = [
    { title: 'Say hello', en: `Hi, is this ${cafe}? Can I speak to the owner or manager? I’m ${name}, calling from KHEL-O.`, hi: `Hello, ${cafe} hai? Owner ya manager se baat ho sakti hai? Main ${name}, KHEL-O se.` },
    { title: 'Why you are calling', en: `KHEL-O is a website where gamers in ${city || 'your city'} find gaming cafés and book a slot.${demandEn} We want to show your café with the right details.`, hi: `KHEL-O ek website hai jahan ${city || 'aapke shehar'} ke gamers gaming café dhoondhte hain aur slot book karte hain.${demandHi} Hum aapka café sahi details ke saath dikhana chahte hain.` },
    { title: 'Ask, one by one', en: '1. Your name? 2. What do you have, and how many? (PCs, PS5, pool…) 3. Price per hour for each? 4. Opening and closing time? Type each answer into the form as they speak.', hi: '1. Aapka naam? 2. Café mein kya kya hai, aur kitne? (PC, PS5, pool…) 3. Har ek ka ek ghante ka price? 4. Kitne baje khulta aur band hota hai? Jaise jaise bolein, form mein bharte jao.' },
    { title: 'Ask for photos', en: 'Can you send 3 or 4 photos of the café on WhatsApp? One of the place and one of the PCs or consoles.', hi: 'Kya aap WhatsApp pe café ki 3-4 photos bhej sakte hain? Ek café ki, aur ek PC ya console ki.' },
    { title: 'If they ask about money, contract or commission', en: 'Say: “Our founder will call you and explain everything.” Don’t promise any price, discount or payment.', hi: 'Bolo: “Hamare founder aapko call karke sab samjha denge.” Koi price, discount ya payment ka promise mat karo.' },
    { title: 'Finish', en: 'Thank you! I’ll send you a WhatsApp now so you have our number.', hi: 'Thank you! Abhi aapko WhatsApp pe hamara message aa jayega, taaki aapke paas hamara number rahe.' },
  ];

  return (
    <div className="mt-4 rounded-xl border border-border bg-surface" data-tour="call-script">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 p-3 text-left">
        <MessageSquareText className="h-4 w-4 text-primary" aria-hidden />
        <span className="flex-1 text-body font-semibold text-text-primary">What to say on the call</span>
        <ChevronDown className={cn('h-4 w-4 text-text-secondary transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3">
          <div className="inline-flex rounded-lg border border-border bg-card p-0.5" role="group" aria-label="Language">
            {(['en', 'hi'] as const).map((l) => (
              <button key={l} type="button" aria-pressed={lang === l} onClick={() => pick(l)} className={cn('h-8 rounded-md px-3 text-caption font-semibold', lang === l ? 'bg-primary text-white' : 'text-text-secondary')}>{l === 'en' ? 'English' : 'Hindi'}</button>
            ))}
          </div>
          <ol className="space-y-2.5">
            {steps.map((s, i) => (
              <li key={s.title} className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">{i + 1}</span>
                <div><p className="text-caption font-semibold uppercase tracking-wide text-text-secondary">{s.title}</p><p className="text-body text-text-primary">{lang === 'en' ? s.en : s.hi}</p></div>
              </li>
            ))}
          </ol>
          <p className="rounded-lg bg-error/5 p-2 text-caption text-error">Never ask for passwords, OTPs, bank or card details.</p>
        </div>
      )}
    </div>
  );
}
