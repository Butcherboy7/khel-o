import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { OwnerForm } from './OwnerForm';

// khel-o.com/details/<token>: the private café details form an intern sends an owner on WhatsApp. No login.
export const metadata: Metadata = {
  title: 'Your café on KHEL-O',
  description: 'Tell gamers what your café has. Takes 3–4 minutes.',
  openGraph: {
    title: 'Your café on KHEL-O', description: 'Tell gamers what your café has. Takes 3–4 minutes.', siteName: 'KHEL-O', type: 'website',
    images: [{ url: '/og/list-your-cafe-v1.jpg', width: 1200, height: 630, alt: 'Get your gaming café listed on KHEL-O' }],
  },
  twitter: { card: 'summary_large_image', images: ['/og/list-your-cafe-v1.jpg'] },
  robots: { index: false, follow: false },
};

export default async function DetailsPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between gap-2 px-4">
          <Link href="/" className="flex h-11 items-center gap-2">
            <Image src="/brand/khelo-logo-64.png" alt="" width={32} height={32} className="h-8 w-8 rounded-lg" priority />
            <span className="font-heading text-h3 font-bold tracking-tight text-text-primary">KHEL-O</span>
          </Link>
          {/* The form saves itself; KHEL-O then shows a bar that brings them back to the same step. */}
          <Link href="/" className="inline-flex h-11 items-center gap-1.5 text-body font-semibold text-primary">See KHEL-O <ExternalLink className="h-4 w-4" aria-hidden /></Link>
        </div>
      </header>
      <OwnerForm token={token} />
    </div>
  );
}
