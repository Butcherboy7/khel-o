import Script from 'next/script';
import type { Metadata, Viewport } from 'next';
import { Space_Grotesk, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import { Providers } from './providers';
import { getPublicEnv } from '@/lib/runtimeEnv';
import { CookieConsentBanner, COOKIE_NOTICE_SCRIPT } from '@/components/layout/CookieConsentBanner';
import { HINTS_SEEN_SCRIPT } from '@/lib/customerGuideCopy';
import '../globals.css';

/* ── Font Loading ────────────────────────────────────────────────── */

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-space-grotesk',
  weight: ['600', '700'],
});

const plusJakartaSans = Plus_Jakarta_Sans({
  // latin-ext holds the ₹ sign, which is on nearly every page. Listing it
  // here preloads it with the others: otherwise the browser only found it
  // after the CSS had loaded and the price text had laid out (PageSpeed's
  // longest request chain, 4.3 s on a slow phone).
  subsets: ['latin', 'latin-ext'],
  display: 'swap',
  variable: '--font-plus-jakarta',
  weight: ['400', '500', '600'],
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-jetbrains-mono',
  weight: ['400', '600', '700'],
});

/* ── Metadata ────────────────────────────────────────────────────── */

const SITE_URL = getPublicEnv('NEXT_PUBLIC_APP_URL', 'https://khel-o.online');

// One brand line, used by the homepage title, the Open Graph and Twitter titles
// and the site-wide defaults, so every place that names KHEL-O says the same thing.
// The name is always "KHEL-O"; "Khelo" and "KHELO" are alternate spellings (see the JSON-LD below).
const BRAND_TITLE = 'KHEL-O: Book Gaming Cafés in Hyderabad, PS5 & PC';
const BRAND_DESCRIPTION =
  'Book a gaming café in Hyderabad. See PS5 and PC prices, pick a free slot, pay online. Café not listed for booking? Vote it in: India\'s first player vote for gaming cafés.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Google Search Console ownership check — set NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
  // to the token from Search Console's "HTML tag" method; omitted when unset.
  // Bing Webmaster Tools (ChatGPT and Copilot search read Bing's index): NEXT_PUBLIC_BING_SITE_VERIFICATION.
  verification:
    getPublicEnv('NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION', '') || getPublicEnv('NEXT_PUBLIC_BING_SITE_VERIFICATION', '')
      ? {
          ...(getPublicEnv('NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION', '') ? { google: getPublicEnv('NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION', '') } : {}),
          ...(getPublicEnv('NEXT_PUBLIC_BING_SITE_VERIFICATION', '')
            ? { other: { 'msvalidate.01': getPublicEnv('NEXT_PUBLIC_BING_SITE_VERIFICATION', '') } }
            : {}),
        }
      : undefined,
  title: {
    default: BRAND_TITLE,
    template: '%s | KHEL-O',
  },
  description: BRAND_DESCRIPTION,
  keywords: [
    'pre-book gaming cafe',
    'GTA 6 gaming cafe near me',
    'play GTA 6 PS5 cafe',
    'PS5 gaming cafe Hyderabad',
    'book PS5 slot',
    'gaming café',
    'book gaming PC',
    'esports café India',
    'KHEL-O',
    'gaming lounge booking',
    'PS5 café booking',
    'gaming café near me',
    'snooker booking',
    'pool table near me',
    'bowling alley booking',
    'VR gaming near me',
  ],
  authors: [{ name: 'KHEL-O' }],
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'KHEL-O',
  },
  icons: {
    icon: '/icons/icon-192x192.png',
    apple: '/apple-touch-icon.png',
  },
  // No site-wide canonical: a child page without its own would inherit '/' and
  // tell Google it is a copy of the homepage. Each public page sets its own.
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    siteName: 'KHEL-O',
    url: SITE_URL,
    title: BRAND_TITLE,
    description: BRAND_DESCRIPTION,
    images: [{ url: '/og/khelo-share.png', width: 1200, height: 630, alt: 'KHEL-O: book gaming cafés, snooker and bowling in Hyderabad' }],
  },
  twitter: {
    card: 'summary_large_image',
    images: ['/og/khelo-share.png'],
    title: BRAND_TITLE,
    description: BRAND_DESCRIPTION,
  },
};

const organizationJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': `${SITE_URL}/#organization`,
  name: 'KHEL-O',
  // How people actually type it. "KHEL-O" is the name; these are spellings of the same brand.
  alternateName: ['Khelo', 'KHELO', 'Khel-O', 'khel-o.com'],
  // Keeps KHEL-O apart from Khelo India, the national sports programme.
  disambiguatingDescription: 'KHEL-O is a gaming café booking platform. It is not connected with Khelo India, the national sports programme.',
  url: SITE_URL,
  logo: `${SITE_URL}/brand/khelo-logo-512.png`,
  // Only the profiles linked in the footer (components/layout/SocialLinks.tsx). Add a profile here
  // only after it is linked there, and only if it is an official KHEL-O account.
  sameAs: [
    'https://www.instagram.com/khelo.journey/',
    'https://www.youtube.com/@khel-o.journey',
    'https://x.com/khheloo',
    'https://www.threads.com/@khelo.support',
    'https://www.linkedin.com/company/khel-o/',
    'https://www.reddit.com/user/Khelo_journey/',
  ],
  description:
    'KHEL-O is a gaming café discovery and booking platform for gaming cafés, snooker clubs and bowling alleys in Hyderabad, India. Players find a venue, check real-time availability, book a slot and pay online. The venues are independent partners.',
  areaServed: { '@type': 'City', name: 'Hyderabad' },
  founder: {
    '@type': 'Person',
    name: 'Mohammed Abdullah',
  },
  address: {
    '@type': 'PostalAddress',
    addressLocality: 'Hyderabad',
    addressRegion: 'Telangana',
    addressCountry: 'IN',
  },
  email: 'hello@khel-o.com',
  telephone: '+918142128389',
  // One number for calls and WhatsApp (constants/contact.ts). Support hours as on the Contact page.
  contactPoint: [{
    '@type': 'ContactPoint',
    telephone: '+918142128389',
    email: 'hello@khel-o.com',
    contactType: 'customer support',
    areaServed: 'IN',
    hoursAvailable: { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '10:00', closes: '19:00' },
  }],
};

const websiteJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': `${SITE_URL}/#website`,
  // The same name as the Organization and og:site_name, so Google reads one brand, not three.
  name: 'KHEL-O',
  alternateName: ['Khelo', 'KHELO'],
  url: SITE_URL,
  description: BRAND_DESCRIPTION,
  inLanguage: 'en-IN',
  publisher: { '@id': `${SITE_URL}/#organization` },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  // Matches the white app header. Android's status bar takes this colour, in
  // Chrome and in the Play Store app (a TWA of this site, see android/).
  themeColor: '#FFFFFF',
  // Without this, iOS Safari letterboxes the page above the home indicator and
  // every env(safe-area-inset-*) in the app resolves to 0px — which silently
  // no-ops the offsets the sticky payment/booking bars are positioned with, so
  // they sit at the wrong height and drift as the URL bar collapses. Any
  // element that consumes a safe-area inset depends on this being set.
  viewportFit: 'cover',
};

/* ── Root Layout ─────────────────────────────────────────────────── */

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      // The cookie-notice script sets data-cookie-ok before React hydrates.
      suppressHydrationWarning
      className={`${spaceGrotesk.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="font-body bg-surface text-text-primary antialiased">
        {/* Injects window.__ENV__ from the container's real runtime env.
            beforeInteractive guarantees this runs before any other script
            (including Sentry's instrumentation-client), so nothing reads a
            stale/missing value. See src/lib/runtimeEnv.ts. */}
        <Script src="/api/runtime-env" strategy="beforeInteractive" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
        />
        <script dangerouslySetInnerHTML={{ __html: COOKIE_NOTICE_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: HINTS_SEEN_SCRIPT }} />
        <CookieConsentBanner />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
