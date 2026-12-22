import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: { absolute: 'List your café on KHEL-O | Free, 5 minutes' },
  description: 'Own a gaming café, console lounge or snooker hall? Add it to KHEL-O for free. Sign in with Google, fill one short form, and we get you live.',
  // The WhatsApp preview. WhatsApp remembers an image by its file name, so a new design needs a new name (-v2).
  openGraph: {
    title: 'Get your gaming café listed on KHEL-O', description: 'Free. About 5 minutes, from your phone.',
    url: '/list-your-cafe', siteName: 'KHEL-O', type: 'website',
    images: [{ url: '/og/list-your-cafe-v1.jpg', width: 1200, height: 630, alt: 'Get your gaming café listed on KHEL-O' }],
  },
  twitter: { card: 'summary_large_image', images: ['/og/list-your-cafe-v1.jpg'] },
  alternates: { canonical: '/list-your-cafe' },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
