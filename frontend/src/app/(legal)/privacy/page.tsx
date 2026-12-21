import type { Metadata } from 'next';

export const metadata: Metadata = {
  alternates: { canonical: '/privacy' },
  title: 'Privacy Policy',
  description: 'How KHEL-O collects, uses, and protects your personal data.',
};

export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="prose-legal-updated">Last updated: 21 December 2026</p>

      <p>
        KHEL-O (&quot;we&quot;, &quot;us&quot;, &quot;our&quot;) respects your privacy. This policy explains what
        data we collect when you use our gaming café booking platform, why we collect it, and how it&apos;s
        protected.
      </p>

      <h2>1. Information We Collect</h2>
      <ul>
        <li><strong>Account information:</strong> full name, email address, phone number (optional), and a hashed password. We never store your password in plain text.</li>
        <li><strong>Booking information:</strong> the café, hardware tier, date/time, and seat count you book, plus your booking history.</li>
        <li><strong>Payment information:</strong> we do not collect or store card, UPI, or bank details ourselves. Payments are processed by Razorpay, and we only retain the payment status, amount, and Razorpay&apos;s transaction reference for our records.</li>
        <li><strong>Location:</strong> if you grant permission, we use your device&apos;s approximate location to show nearby cafés. For aggregate area statistics we record only the neighbourhood that location falls in (e.g. &ldquo;Madhapur&rdquo;), never your coordinates. You can decline this and search by city/area instead.</li>
        <li><strong>Usage data:</strong> basic technical logs (device type, IP address, pages visited) collected automatically to keep the Platform secure and to fix bugs, via our error-monitoring tool (Sentry). For a small sample of visits, and whenever an error happens, Sentry also records what appeared on screen and where you tapped, so we can see what went wrong. Anything you type into a form, and your payment details, are left out of these recordings.</li>
        <li><strong>Referral/attribution data:</strong> an anonymous session identifier and, if present, the campaign and ad in the link you arrived from (e.g. <code>utm_source</code>, <code>utm_content</code>), stored in your browser&apos;s local storage. Used only to see in aggregate which channel or ad brought visitors, signups and bookings — never to build a cross-site advertising profile.</li>
      </ul>
      <p>See our <a href="/cookie-policy">Cookie Policy</a> for the full list of what we store in your browser and why.</p>

      <h2 id="activity">Your activity on KHEL-O</h2>
      <p>
        To suggest cafés you&apos;ll like and to improve the app, we record what you do <strong>inside KHEL-O</strong>:
        pages you open, cafés you view or scroll past, what you search for, filters you use, the time slot you
        pick, and where you stop in a booking. We do <strong>not</strong> see your browsing history, other apps or
        sites, or what you type into forms.
      </p>
      <ul>
        <li><strong>Before you sign up</strong> this is tied only to a random identifier in your browser, with no name, phone number or email attached.</li>
        <li><strong>When you sign up or sign in</strong>, that earlier activity is linked to your account. Continuing from the sign-up screen, with the notice shown under the button, is your agreement. If you had an account before this notice, we show you a one-time card.</li>
        <li><strong>Location:</strong> only an approximate area (a neighbourhood). Precise location is used only if you tap &ldquo;near me&rdquo; and allow it in your phone&apos;s permission prompt.</li>
        <li><strong>How long:</strong> activity is kept for up to 12 months and then deleted. Bookings and payments are kept as our legal and accounting records.</li>
        <li><strong>Opt out any time:</strong> Profile &rarr; Personalised recommendations. Switching it off stops this tracking and deletes the activity we stored about you. You can also delete your account, or contact us to see or erase your data.</li>
      </ul>

      <h2>2. How We Use Your Information</h2>
      <ul>
        <li>To create and manage your account and process your bookings.</li>
        <li>To send booking confirmations, reminders, and check-in QR passes.</li>
        <li>To share the booking details the Café Partner you&apos;ve booked needs to check you in and reach you about your session: your name, booking reference, seat count, and your email address and phone number (if you&apos;ve added one).</li>
        <li>To respond to support requests you submit.</li>
        <li>To detect and prevent fraud or abuse of the Platform.</li>
      </ul>

      <h2>3. Who We Share Data With</h2>
      <ul>
        <li><strong>Razorpay</strong> — to process your payment. Governed by Razorpay&apos;s own privacy policy.</li>
        <li><strong>The Café Partner you book with</strong> — your name, email address, phone number (if added), booking reference, and session time, so they can honor your reservation.</li>
        <li><strong>Sentry</strong> — technical error logs and, for a sample of visits, a recording of what appeared on screen (which can include your name and booking details, but never what you type into forms or your payment details), used only to diagnose and fix bugs. Not used for advertising or profiling.</li>
      </ul>
      <p>We do not sell your personal data to third parties.</p>

      <h2>4. Data Retention</h2>
      <p>
        We retain account and booking data for as long as your account is active, and for a reasonable period
        afterward as required for accounting, dispute resolution, and legal compliance. You can delete your
        account yourself at any time from <a href="/delete-account">Delete Account</a> (also under Profile in
        the app); that page lists exactly what is deleted and what is kept.
      </p>

      <h2>5. Your Rights</h2>
      <ul>
        <li>Access and correct the personal information in your profile at any time from the app.</li>
        <li>Request a copy of the data we hold about you.</li>
        <li>Request deletion of your account and associated personal data, subject to bookings/payment records we&apos;re legally required to retain.</li>
      </ul>

      <h2>6. Security</h2>
      <p>
        Passwords are hashed, not stored in plain text. Payment data never touches our servers — it&apos;s
        handled directly by Razorpay, a PCI-DSS compliant payment gateway. Access to booking and user data
        within KHEL-O is restricted by role (gamer, café owner, venue staff, admin), so venue staff can only see
        bookings for their own café.
      </p>

      <h2>7. Cookies &amp; Local Storage</h2>
      <p>
        We use browser local storage to keep you signed in, remember basic preferences (like your selected city),
        and store the anonymous attribution data described in Section 1. We do not use third-party advertising
        cookies. Google Sign-In and Razorpay may set their own cookies during sign-in or checkout — see our{' '}
        <a href="/cookie-policy">Cookie Policy</a> for details.
      </p>

      <h2>8. Children</h2>
      <p>KHEL-O is intended for users aged 13 and above. If you believe a minor under 13 has created an account, contact us and we&apos;ll remove it.</p>

      <h2>9. Changes to This Policy</h2>
      <p>We may update this policy as the Platform evolves. Material changes will be reflected here with an updated &quot;Last updated&quot; date.</p>

      <h2>10. Contact</h2>
      <p>Questions about this policy or your data? Reach us via the details on our <a href="/contact">Contact Us</a> page.</p>
    </>
  );
}
