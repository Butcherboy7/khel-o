import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: { absolute: 'List your café on KHEL-O | Free, 5 minutes' },
  description: 'Own a gaming café, console lounge or snooker hall? Add it to KHEL-O for free. Sign in with Google, fill one short form, and we get you live.',
  alternates: { canonical: '/list-your-cafe' },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
