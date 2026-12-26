import Link from 'next/link';
import { COMMUNITY_MEMBERS_FLOOR } from '@/lib/challenge';
import { FIRST_CLAIM, FIRST_CLAIM_NOTE } from '@/lib/firstClaim';
import { MISSION } from '@/lib/mission';
import { festivePhase, newYearNumber } from '@/lib/festive';
import { Search, SlidersHorizontal, CreditCard, QrCode, Radio, RotateCcw, ShieldCheck, Zap } from 'lucide-react';

// Server-rendered, so the copy is in the raw HTML. Plain, verifiable claims
// only — each one describes how the product actually works today.

const STEPS = [
  { icon: Search, title: 'Find a café', body: 'Search by city, game or what you want to play.' },
  { icon: SlidersHorizontal, title: 'Choose your setup', body: 'Pick a PC, console or table and a time slot.' },
  { icon: CreditCard, title: 'Book & pay', body: 'Pay online in a few taps. The total is shown upfront.' },
  { icon: QrCode, title: 'Show your pass & play', body: 'Scan your QR pass at the desk. Your station is ready.' },
];

const REASONS = [
  { icon: Radio, title: 'Live availability', body: 'See which stations are free before you leave home.' },
  { icon: Zap, title: 'Instant confirmation', body: 'Your slot is locked the moment you pay.' },
  { icon: RotateCcw, title: 'Easy cancellation', body: 'Cancel 2+ hours before your session for a full refund.' },
  { icon: ShieldCheck, title: 'Secure payments', body: 'Payments are processed by Razorpay. Cards, UPI and wallets.' },
];

/** Christmas first until it is over, then New Year; gone after 3 January. */
function festiveLinks(): [string, string][] {
  const phase = festivePhase();
  if (!phase) return [];
  const ny: [string, string] = ['/guides/new-year-in-hyderabad', `New Year ${newYearNumber()} in Hyderabad with friends`];
  return phase === 'christmas' ? [['/guides/christmas-in-hyderabad', 'Christmas in Hyderabad with friends'], ny] : [ny];
}

function Grid({ items }: { items: typeof STEPS }) {
  return (
    <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map(({ icon: Icon, title, body }, i) => (
        <li key={title} className="flex gap-3 rounded-2xl border border-border bg-card p-4">
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <div className="flex flex-col gap-0.5">
            <h3 className="font-heading text-body-emphasis text-text-primary">
              <span className="sr-only">{i + 1}. </span>
              {title}
            </h3>
            <p className="text-caption text-text-secondary">{body}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function HomeSections() {
  return (
    <div className="flex flex-col gap-8 pt-4">
      {/* The brand explained in plain words, in the raw HTML, for people and for search and answer engines. */}
      <section aria-labelledby="what-is-khelo" className="flex max-w-[68ch] flex-col gap-2">
        <h2 id="what-is-khelo" className="font-heading text-h2 text-text-primary">What is KHEL-O?</h2>
        <p className="text-body text-text-secondary">
          <b className="font-semibold text-text-primary">KHEL-O is {FIRST_CLAIM}*.</b> It lists independent gaming cafés, snooker clubs and bowling
          alleys in Hyderabad, shows their prices and live free slots, and lets you book and pay online.
        </p>
        <p className="text-caption text-text-secondary">{FIRST_CLAIM_NOTE}</p>
        <p className="text-body text-text-secondary">
          <Link href="/community" className="font-semibold text-primary-dark hover:underline">{MISSION}</Link>{' '}
          {COMMUNITY_MEMBERS_FLOOR}+ Hyderabad gamers are already in.
        </p>
        <p className="text-body text-text-secondary">
          Your café isn&apos;t bookable yet?{' '}
          <Link href="/vote" className="font-semibold text-primary-dark hover:underline">Vote for it</Link>, and we show the owner how many players are waiting.
        </p>
        <p className="text-body text-text-secondary">
          <b className="font-semibold text-text-primary">It is not a café.</b> KHEL-O does not own or run the venues. Each one is an
          independent partner that sets its own prices, hours and rules, and you can compare several by area, game, console and
          price in one place instead of one café&apos;s website at a time.
        </p>
        <p className="text-body text-text-secondary">
          <b className="font-semibold text-text-primary">It is not Khelo India.</b> KHEL-O is not connected with Khelo India, the
          national sports programme.
        </p>
      </section>

      {/* Homepage to the other hubs. Each link goes to a page that exists to answer that question. */}
      <nav aria-label="Explore KHEL-O" className="flex flex-wrap gap-2">
        {[
          ...festiveLinks(),
          ['/gaming-cafe-near-me', 'Gaming cafe near me: open now'],
          ['/guides/gaming-cafe-price-per-hour', 'What an hour costs at every café'],
          ['/guides/indoor-games-in-hyderabad', 'Indoor games in Hyderabad with friends'],
          ['/gta6/hyderabad', 'Play GTA 6 at a PS5 café in Hyderabad'],
          ['/gta6/pc', 'GTA 6 on PC: not out yet, play it now'],
          ['/cafes/hyderabad/localities', 'Gaming cafés in every Hyderabad area'],
          ['/gta6', 'GTA 6 cafés across India'],
          ['/guides', 'GTA 6 guides: cost, booking, no console'],
          ['/vote', 'Vote your gaming café online'],
          ['/community', 'KHEL-O gamer community and challenges'],
        ].map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className="inline-flex min-h-[40px] items-center rounded-full border border-border bg-card px-3.5 text-caption font-semibold text-text-primary transition-colors hover:border-primary hover:text-primary"
          >
            {label}
          </Link>
        ))}
      </nav>

      <section aria-labelledby="how-it-works" className="flex flex-col gap-3">
        <h2 id="how-it-works" className="font-heading text-h2 text-text-primary">How KHEL-O works</h2>
        <Grid items={STEPS} />
      </section>

      <section aria-labelledby="why-khelo" className="flex flex-col gap-3">
        <h2 id="why-khelo" className="font-heading text-h2 text-text-primary">Why book through KHEL-O?</h2>
        <Grid items={REASONS} />
      </section>

      <div className="flex flex-col items-center gap-1 text-center text-caption text-text-secondary">
        <p>
          Own a gaming café?{' '}
          <Link href="/list-your-cafe" className="font-semibold text-primary-dark hover:underline">
            List it for free
          </Link>
        </p>
        <p>
          Know an owner?{' '}
          <Link href="/know-the-owner" className="font-semibold text-primary-dark hover:underline">
            Introduce us 👀
          </Link>
        </p>
      </div>
    </div>
  );
}
