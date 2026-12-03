'use client';

import Link from 'next/link';
import { btnSoft } from '@/components/acquisition/bits';

const Q: { q: string; a: string }[] = [
  { q: 'What do I do first?', a: 'Open Today and tap “Open and call”. Call the café, then tap one button for what happened. If they’re interested, fill in the sections as they talk.' },
  { q: 'What do the stage names mean?', a: 'Not contacted → No answer / Call back → Spoke to them → Interested → Info collected → Waiting for photos → Waiting for review → Published. We move the stage for you; you never set it by hand.' },
  { q: 'What is Basic, Verified and Full?', a: 'Basic is the minimum to show the café: name, area, phone, hours, what setups they have and a price for each. Verified adds photos and the owner confirming the details. Full is the founder’s onboarding call. You only need to get Basic to 100% to send for review.' },
  { q: 'What if the owner won’t share a price?', a: 'Save what you have. The checklist will say a price is missing, and you can follow up later. Never guess a price.' },
  { q: 'Can I take photos from Google or Instagram?', a: 'Only if the owner says yes. Pick where the photo came from on each photo. “Permission pending” photos are saved but never published.' },
  { q: 'What must I never ask or write down?', a: 'Never ask for or write passwords, OTPs, card numbers, UPI PINs or bank details. KHEL-O blocks notes that look like payment details.' },
  { q: 'Wrong number?', a: 'Tap “Wrong number”. We mark the phone as bad and ask you to find the right one. Try their Instagram or Google listing.' },
  { q: 'I typed something wrong', a: 'Your work saves as you type. Fix the field and it saves again. A call button you tapped by mistake can be undone for a minute with the Undo button.' },
  { q: 'Who publishes the café?', a: 'Your founder. After you tap “Send for review”, they check it and either publish it or tell you exactly what to fix.' },
];

export default function InternHelp() {
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-h1 text-text-primary">Help</h1>
      <button className={btnSoft} onClick={() => window.dispatchEvent(new Event('acq-tour'))}>Show the quick tour again</button>
      <div className="space-y-2">
        {Q.map((x) => (
          <details key={x.q} className="rounded-xl border border-border bg-card p-4">
            <summary className="cursor-pointer text-body font-semibold text-text-primary">{x.q}</summary>
            <p className="mt-2 text-body text-text-secondary">{x.a}</p>
          </details>
        ))}
      </div>
      <p className="text-body text-text-secondary">Stuck? Message your founder on WhatsApp. Or <Link className="text-primary underline" href="/intern">go back to Today</Link>.</p>
    </div>
  );
}
