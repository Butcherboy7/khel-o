import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, MapPin, Clock, Wallet } from 'lucide-react';
import { ROLES } from '@/lib/careers';

export const metadata: Metadata = {
  alternates: { canonical: '/careers' },
  title: 'Careers and Internships at KHEL-O',
  description: 'Join KHEL-O, the platform for finding and booking gaming cafés. See open roles and internships and apply online.',
  openGraph: {
    type: 'website', siteName: 'KHEL-O', locale: 'en_IN', url: '/careers',
    title: "We're hiring: internships at KHEL-O",
    description: 'Paid, remote internships at KHEL-O, the BookMyShow for gaming cafés. Sell, onboard and grow gaming cafés. Apply online in a couple of minutes.',
  },
  twitter: { card: 'summary_large_image', title: "We're hiring: internships at KHEL-O", description: 'Paid, remote internships at KHEL-O. Apply online.' },
};

export default function CareersPage() {
  return (
    <div className="flex flex-col gap-10">
      <header>
        <p className="text-overline font-bold uppercase tracking-wider text-primary">Careers</p>
        <h1 className="mt-2 font-heading text-display font-bold tracking-tight text-text-primary">Help gamers find their next gaming café</h1>
        <p className="mt-3 max-w-2xl text-body text-text-secondary">
          KHEL-O is built in Hyderabad. We are a small team that moves fast, and we give interns real work from day one.
          Pick a role below and apply in a couple of minutes.
        </p>
      </header>

      <section id="internships" aria-labelledby="open-roles" className="scroll-mt-24">
        <h2 id="open-roles" className="font-heading text-h2 font-bold text-text-primary">Open roles and internships</h2>
        <ul className="mt-4 flex flex-col gap-4">
          {ROLES.map((r) => (
            <li key={r.slug}>
              <Link
                href={`/careers/${r.slug}`}
                className="group flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-primary/10 px-3 py-1 text-caption font-semibold text-primary">{r.type}</span>
                </div>
                <h3 className="font-heading text-h3 font-bold text-text-primary">{r.title}</h3>
                <p className="text-body text-text-secondary">{r.summary}</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-caption text-text-secondary">
                  <span className="inline-flex items-center gap-1.5"><Wallet className="h-4 w-4" aria-hidden /> {r.stipend}</span>
                  <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" aria-hidden /> {r.duration}</span>
                  <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" aria-hidden /> {r.location}</span>
                </div>
                <span className="inline-flex items-center gap-1.5 text-body font-semibold text-primary">
                  View and apply <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-caption text-text-secondary">
        Don&apos;t see a fit? Tell us about yourself on our{' '}
        <Link href="/contact" className="font-semibold text-primary hover:underline">Contact Us</Link> page.
      </p>
    </div>
  );
}
