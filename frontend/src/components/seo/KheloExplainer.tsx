import Link from 'next/link';
import { ArrowRight, CalendarClock, MapPinned, QrCode, Wallet } from 'lucide-react';

const STEPS = [
  { icon: MapPinned, label: 'Find a café' },
  { icon: CalendarClock, label: 'Pick a time' },
  { icon: Wallet, label: 'Pay online' },
  { icon: QrCode, label: 'Walk in with QR' },
];

/**
 * "What is KHEL-O" as a small animated card: the four steps light up one after another.
 * KHEL-O is the platform, never the café. The name and the button both link home / to the café list.
 */
export function KheloExplainer({ browseHref = '/cafes/hyderabad' }: { browseHref?: string }) {
  return (
    <section aria-labelledby="khelo-what" className="khelo-explainer relative overflow-hidden rounded-3xl bg-secondary p-5 text-white md:p-7">
      <style>{`
        @keyframes khelo-step { 0%, 4% { background: rgba(255,255,255,.08); transform: translateY(0) } 8%, 22% { background: #E8453C; transform: translateY(-3px) } 28%, 100% { background: rgba(255,255,255,.08); transform: translateY(0) } }
        @keyframes khelo-drift { 0% { transform: translate(0,0) } 100% { transform: translate(-24px, 18px) } }
        .khelo-explainer .step { animation: khelo-step 8s ease-in-out infinite; }
        .khelo-explainer .glow { animation: khelo-drift 9s ease-in-out infinite alternate; }
        @media (prefers-reduced-motion: reduce) { .khelo-explainer .step, .khelo-explainer .glow { animation: none; } }
      `}</style>
      <span aria-hidden="true" className="glow pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-primary/30 blur-3xl" />
      <div className="relative flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-overline font-semibold uppercase tracking-wider text-white/70">What is KHEL-O</span>
          <h2 id="khelo-what" className="font-heading text-[1.5rem] font-bold leading-tight text-balance md:text-[1.9rem]">
            <Link href="/" className="underline decoration-primary decoration-2 underline-offset-4 hover:decoration-white">KHEL-O</Link> is BookMyShow for gaming cafés.
          </h2>
          <p className="max-w-[60ch] text-body text-white/80">
            Discover gaming cafés near you, compare setups and prices, and book your next session in one place. We list the cafés, they run the session.
          </p>
        </div>
        <ol className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.label} className="step flex items-center gap-2 rounded-2xl px-3 py-3 text-caption font-semibold" style={{ animationDelay: `${i * 2}s` }}>
              <s.icon aria-hidden="true" className="h-5 w-5 flex-none" />
              {s.label}
            </li>
          ))}
        </ol>
        <Link href={browseHref} className="btn-depth inline-flex min-h-[44px] w-fit items-center gap-1.5 rounded-xl bg-primary px-5 text-body font-bold text-white">
          See all cafés <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}
