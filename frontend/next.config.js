/** @type {import('next').NextConfig} */
const { withSentryConfig } = require('@sentry/nextjs');

// P0-B2: next-pwa's DEFAULT runtimeCaching (node_modules/next-pwa/cache.js)
// includes a catch-all rule that NetworkFirst-caches every same-origin
// `/api/*` GET response except `/api/auth/*` — that means an authenticated
// response like GET /api/bookings gets stored under that URL in the Cache
// Storage API. If a second user signs in on the same browser/device (shared
// kiosk PC, family device) and the network is slow or briefly unavailable
// within the 10s timeout, the service worker can serve User A's cached
// booking/profile/payment data to User B. There is no per-user cache key
// here, so the only safe fix is to never cache API responses at all —
// override the default list with NetworkOnly for every `/api/*` route.
// Static assets (JS/CSS/fonts/images) keep next-pwa's normal defaults,
// which are not user-specific.
const defaultRuntimeCaching = require('next-pwa/cache');
const runtimeCaching = defaultRuntimeCaching.map((entry) => {
  // Café photos: a photo URL never changes its bytes (uploads get a fresh
  // random key), so once a size is on the phone it is served from there
  // with no network at all. The default (StaleWhileRevalidate, 64 photos,
  // one day) re-downloaded every photo on every view and forgot them by the
  // next day. ~300 resized WebPs is roughly 15 MB.
  if (entry.options?.cacheName === 'next-image') {
    return {
      ...entry,
      handler: 'CacheFirst',
      options: {
        ...entry.options,
        expiration: { maxEntries: 300, maxAgeSeconds: 30 * 24 * 60 * 60, purgeOnQuotaError: true },
      },
    };
  }
  const isApiRule =
    typeof entry.urlPattern === 'function' &&
    entry.options?.cacheName === 'apis';
  if (!isApiRule) return entry;
  return {
    urlPattern: entry.urlPattern,
    handler: 'NetworkOnly',
    method: 'GET',
    // next-pwa's `fallbacks` reads every rule's options and crashes the build
    // without one. For an API request its fallback only ever answers
    // Response.error() (the offline page is for documents), same as no rule.
    options: {},
  };
});

let withPWA;
try {
  withPWA = require('next-pwa')({
    dest: 'public',
    disable: process.env.NODE_ENV === 'development',
    register: true,
    // P0-B3: a new service worker used to call self.skipWaiting()
    // unconditionally, so the moment a new deployment finished building, it
    // silently took over every open tab mid-session — including someone
    // mid-checkout. If that deployment had a broken booking/payment flow,
    // users were yanked onto it with no warning. Disabling this means a
    // waiting worker no longer force-activates during a live session; it
    // takes over the next time the app is opened fresh instead.
    skipWaiting: false,
    runtimeCaching,
    // Push handlers cannot live in public/sw.js — next-pwa regenerates that
    // file on every build. next-pwa compiles worker/index.js separately and
    // importScripts it into the generated worker.
    customWorkerDir: 'worker',
    // public/thanks/ holds certificate PDFs and images for one person each;
    // precaching them would make every visitor download them in the background.
    publicExcludes: ['!noprecache/**/*', '!thanks/**/*'],
    // No signal: show our own page (src/app/offline) instead of the browser's
    // error page — in the Android app that would look like the app is broken.
    fallbacks: { document: '/offline' },
  });
} catch {
  withPWA = (config) => config;
}

const nextConfig = {
  reactStrictMode: true,
  // Traces the actual dependency graph into .next/standalone instead of
  // shipping the whole node_modules in the runtime Docker image — see
  // frontend/Dockerfile runner stage.
  output: 'standalone',
  // Café photos go through /_next/image (see src/lib/imageUrl.ts): resized
  // per screen, WebP/AVIF, browser-cached. Only these hosts may be fetched,
  // so the optimizer can't be used as an open image proxy.
  images: {
    // WebP only. AVIF was a few KB smaller but took 9 s to convert the six
    // photos of a café page on our 2-CPU box (WebP: 1 s), and every deploy
    // starts with an empty cache, so real visitors kept paying that.
    formats: ['image/webp'],
    // Only our own buckets (+ Unsplash for lead listings). A wildcard let
    // anyone make our server fetch and convert images from any S3 bucket.
    // Keep in sync with OPTIMIZABLE in src/lib/imageUrl.ts.
    remotePatterns: [
      { protocol: 'https', hostname: 'khelo-cafe-photos-prod.s3.ap-south-1.amazonaws.com' },
      { protocol: 'https', hostname: 'khelo-cafe-photos-dev.s3.ap-south-1.amazonaws.com' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
    ],
    // Uploaded photos get a fresh random key, so a URL's bytes never change:
    // cache optimized copies for 30 days.
    minimumCacheTTL: 2592000,
  },
  // Private screens say "do not index" in the response itself, so they stay out of search even if a
  // crawler ignores robots.txt, or robots.txt changes. (robots.txt only asks crawlers not to fetch;
  // this header is what tells them not to list a page they did fetch.) Login still protects the data.
  async headers() {
    const privatePaths = [
      '/admin', '/owner', '/profile', '/notifications', '/achievements', '/bookings',
      '/login', '/register', '/forgot-password', '/reset-password', '/accept-invitation', '/debug',
    ];
    return privatePaths.flatMap((p) =>
      [p, `${p}/:path*`].map((source) => ({
        source,
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }],
      })),
    );
  },
  async redirects() {
    // Old city names keep working: /cafes/bangalore -> /cafes/bengaluru (same table as src/lib/cityMatch.ts).
    const CITY_ALIASES = {
      bangalore: 'bengaluru', bombay: 'mumbai', gurgaon: 'gurugram', madras: 'chennai', calcutta: 'kolkata', poona: 'pune', mysore: 'mysuru',
      mangalore: 'mangaluru', vizag: 'visakhapatnam', hubli: 'hubballi', belgaum: 'belagavi', trivandrum: 'thiruvananthapuram', cochin: 'kochi',
      baroda: 'vadodara', allahabad: 'prayagraj', pondicherry: 'puducherry', trichy: 'tiruchirappalli',
    };
    const cityRedirects = Object.entries(CITY_ALIASES).map(([from, to]) => ({ source: `/cafes/${from}`, destination: `/cafes/${to}`, permanent: true }));
    // The page was called Rewards before it became Achievements.
    // Landing pages that merged into one. Here, not in the page: a page that redirects while it is already
    // streaming answers 200 "Not found" to Google instead of a real 308.
    const MERGED_PAGES = {
      cs2: 'counter-strike-2', 'cs-2': 'counter-strike-2', gta5: 'gta-5', 'gta-v': 'gta-5', 'gta-v-online': 'gta-5',
      'ea-sports-fc-24': 'fifa', 'ea-sports-fc-25': 'fifa', 'ea-fc-24': 'fifa', 'ea-fc-25': 'fifa',
      'chanda-nagar': 'chandanagar', kphb: 'kphb-colony',
    };
    const mergedRedirects = Object.entries(MERGED_PAGES).map(([from, to]) => ({ source: `/cafes/:city/${from}`, destination: `/cafes/:city/${to}`, permanent: true }));
    return [
      ...cityRedirects,
      ...mergedRedirects,
      { source: '/cafes/:city/gta-6', destination: '/gta6/:city', permanent: true },
      { source: '/cafes/:city/near-:area', destination: '/cafes/:city/:area', permanent: true },
      // Listed as Booking soon first, then went live as its own listing.
      { source: '/cafe/sage-mode-the-gaming-arena-hyderabad', destination: '/cafe/sage-mode-the-gaming-arena-hyderabad-2', permanent: true },
      { source: '/rewards', destination: '/achievements', permanent: true },
      // The challenge link used to say 3v3; it is a 5v5 now. Old shared links keep working.
      { source: '/challenge/valorant-3v3-xqz/:path*', destination: '/challenge/valorant-5v5-xqz/:path*', permanent: true },
      { source: '/challenge/valorant-3v3-xqz', destination: '/challenge/valorant-5v5-xqz', permanent: true },
      // The Valorant 5v5 is over: its sign-up, invite and waiting pages all land on the Champions page.
      // The bracket, the /win/ result links, rules, and each player's own pages keep working.
      { source: '/challenge/valorant-5v5-xqz', destination: '/valorant', permanent: false },
      { source: '/challenge/valorant-5v5-xqz/invite/:code', destination: '/valorant', permanent: false },
      { source: '/challenge/valorant-5v5-xqz/next', destination: '/valorant', permanent: false },
      { source: '/challenge/valorant-5v5-xqz/coming', destination: '/valorant', permanent: false },
      { source: '/challenge/valorant-5v5-xqz/join', destination: '/valorant', permanent: false },
      // The Valorant brief links /challenges/<slug>; the pages live at /challenge/<slug>.
      // Paths with a dot are files in public/challenges/ (photos, video): never redirected.
      { source: '/challenges/:path([^.]*)', destination: '/challenge/:path', permanent: false },
      // Search-friendly names for the two GTA 6 questions people ask most; the real pages keep one URL each.
      // "PS5" is how people say it; the page for PlayStation cafés lives at /playstation.
      { source: '/cafes/:city/ps5', destination: '/cafes/:city/playstation', permanent: true },
      // Areas used to be filed as "near-tolichowki"; one page per place now lives at "tolichowki" (a real 308, not a page-level refresh).
      { source: '/cafes/:city/near-:area', destination: '/cafes/:city/:area', permanent: true },
      { source: '/play-gta-6-in-hyderabad', destination: '/gta6/hyderabad', permanent: true },
      { source: '/play-gta-6-without-ps5', destination: '/gta6/without-ps5', permanent: true },
    ];
  },
  async rewrites() {
    // Thank-you pages for interns are plain HTML in public/thanks/ (built by marketing/certificates/).
    return [
      { source: '/thanks/maleeha', destination: '/thanks/maleeha.html' },
      { source: '/thanks/ashwith', destination: '/thanks/ashwith.html' },
    ];
  },
  // The frontend is its own app: without this, Next 15 looks up the folder tree
  // for a lockfile and can pick the repo root, which moves server.js inside
  // .next/standalone and breaks the Dockerfile's `node server.js`.
  outputFileTracingRoot: __dirname,
  experimental: {
    optimizePackageImports: ['lucide-react', 'framer-motion', '@tanstack/react-query'],
    // Next 14 reused a page fetched in the last 30 s when you tapped back to
    // it; Next 15 refetches every time (dynamic: 0). Keep the old behaviour so
    // moving between tabs stays instant.
    staleTimes: { dynamic: 30 },
  },
};

const sentryWebpackPluginOptions = {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,
  tunnelRoute: '/monitoring',
  silent: !process.env.CI,
};

module.exports = process.env.NODE_ENV === 'production'
  ? withSentryConfig(withPWA(nextConfig), sentryWebpackPluginOptions)
  : withPWA(nextConfig);
