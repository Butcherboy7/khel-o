# Node 22 LTS: Next 15 and sharp 0.35 need >= 20.9 (Node 18 is end-of-life).
FROM node:22-alpine AS base

WORKDIR /app

# Install dependencies only when needed
FROM base AS deps
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json* ./
# npm's download cache persists across builds (BuildKit cache mount).
RUN --mount=type=cache,target=/root/.npm npm ci || npm install

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# P0-A3: API_URL / APP_URL / GOOGLE_CLIENT_ID / RAZORPAY_KEY_ID /
# GOOGLE_MAPS_API_KEY / ENABLE_SANDBOX_MOCK_PAYMENTS are no longer passed as
# build ARGs — baking them here meant the value was frozen into this image
# (visible in `docker history`, and requiring a rebuild to rotate). They're
# now read at request time from the container's real runtime env by
# GET /api/runtime-env and injected into the browser as window.__ENV__ — see
# src/lib/runtimeEnv.ts and docs/audit/frontend-env-audit.md.
#
# NEXT_PUBLIC_SENTRY_DSN is one exception, still build-time: Sentry's
# client bootstrap (instrumentation-client.ts) runs before our injected
# runtime-env script can reliably execute, and a DSN is meant to be public
# (it only allows submitting events, not reading data) — see the audit doc.
#
# NEXT_PUBLIC_APP_URL is the other exception: sitemap.ts and robots.ts are
# statically generated at build time (no native fetch() call for Next to key
# dynamic rendering off), so getPublicEnv's runtime-env fallback never runs
# for them — whatever this is at `npm run build` time is permanently frozen
# into sitemap.xml/robots.txt. It rarely changes, so re-baking on rotation is
# an acceptable tradeoff for getting a correct canonical domain.
ARG NEXT_PUBLIC_SENTRY_DSN=
ENV NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN
ARG NEXT_PUBLIC_APP_URL=
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_TELEMETRY_DISABLED 1

# Google sometimes answers with font links that have no file ending, and next/font crashes on them
# ("Cannot read properties of null (reading '1')", 24 Dec 2026). They are woff2, so say so.
RUN sed -i "s/\.exec(googleFontFileUrl)\[1\]/.exec(googleFontFileUrl)?.[1] ?? 'woff2'/" node_modules/next/dist/compiled/@next/font/dist/google/loader.js

# Next's compiler cache persists too, so a rebuild only recompiles what changed.
# Node gives each connection only 250 ms. While webpack keeps the CPU busy that runs out, and downloading the fonts
# from Google fails the whole build (prod363 and qa512, 24 Dec 2026). Ten seconds, for the build only.
RUN --mount=type=cache,target=/app/.next/cache NODE_OPTIONS="--network-family-autoselection-attempt-timeout=10000" npm run build

# Production image — standalone output means only the traced dependency
# subset is copied in, not the full node_modules (was ~1.9GB, this is a
# fraction of that).
FROM base AS runner
WORKDIR /app

ENV NODE_ENV production
ENV NEXT_TELEMETRY_DISABLED 1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Converted photos are cached here. Compose mounts a named volume on it so the
# cache outlives deploys; the folder must exist and belong to nextjs first, or
# Docker creates the mount root-owned and the cache silently never saves.
RUN mkdir -p .next/cache/images && chown -R nextjs:nodejs .next/cache

USER nextjs

EXPOSE 3000

ENV PORT 3000
ENV HOSTNAME "0.0.0.0"

CMD ["node", "server.js"]
