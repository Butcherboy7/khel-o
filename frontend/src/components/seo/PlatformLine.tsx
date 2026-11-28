import Link from 'next/link';
import { CalendarClock, MapPinned, QrCode, Wallet } from 'lucide-react';

/**
 * One line that says what KHEL-O is, shown under the heading of every locality, game, console, GTA 6 and
 * experience page: BookMyShow for gaming cafés, then the four steps as icons. KHEL-O is the platform, never the café.
 */
export function PlatformLine({ className = '' }: { className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-secondary px-4 py-3 text-white ${className}`}>
      <p className="text-body-emphasis font-bold">
        <Link href="/" className="underline decoration-primary decoration-2 underline-offset-4 hover:decoration-white">KHEL-O</Link> is BookMyShow for gaming cafés
      </p>
      <ul className="flex items-center gap-3 text-[12px] font-semibold text-white/80" aria-label="How it works">
        <li className="flex items-center gap-1"><MapPinned aria-hidden="true" className="h-4 w-4 text-primary" />Find</li>
        <li className="flex items-center gap-1"><CalendarClock aria-hidden="true" className="h-4 w-4 text-primary" />Pick time</li>
        <li className="flex items-center gap-1"><Wallet aria-hidden="true" className="h-4 w-4 text-primary" />Pay</li>
        <li className="flex items-center gap-1"><QrCode aria-hidden="true" className="h-4 w-4 text-primary" />Walk in</li>
      </ul>
    </div>
  );
}
