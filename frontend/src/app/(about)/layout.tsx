import type { ReactNode } from 'react';
import Link from 'next/link';
import { SocialLinks } from '@/components/layout/SocialLinks';
import { CommunityButton } from '@/components/customer/CommunityInvite';
import { PageTop } from '@/components/layout/PageTop';

const FOOTER_LINKS = [
  { href: '/about', label: 'About Us' },
  { href: '/terms', label: 'Terms & Conditions (Gamers)' },
  { href: '/owner-terms', label: 'Terms & Conditions (Café Partners)' },
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/cookie-policy', label: 'Cookie Policy' },
  { href: '/refund-policy', label: 'Cancellation & Refunds' },
  { href: '/shipping-policy', label: 'Service Delivery' },
  { href: '/careers', label: 'Careers' },
  { href: '/internships', label: 'Internships' },
  { href: '/contact', label: 'Contact Us' },
];

/** The About page tells a story, so it gets the public header and footer
 *  of the legal pages without their sidebar and document styling. */
export default function AboutLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-surface">
      <PageTop>
        <nav className="flex items-center gap-1 whitespace-nowrap text-caption font-semibold" aria-label="Page navigation">
          <Link href="/careers" className="inline-flex min-h-[44px] items-center rounded-full px-3 text-text-secondary hover:bg-surface hover:text-text-primary max-[399px]:hidden">Careers</Link>
          <Link href="/" className="inline-flex min-h-[40px] items-center rounded-full bg-primary px-4 text-white shadow-card hover:opacity-90 max-[359px]:px-3">Open KHEL-O</Link>
        </nav>
      </PageTop>

      <main className="mx-auto w-full max-w-3xl px-4 py-10 md:px-6 md:py-14">{children}</main>

      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex max-w-content flex-wrap items-center justify-between gap-4 px-4 py-6 md:px-6">
          <span className="text-caption text-text-secondary">
            © {new Date().getFullYear()} KHEL-O. All rights reserved. Made with ❤️ in Hyderabad
          </span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-0">
            {FOOTER_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="inline-flex min-h-[40px] items-center text-caption font-medium text-text-secondary transition-colors hover:text-primary"
              >
                {link.label}
              </Link>
            ))}
            <SocialLinks className="border-l border-border pl-2" />
            <CommunityButton where="footer_about" />
          </div>
        </div>
      </footer>
    </div>
  );
}
