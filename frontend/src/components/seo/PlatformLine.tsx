import Link from 'next/link';

/**
 * The one line that says what KHEL-O is, under the heading of every locality, game, console, GTA 6 and
 * experience page. KHEL-O is the platform, never the café: partner venues run the sessions.
 */
export function PlatformLine({ className = '' }: { className?: string }) {
  return (
    <p className={`max-w-[62ch] text-caption text-text-secondary ${className}`}>
      <b className="font-semibold text-text-primary"><Link href="/" className="underline decoration-primary underline-offset-2 hover:text-primary">KHEL-O</Link> is BookMyShow for gaming cafés.</b> Discover gaming cafés, compare setups
      and prices, and book your next gaming session through one platform.
    </p>
  );
}
