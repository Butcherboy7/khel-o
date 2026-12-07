'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { Sheet } from './ui';

/** Lessons. Each step points at a [data-tour="…"] element, scrolls it into view and explains it in plain words.
 *  Nothing in a lesson is saved: the sheets it opens are only looked at, never submitted. */
export interface TourControls {
  view: (v: 'floor' | 'list' | 'close') => void;
  closeSheet: () => void;
  openStart: () => void;
  openEnd: () => void;
  openKhelo: () => void;
  openEdit: () => void;
  openSale: () => void;
  setFrom: (m: number) => void;
}

interface Step { sel: string; title: string; text: string; enter?: (c: TourControls) => void; missing?: string }
interface Lesson { id: string; title: string; sub: string; steps: Step[] }

export const LESSONS: Lesson[] = [
  {
    id: 'tour', title: 'Start here: the Counter in 1 minute', sub: 'The 5 things you need to know',
    steps: [
      { sel: '[data-tour="tabs"]', enter: (c) => { c.closeSheet(); c.view('floor'); }, title: 'Four tabs', text: 'Live shows your machines now. Later shows reservations. Today lists every customer. Close day is the count at night.' },
      { sel: '[data-tour="chips"]', title: 'How busy you are', text: 'These numbers change by themselves. Tap the small ⓘ to see what each colour on a machine means.' },
      { sel: '[data-tour="tile-free"]', title: 'Green is free', text: 'Tap a green machine to start a customer. Tap a red one when they finish.', missing: 'All your machines are busy right now. Free machines are green.' },
      { sel: '[data-tour="sale-btn"]', title: 'Sold food or a drink?', text: 'Tap Food / sale, pick the item and how they paid. It goes into today’s money.' },
      { sel: '[data-tour="page-help"]', title: 'Stuck? Ask the Counter', text: 'Tap Tutorial for short lessons. Or tap any small ⓘ on the screen: it explains that part and has a Show me how button.' },
    ],
  },
  {
    id: 'start', title: 'Start a customer', sub: '2 taps · about 30 seconds',
    steps: [
      { sel: '[data-tour="tile-free"]', enter: (c) => { c.closeSheet(); c.view('floor'); }, title: 'Green means free', text: 'Tap a green machine to start a customer. Red is playing. Amber is a Khelo booking. Grey is not working.' },
      { sel: '[data-tour="time"]', enter: (c) => c.openStart(), title: 'When did they sit down?', text: 'Leave it on Now if they just sat down. If you are writing it late, pick the earlier time.' },
      { sel: '[data-tour="length"]', title: 'How long?', text: 'Pick the time they paid for. Choose Until they leave if you do not know yet. They are billed by time played.' },
      { sel: '[data-tour="who"]', title: 'Name and phone', text: 'Optional, but it puts the customer in Today’s list and in the Excel. Phone is 10 digits.' },
      { sel: '[data-tour="start-btn"]', title: 'Tap Start', text: 'The timer starts and the tile turns red. That is it. You have 10 seconds to Undo.' },
    ],
  },
  {
    id: 'notebook', title: 'Write in from the notebook', sub: 'For customers you wrote on paper',
    steps: [
      { sel: '[data-tour="time"]', enter: (c) => c.openStart(), title: 'Pick the time in the notebook', text: 'Every half hour is here. Swipe, drag with the mouse, or use the arrows. A greyed time with a label (Khelo, Held, Busy) is already taken on that machine.' },
      { sel: '[data-tour="paid"]', title: 'Tap how they paid', text: 'If they already paid, tap Cash, UPI or Card. If they pay when they finish, leave Pays when they finish. It shows under Still to collect.' },
      { sel: '[data-tour="start-btn"]', title: 'Save', text: 'A past time goes into today’s money. Use Save & add another to keep writing lines.' },
    ],
  },
  {
    id: 'end', title: 'End and collect', sub: 'When the customer finishes',
    steps: [
      { sel: '[data-tour="tile-playing"]', enter: (c) => { c.closeSheet(); c.view('floor'); }, title: 'Pulsing red means time is up', text: 'Tap a red tile to end it. If they are still playing, add 30 minutes.', missing: 'Nobody is playing right now. When a tile turns red, tap it to end the session.' },
      { sel: '[data-tour="bill"]', enter: (c) => c.openEnd(), title: 'This is the bill', text: 'Time played, the price, what they already paid, and what is left to collect.', missing: 'The bill sheet opens when you tap a red tile.' },
      { sel: '[data-tour="how-paid"]', title: 'Tap how they paid', text: 'Split lets you take part cash and part UPI. A discount link is below if you need one.' },
      { sel: '[data-tour="done-btn"]', title: 'Tap Done', text: 'The machine turns green again. If you tapped wrong, press Undo within 10 seconds.' },
    ],
  },
  {
    id: 'khelo', title: 'A Khelo booking arrives', sub: 'Already paid online',
    steps: [
      { sel: '[data-tour="tile-khelo"]', enter: (c) => { c.closeSheet(); c.view('floor'); }, title: 'Amber is a Khelo booking', text: 'A customer booked on Khelo and is coming soon. They already paid, so there is nothing to collect. The K badge marks it.', missing: 'No Khelo booking is due in the next hour. They appear in amber, with a red K.' },
      { sel: '[data-tour="checkin"]', enter: (c) => c.openKhelo(), title: 'Tap Check in', text: 'Do this when they arrive. You can also use Scan & check in.', missing: 'This button appears when you tap an amber tile.' },
    ],
  },
  {
    id: 'list', title: 'Today’s list', sub: 'Every customer, and does it add up',
    steps: [
      { sel: '[data-tour="tally"]', enter: (c) => { c.closeSheet(); c.view('list'); }, title: 'Does the day add up?', text: 'Total sales = Cash + UPI + Card + Khelo online + Still to collect. A green tick means every rupee is accounted for.' },
      { sel: '[data-tour="reg-row"]', title: 'One line per customer', text: 'From and to time, hours, machine, name, phone, how they paid, the amount and the status. A red K means booked and paid on Khelo. Tap a line to fix it or collect money. This list is what goes into the Excel.', missing: 'Lines appear here as customers come in.' },
    ],
  },
  {
    id: 'close', title: 'Close the day and Excel', sub: 'At the end of the night',
    steps: [
      { sel: '[data-tour="count-cash"]', enter: (c) => { c.closeSheet(); c.view('close'); }, title: 'Count the drawer', text: 'Type the cash you counted. It tells you short or extra against what the Counter expects.' },
      { sel: '[data-tour="excel"]', title: 'Download Excel', text: 'You get your own day-sheet layout: Day Sheet, customer bookings, PC, Simulator, PS5 and Hado. Dates and times are real Excel cells and the Day Sheet totals match.' },
      { sel: '[data-tour="close-day"]', title: 'Close day', text: 'This works only when nobody is still playing. End any open session first.' },
    ],
  },
  {
    id: 'sales', title: 'Sales, events and groups', sub: 'The three buttons at the top',
    steps: [
      { sel: '[data-tour="sale-btn"]', enter: (c) => { c.closeSheet(); c.view('floor'); }, title: 'Food / sale', text: 'Type what you sold and the price. Tap Edit my menu once to save your items, then just search them. You can type any price over the menu price, for example 180 instead of 199.' },
      { sel: '[data-tour="hold-btn"]', title: 'Event hold', text: 'Takes machines off Khelo for a stretch of time, for a tournament or a private party. Customers see your reason. A booking that is already paid is never cancelled.' },
      { sel: '[data-tour="group-btn"]', title: 'Several at once', text: 'Tap this, tap each machine, then Start together. One timer each, one bill.' },
    ],
  },
  {
    id: 'reserve', title: 'Reserve for later', sub: 'Send a pay link so they show up',
    steps: [
      { sel: '[data-tour="tabs"]', enter: (c) => { c.closeSheet(); c.view('floor'); }, title: 'Tap a free machine, then Reserve', text: 'Pick the day and time, then add their name and WhatsApp number. Tap Send on WhatsApp: they open the link, see this exact time and pay, and it is theirs. Holding without money works too, but they may not come. Reservations show under Later.' },
    ],
  },
  {
    id: 'extend', title: 'Add or take off time', sub: 'They want to play longer, or less',
    steps: [
      { sel: '[data-tour="change-time"]', enter: (c) => { c.closeSheet(); c.view('floor'); setTimeout(() => c.openEnd(), 50); }, title: 'Add time', text: 'Tap +15, +30 or +1 hr. The bill goes up. If the next slot on that machine is booked, the Counter tells you and shows when it is free.', missing: 'Start a customer first, then tap their red machine to see this.' },
      { sel: '[data-tour="change-time"]', title: 'Added by mistake?', text: 'Tap −15 or −30 to take time off. Only time not played yet can come off. If they already paid for it, the Counter tells you how much money to give back.', missing: 'Start a customer first, then tap their red machine to see this.' },
      { sel: '[data-tour="khelo-extend"]', enter: (c) => { c.closeSheet(); c.view('floor'); setTimeout(() => c.openKhelo(), 50); }, title: 'Khelo customer wants more time?', text: 'Tap their amber machine, pick +15, +30 or +1 hr, tap how they paid, then Add. You collect the money here. Khelo takes nothing, and the customer never sees this button.', missing: 'This shows when a Khelo customer is checked in. Tap their amber machine.' },
      { sel: '[data-tour="bill"]', title: 'The bill follows', text: 'The bill changes by itself. “To collect” is what the customer still owes.', missing: 'The bill shows when you tap a red machine.' },
    ],
  },
  {
    id: 'menu', title: 'Food menu', sub: 'Sell food and drinks in 3 taps',
    steps: [
      { sel: '[data-tour="menu-search"]', enter: (c) => { c.closeSheet(); c.view('floor'); setTimeout(() => c.openSale(), 50); }, title: 'Search your menu', text: 'Type a few letters, like “fries”. Or tap a section. Tap the item and the price fills in. You can still type a different price.' },
      { sel: '[data-tour="menu-edit"]', title: 'Change your menu', text: 'Tap Edit my menu to add an item, change a price or remove one. Only your café sees this menu.' },
    ],
  },
];

export const lessonIndex = (id: string) => LESSONS.findIndex((l) => l.id === id);

export function LearnSheet({ onClose, onStart }: { onClose: () => void; onStart: (i: number) => void }) {
  return (
    <Sheet title="Show me how" sub="Short lessons. Tap one. Nothing you do in a lesson is saved." onClose={onClose}>
      <div className="flex flex-col gap-2">
        {LESSONS.map((l, i) => (
          <button key={l.title} type="button" onClick={() => onStart(i)} className="flex min-h-[64px] items-center gap-3 rounded-2xl bg-surface px-4 text-left hover:bg-border/60">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary font-bold text-white">{i + 1}</span>
            <span className="min-w-0 flex-1"><b className="block">{l.title}</b><small className="text-text-secondary">{l.sub}</small></span>
            {i === 0 && <span className="shrink-0 rounded-full bg-green-100 px-2.5 py-1 text-xs font-bold text-green-900">Start here</span>}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export function HelpButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Tutorial: show me how the Counter works" data-tour="page-help"
      className="inline-flex h-10 flex-shrink-0 items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3.5 text-sm font-bold text-primary-dark hover:border-primary/60 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [@media(pointer:coarse)]:h-11">
      <GraduationCap size={16} aria-hidden />Tutorial
    </button>
  );
}

export function TourOverlay({ lesson, controls, onEnd }: { lesson: number; controls: TourControls; onEnd: () => void }) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<{ l: number; t: number; w: number; h: number } | null>(null);
  const [missing, setMissing] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardPos, setCardPos] = useState<{ top?: number; bottom?: number }>({ bottom: 24 });
  const L = LESSONS[lesson];
  const step = L.steps[i];

  const place = useCallback(() => {
    const el = document.querySelector<HTMLElement>(step.sel);
    setMissing(!el);
    const card = cardRef.current;
    const H = window.innerHeight;
    const ch = card?.offsetHeight || 180;
    if (!el) { setBox(null); setCardPos({ bottom: 24 }); return; }
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    setBox({ l: r.left - 6, t: r.top - 6, w: r.width + 12, h: r.height + 12 });
    const topFits = r.top - 6 > ch + 28;
    const botFits = r.bottom + 6 < H - ch - 28;
    if (topFits && botFits) setCardPos(r.top + r.height / 2 < H / 2 ? { bottom: 16 } : { top: 16 });
    else if (topFits) setCardPos({ top: 16 });
    else setCardPos({ bottom: 16 });
  }, [step]);

  useEffect(() => {
    setBox(null);
    step.enter?.(controls);
    const t = setTimeout(place, step.enter ? 520 : 160);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, lesson]);
  useLayoutEffect(() => {
    const r = () => place();
    window.addEventListener('resize', r);
    return () => window.removeEventListener('resize', r);
  }, [place]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onEnd();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onEnd]);

  const last = i === L.steps.length - 1;
  return (
    <div className="fixed inset-0 z-[90]" aria-live="polite">
      {box ? (
        <div className="pointer-events-none absolute rounded-2xl shadow-[0_0_0_9999px_rgba(17,19,24,0.64)] outline outline-[3px] outline-white transition-all duration-300"
          style={{ left: box.l, top: box.t, width: box.w, height: box.h }} />
      ) : <div className="absolute inset-0 bg-[rgba(17,19,24,0.64)]" />}
      <div ref={cardRef} role="dialog" aria-label="Lesson" style={{ ...cardPos, width: 'min(400px, calc(100vw - 32px))', left: '50%', transform: 'translateX(-50%)' }}
        className="fixed z-[91] rounded-2xl bg-card p-4 shadow-2xl md:left-[calc(50%-210px)]">
        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-text-secondary">
          <span>Lesson {lesson + 1} · Step {i + 1} of {L.steps.length}</span>
          <span className="ml-auto flex gap-1">{L.steps.map((_, k) => <i key={k} className={`h-2 w-2 rounded-full ${k <= i ? 'bg-primary' : 'bg-border'}`} />)}</span>
        </div>
        <h3 className="font-display text-lg font-bold leading-tight">{step.title}</h3>
        <p className="mb-3 mt-1 text-[15px]">{missing && step.missing ? step.missing : step.text}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => (i > 0 ? setI(i - 1) : onEnd())} className="h-12 flex-1 rounded-xl border border-border bg-card font-semibold">{i > 0 ? 'Back' : 'Stop'}</button>
          <button type="button" autoFocus onClick={() => (last ? onEnd() : setI(i + 1))} className="h-12 flex-1 rounded-xl bg-primary font-bold text-white">{last ? 'Done' : 'Next'}</button>
        </div>
      </div>
    </div>
  );
}
