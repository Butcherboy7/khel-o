import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, MapPin, Clock, Wallet, FileText } from 'lucide-react';
import { ROLES, getRole } from '@/lib/careers';
import { ApplyForm } from './ApplyForm';

export function generateStaticParams() {
  return ROLES.map((r) => ({ slug: r.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const role = getRole((await params).slug);
  if (!role) return { title: 'Careers' };
  const title = `${role.title}, ${role.type}`;
  const description = `${role.summary} ${role.stipend}. ${role.location}. Apply online.`;
  // Own share card, so a WhatsApp or LinkedIn link shows the job, not the Hyderabad café banner.
  return {
    alternates: { canonical: `/careers/${role.slug}` },
    title,
    description,
    openGraph: { type: 'website', siteName: 'KHEL-O', locale: 'en_IN', url: `/careers/${role.slug}`, title: `We're hiring: ${role.title}`, description },
    twitter: { card: 'summary_large_image', title: `We're hiring: ${role.title}`, description },
  };
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <section>
      <h2 className="font-heading text-h3 font-bold text-text-primary">{title}</h2>
      <ul className="mt-3 flex flex-col gap-2.5">
        {items.map((t) => (
          <li key={t} className="flex gap-3 text-body text-text-secondary">
            <span className="mt-2 h-1.5 w-1.5 flex-none rounded-full bg-primary" aria-hidden />
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function RolePage({ params }: { params: Promise<{ slug: string }> }) {
  const role = getRole((await params).slug);
  if (!role) notFound();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: role.title,
    description: `${role.about} ${role.explain.map((e) => e.text.join(' ')).join(' ')} ${role.does.join(' ')}`,
    employmentType: 'INTERN',
    jobLocationType: 'TELECOMMUTE',
    applicantLocationRequirements: { '@type': 'Country', name: 'India' },
    hiringOrganization: { '@type': 'Organization', name: 'KHEL-O', sameAs: 'https://khel-o.com' },
    datePosted: '2026-12-04',
  };

  return (
    <div className="flex flex-col gap-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div>
        <Link href="/careers" className="inline-flex items-center gap-1.5 text-caption font-semibold text-text-secondary hover:text-primary">
          <ArrowLeft className="h-4 w-4" aria-hidden /> All roles
        </Link>
        <p className="mt-6 text-overline font-bold uppercase tracking-wider text-primary">{role.type}</p>
        <h1 className="mt-2 font-heading text-display font-bold tracking-tight text-text-primary">{role.title}</h1>
        <div className="mt-4 flex flex-wrap gap-2">
          {[
            { icon: Wallet, text: role.stipend },
            { icon: Clock, text: role.duration },
            { icon: MapPin, text: role.location },
          ].map(({ icon: Icon, text }) => (
            <span key={text} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-caption font-semibold text-text-primary">
              <Icon className="h-4 w-4 text-primary" aria-hidden /> {text}
            </span>
          ))}
        </div>
      </div>

      <section>
        <h2 className="font-heading text-h3 font-bold text-text-primary">About the role</h2>
        <p className="mt-3 text-body text-text-secondary">{role.about}</p>
      </section>
      {role.explain.map((e) => (
        <section key={e.title}>
          <h2 className="font-heading text-h3 font-bold text-text-primary">{e.title}</h2>
          {e.text.map((t) => <p key={t} className="mt-3 text-body text-text-secondary">{t}</p>)}
        </section>
      ))}
      <List title="How the work goes" items={role.flow} />
      <List title="What you will do" items={role.does} />
      <List title="What you will not do" items={role.notDoes} />
      <List title="What we are looking for" items={role.needs} />
      <List title="What you get" items={role.gets} />

      <section>
        <h2 className="font-heading text-h3 font-bold text-text-primary">How we pick interns</h2>
        <p className="mt-3 text-body text-text-secondary">
          We do not hire on a résumé alone. We want to hear you speak, because most of this job is talking.
        </p>
        <ol className="mt-3 flex flex-col gap-3">
          {role.hiring.map((t, i) => (
            <li key={t} className="flex gap-3 text-body text-text-secondary">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-caption font-bold text-primary">{i + 1}</span>
              <span>{t}</span>
            </li>
          ))}
        </ol>
        <a
          href="/careers/KHELO-intern-guide.pdf"
          target="_blank"
          rel="noopener"
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-body font-semibold text-text-primary hover:border-primary"
        >
          <FileText className="h-5 w-5 text-primary" aria-hidden /> Read the intern guide first (PDF, 5 pages)
        </a>
      </section>

      <section id="apply" className="scroll-mt-24">
        <h2 className="font-heading text-h2 font-bold text-text-primary">Apply for this role</h2>
        <p className="mt-2 text-body text-text-secondary">
          Fill in the form and upload your résumé as a PDF. We read every application.
        </p>
        <div className="mt-5">
          <ApplyForm roleSlug={role.slug} roleTitle={role.title} />
        </div>
      </section>
    </div>
  );
}
