import Link from 'next/link';

/**
 * The line under a sign-up / Continue button. Tapping Continue is the consent
 * (no checkbox, no pop-up), so this has to be on screen, short, and say plainly
 * that it is activity inside KHEL-O, not browsing history. Reviewed by counsel
 * 2026-12-21. If the wording changes materially, bump CONSENT_VERSION in
 * backend/app/models/tracking_consent.py.
 */
export function ActivityNotice({ className = '' }: { className?: string }) {
  return (
    <p className={`text-center text-caption text-text-tertiary ${className}`}>
      We use your activity on KHEL-O to suggest cafes you&apos;ll love.{' '}
      <Link href="/privacy#activity" className="font-semibold text-text-secondary underline underline-offset-2">
        Privacy Policy
      </Link>
    </p>
  );
}
