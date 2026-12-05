import type { NextConfig } from 'next'
import createNextIntlPlugin from 'next-intl/plugin'

import { STATIC_SECURITY_HEADERS } from './src/lib/security-headers'

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts')

/**
 * Clients that must find `<title>` and the meta tags inside `<head>`: all of them.
 *
 * Next streams a dynamic page's metadata into the body unless the user agent matches this
 * pattern, and for a match it holds the response until the metadata is in `<head>`. A search
 * engine honours `rel=canonical` and the robots directive only in `<head>`, so a crawler that
 * is not recognised would see a page with neither. The pattern used to be a list of crawler
 * names, which is a list to keep up to date and a difference between what a crawler and a
 * browser are sent. Measured on production on 2026-11-29, a browser loading the home page had
 * its title, canonical and robots tag in the body, also after scripts had run.
 *
 * Matching everything removes both problems: one document for every client. The cost is a
 * slightly later first byte on dynamic pages, the same one crawlers were already paying.
 */
const HTML_LIMITED_BOTS = /.*/

const nextConfig: NextConfig = {
  reactStrictMode: true,
  htmlLimitedBots: HTML_LIMITED_BOTS,
  poweredByHeader: false,
  experimental: { serverActions: { bodySizeLimit: '7mb' } },
  // `NEXT_OUTPUT=standalone npm run build` produces the self-contained bundle
  // the `web` container runs (`node .next/standalone/server.js` plus copies of
  // `.next/static` and `public/`). It is opt-in because `next start` refuses to
  // serve a standalone build, which local runs and the E2E suite rely on.
  ...(process.env.NEXT_OUTPUT === 'standalone' ? { output: 'standalone' as const } : {}),
  // The CSP and HSTS are per-request and live in `src/middleware.ts`; these are constant and
  // set here so they also cover `_next/static`, which the middleware matcher skips.
  async redirects() {
    // Reset mails sent before the link was corrected point at `/reset-password`, which never
    // existed (QA B-02). A link is valid for an hour, so this only has to outlive those; it is
    // kept because a wrong address in somebody's inbox costs nothing to honour.
    return [{ source: '/reset-password', destination: '/password/reset', permanent: false }]
  },
  async headers() {
    return [{ source: '/:path*', headers: [...STATIC_SECURITY_HEADERS] }]
  },
  typescript: {
    // `npm run typecheck` is the gate; `next build` must not pass on type errors either.
    ignoreBuildErrors: false,
  },
}

export default withNextIntl(nextConfig)
