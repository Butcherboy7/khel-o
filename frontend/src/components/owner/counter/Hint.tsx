'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';

/** Small ⓘ buttons for the Counter. Tap one: a short plain explanation, and a "Show me how" button that
 *  opens the matching lesson. Words are kept short on purpose: the people using this read little English. */
export const HintContext = createContext<{ learn: (lessonId: string) => void } | null>(null);

export const HINTS: Record<string, { title: string; text: string; lesson?: string }> = {
  counter: { title: 'Your Counter', lesson: 'tour', text: 'Each box is one machine. Tap a box to start a customer, end one, or check in a Khelo booking. Live = now. Later = reservations. Today = every customer. Close day = the night count.' },
  colours: { title: 'What the colours mean', lesson: 'tour', text: 'Green = free. Red = someone is playing. Pulsing red = their time is up. Amber with a K = a Khelo customer is coming. Dashed amber = kept for someone. Grey = not working. The +30 on a red box adds 30 minutes.' },
  sale: { title: 'Food / sale', lesson: 'menu', text: 'Sold a drink or a snack? Tap here, pick the item, tap how they paid. It goes into today’s money.' },
  event: { title: 'Event hold', lesson: 'sales', text: 'Keeps machines away from Khelo for a tournament or a party, so nobody can book them. A booking that is already paid is never cancelled.' },
  group: { title: 'Several at once', lesson: 'sales', text: 'A group walked in? Tap this, tap each machine, then Start. One timer for each machine and one bill.' },
  setup: { title: 'This setup', text: 'The setup name, the price for one hour, and how many machines are free. Tap the three dots to rename, change the price, or keep it for an event.' },
  coming: { title: 'Paid and coming up', lesson: 'khelo', text: 'These customers booked and paid on Khelo. When one arrives, tap Check in. There is nothing to collect.' },
  later: { title: 'Later', lesson: 'reserve', text: 'Reservations, events and paid Khelo bookings for the next days. Tap a customer to call or WhatsApp them. Remove a reservation and the seat goes back to Khelo.' },
  tally: { title: 'Does the day add up?', lesson: 'list', text: 'Total = Cash + UPI + Card + Khelo online + Still to collect. A green tick means every rupee is accounted for.' },
  today: { title: 'Today’s list', lesson: 'list', text: 'One line per customer. Tap a line to fix it or to collect money. This list is what goes into the Excel.' },
  count: { title: 'Count the drawer', lesson: 'close', text: 'Count the cash in your drawer and type it. The Counter tells you if it is short or extra.' },
  excel: { title: 'Excel', lesson: 'close', text: 'Downloads today’s sheet: the Day Sheet and a sheet for each type of machine. You can open it in Excel or Google Sheets.' },
  closeday: { title: 'Close day', lesson: 'close', text: 'Locks the day once everyone has finished. It works only when nobody is still playing.' },
  collect: { title: 'Still to collect', lesson: 'close', text: 'Customers who left without paying yet. Tap Collect when they pay.' },
  start: { title: 'Start a customer', lesson: 'start', text: 'Walk-in = they are here now. Reserve = they come later. Then pick the time, how long, and tap Start.' },
  mode: { title: 'Walk-in or Reserve', lesson: 'reserve', text: 'Walk-in: playing now. Reserve: coming later, you can send a pay link. If you pick a later time, it moves to Reserve by itself.' },
  time: { title: 'When did they start?', lesson: 'notebook', text: 'Leave it on Now if they just sat down. Writing it late? Pick the real start time. A greyed time is already taken on this machine.' },
  length: { title: 'How long?', lesson: 'start', text: 'Pick the time they paid for. “Until they leave” bills by the time played, rounded up to 15 minutes. A longer time is greyed out when a booking comes after.' },
  who: { title: 'Name and phone', text: 'Optional for a walk-in. Needed for a reservation so you can reach them. Regular customers show up as you type.' },
  paid: { title: 'Did they pay already?', lesson: 'notebook', text: 'Tap Cash, UPI or Card if they paid now. Leave it on “Pays when they finish” and you collect at the end.' },
  paylink: { title: 'Pay link', lesson: 'reserve', text: 'Sends the customer a Khelo link for this exact time. When they pay, the seat is theirs and they get a reminder. If they do not pay in time, the machine goes back to Khelo.' },
  end: { title: 'End a customer', lesson: 'end', text: 'Check the bill, tap how they paid, then tap Done. Still playing? Add time further down.' },
  bill: { title: 'The bill', lesson: 'end', text: 'The price for the time played, minus what they already paid. “To collect” is what the customer owes you now.' },
  howpaid: { title: 'How did they pay?', lesson: 'end', text: 'Tap how the customer paid. Split lets you take some in cash and some in UPI.' },
  discount: { title: 'Discount', text: 'Takes some rupees off the bill. Write a reason so you remember why.' },
  changetime: { title: 'Add or take off time', lesson: 'extend', text: 'They want to play longer? Tap +15, +30 or +1 hr. Added by mistake? Take it off. Only time not played yet can come off, and if they already paid you are told how much to give back. If the next slot is booked, the Counter tells you and shows when the machine is free.' },
  move: { title: 'Move or book later', text: 'Move: put this customer on another free machine. Book this machine for later: reserve it for a time after this session.' },
  khelo: { title: 'Khelo booking', lesson: 'khelo', text: 'This customer booked and paid on Khelo. Tap Check in when they arrive. The machine shown is a suggestion. They can sit anywhere, Khelo only counts the seats.' },
  kextend: { title: 'Give a Khelo customer more time', lesson: 'extend', text: 'They booked on Khelo and want to play longer? Pick the minutes, check the price, tap how they paid. You collect the money here at the counter. Khelo takes nothing, and the customer does not see this button. If the next slot is booked, the Counter tells you.' },
  held: { title: 'Reserved or held', lesson: 'reserve', text: 'Time kept for a customer. When they arrive, tap Start now. If they do not come within 15 minutes of the start time, the seat goes back to Khelo (a paid seat stays).' },
  edit: { title: 'Fix an entry', lesson: 'list', text: 'Change the name or phone, or tap how they paid to collect money that is still owed.' },
  menu: { title: 'My menu', lesson: 'menu', text: 'Your food and drinks with their prices. Add each item once. Next time, just search for it when you sell.' },
  menusearch: { title: 'Search your menu', lesson: 'menu', text: 'Type a few letters, or tap a section. Tap an item and the price fills in. You can still type a different price.' },
  rename: { title: 'Rename machines', text: 'Give each machine a name like PS5 Sofa 1. The names show on your floor and in the Excel.' },
  hold: { title: 'Event hold', lesson: 'sales', text: 'Pick the day, the time and which machines. Customers see your reason, and they cannot book those machines. Paid bookings are never cancelled.' },
};

export function Hint({ id, className = '' }: { id: string; className?: string }) {
  const ctx = useContext(HintContext);
  const h = HINTS[id];
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; w: number } | null>(null);

  useEffect(() => {
    if (!pos) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setPos(null); btn.current?.focus(); } };
    const away = () => setPos(null);
    window.addEventListener('keydown', k, true);
    window.addEventListener('resize', away);
    return () => { window.removeEventListener('keydown', k, true); window.removeEventListener('resize', away); };
  }, [pos]);

  if (!h) return null;

  function toggle(e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (pos) { setPos(null); return; }
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = Math.min(304, vw - 24);
    const left = Math.max(12, Math.min(vw - w - 12, r.left + r.width / 2 - w / 2));
    const below = vh - r.bottom > 230 || vh - r.bottom > r.top;
    setPos(below ? { left, top: r.bottom + 8, w } : { left, bottom: vh - r.top + 8, w });
  }

  return (
    <>
      <button ref={btn} type="button" onClick={toggle} aria-label={`What is this? ${h.title}`} aria-expanded={!!pos} aria-haspopup="dialog"
        className={`inline-grid h-7 w-7 shrink-0 place-items-center rounded-full align-middle text-primary-dark hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [@media(pointer:coarse)]:h-8 [@media(pointer:coarse)]:w-8 ${pos ? 'bg-primary/15' : ''} ${className}`}>
        <Info size={16} aria-hidden />
      </button>
      {pos && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-[80]" onClick={(e) => { e.stopPropagation(); setPos(null); }} />
          <div role="dialog" aria-label={h.title} style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.w }}
            className="fixed z-[81] rounded-2xl border border-border bg-card p-4 text-text-primary shadow-2xl">
            <b className="block font-display text-base leading-tight">{h.title}</b>
            <p className="mb-3 mt-1 text-[15px] leading-snug">{h.text}</p>
            <div className="flex gap-2">
              {h.lesson && ctx && (
                <button type="button" autoFocus onClick={() => { setPos(null); ctx.learn(h.lesson!); }} className="h-11 flex-1 rounded-xl bg-primary px-3 text-sm font-bold text-white">Show me how</button>
              )}
              <button type="button" autoFocus={!(h.lesson && ctx)} onClick={() => { setPos(null); btn.current?.focus(); }} className="h-11 flex-1 rounded-xl border border-border bg-card px-3 text-sm font-semibold">Got it</button>
            </div>
          </div>
        </>, document.body)}
    </>
  );
}
