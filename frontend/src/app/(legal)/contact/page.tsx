import { CopyPhoneButton } from '@/components/ui/PhoneInline';
import type { Metadata } from 'next';
import { PlayGta6Cta } from '@/components/customer/PlayGta6Cta';
import { Mail, Phone, MapPin } from 'lucide-react';
import { ContactForm } from './ContactForm';

export const metadata: Metadata = {
  alternates: { canonical: '/contact' },
  title: 'Contact Us',
  description: 'Contact KHEL-O, the gaming café booking platform in Hyderabad: phone, WhatsApp, email and a contact form. We reply within 1–2 business days.',
};

export default function ContactPage() {
  return (
    <>
      <h1>Contact Us</h1>
      <p className="prose-legal-updated">We usually respond within 1–2 business days.</p>

      <p>
        KHEL-O is operated as a sole proprietorship by Mohammed Abdullah, based in Hyderabad, Telangana, India. For booking,
        payment, or account issues, the fastest path is the in-app Help &amp; Support ticket form (Profile → Help
        &amp; Support) since it&apos;s tied to your account and booking history. For everything else, reach us
        directly:
      </p>

      <div className="not-prose grid grid-cols-1 sm:grid-cols-3 gap-4 my-8">
        <a
          href="mailto:hello@khel-o.com"
          className="flex flex-col items-start gap-2 rounded-2xl border border-border bg-card p-5 hover:border-primary/40 transition-colors"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Mail className="h-5 w-5" />
          </div>
          <span className="text-caption font-semibold text-text-primary">Email</span>
          <span className="text-caption text-text-secondary break-all">hello@khel-o.com</span>
        </a>

        <div className="flex flex-col gap-1">
        <a
          href="tel:+918142128389"
          className="flex flex-col items-start gap-2 rounded-2xl border border-border bg-card p-5 hover:border-primary/40 transition-colors"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Phone className="h-5 w-5" />
          </div>
          <span className="text-caption font-semibold text-text-primary">Phone</span>
          <span className="text-caption text-text-secondary">+918142128389</span>
        </a>
        <CopyPhoneButton where="contact" label className="self-start" />
        </div>

        <div className="flex flex-col items-start gap-2 rounded-2xl border border-border bg-card p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <MapPin className="h-5 w-5" />
          </div>
          <span className="text-caption font-semibold text-text-primary">Location</span>
          <span className="text-caption text-text-secondary">Prajay Apartment, Kompally, Hyderabad, Telangana, India</span>
        </div>
      </div>

      <h2>Business Hours</h2>
      <p>Monday – Saturday, 10:00 AM – 7:00 PM IST. Support tickets submitted outside these hours are answered the next business day.</p>

      <h2>Café Partner Enquiries</h2>
      <p>
        Own a gaming café and want to list on KHEL-O? Apply directly from the app (Profile → Become a Partner) or
        email us using the address above.
      </p>

      <h2>Send Us a Message</h2>
      <ContactForm />
      <div className="not-prose mt-8">
        <PlayGta6Cta from="contact" />
      </div>
    </>
  );
}
