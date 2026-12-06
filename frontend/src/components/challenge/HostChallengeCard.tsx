import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { whatsappHref } from '@/constants/contact';
import { cn } from '@/lib/cn';

export const HOST_CHALLENGE_MESSAGE = 'Hi KHEL-O! We want to conduct the next challenge with you. Can we talk about it?';

/** "Want to run your own challenge with us?" One tap opens WhatsApp with the message already typed. */
export function HostChallengeCard({ tone = 'light', className, showMore = true }: { tone?: 'light' | 'dark'; className?: string; showMore?: boolean }) {
  const dark = tone === 'dark';
  return (
    <section
      aria-label="Run a challenge with KHEL-O"
      className={cn('flex flex-col gap-3 rounded-2xl p-4', dark ? 'bg-white/[0.06] text-[#F4F1EC] ring-1 ring-white/10' : 'border border-border bg-card text-text-primary shadow-card', className)}
    >
      <div>
        <h2 className="font-heading text-h3 font-bold leading-tight">Want to run your own challenge with us?</h2>
        <p className={cn('mt-1 text-body', dark ? 'text-white/70' : 'text-text-secondary')}>
          A college, a club, a café or a brand? We bring the bracket, the sign-ups, the live scores and the crowd. Talk to the founder.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={whatsappHref(HOST_CHALLENGE_MESSAGE)}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-depth inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#25D366] px-5 font-bold text-[#06210F]"
        >
          <MessageCircle className="h-5 w-5" aria-hidden /> Message the founder
        </a>
        {showMore && (
          <Link href="/host-a-challenge" className={cn('inline-flex min-h-[44px] items-center px-2 text-body font-semibold underline-offset-2 hover:underline', dark ? 'text-white/80' : 'text-primary')}>
            How it works
          </Link>
        )}
      </div>
    </section>
  );
}
