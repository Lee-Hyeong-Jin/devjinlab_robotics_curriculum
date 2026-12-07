import type { Metadata, Viewport } from 'next'
import { headers } from 'next/headers'
import { NextIntlClientProvider } from 'next-intl'
import { getLocale, getMessages, getTranslations } from 'next-intl/server'
import { Suspense } from 'react'

import { CodeToolLabelsProvider } from '@/components/CodeBlock'
import { Flash } from '@/components/Flash'
import { PageViewBeacon } from '@/components/PageViewBeacon'
import { SiteFooter } from '@/components/SiteFooter'
import { SkipLink } from '@/components/SkipLink'
import { TopNav } from '@/components/TopNav'
import { siteUrl } from '@/lib/api/config'
import { siteVerification } from '@/lib/seo'
import { THEME_INIT_SCRIPT } from '@/lib/theme'
import { NONCE_HEADER } from '@/middleware'

// The math font (see `math` in globals.css). Its @font-face is fetched only by a page that
// actually renders a formula.
import '@fontsource/stix-two-math/400.css'

import './globals.css'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('app')
  return {
    // Canonical and OpenGraph URLs resolve against this; without it Next emits relative
    // ones, which a crawler cannot use.
    metadataBase: new URL(siteUrl()),
    title: { default: t('title'), template: `%s · ${t('shortTitle')}` },
    description: t('description'),
    // noindex is the default for the whole app; a published page asks out of it through
    // `pageSeo` (ADR 0016). A page indexed by accident cannot be un-indexed by a later fix.
    robots: { index: false, follow: false },
    applicationName: t('title'),
    // Search Console / Naver Search Advisor ownership tokens, when the deployment sets them.
    verification: siteVerification(),
    // Home-screen name and colours; the icons come from `app/icon.svg` and its siblings.
    manifest: '/manifest.webmanifest',
  }
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: 'white' },
    { media: '(prefers-color-scheme: dark)', color: 'black' },
  ],
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [locale, messages, t, tCode, requestHeaders] = await Promise.all([
    getLocale(),
    getMessages(),
    getTranslations('app'),
    getTranslations('code'),
    headers(),
  ])
  // Minted per request by `middleware.ts` and named in the CSP; without it this script is
  // blocked and dark readers get a flash of light.
  const nonce = requestHeaders.get(NONCE_HEADER) ?? undefined

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* Apply the stored theme before first paint so dark readers see no flash. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="bg-ui-background text-ui-foreground flex min-h-dvh flex-col">
        <NextIntlClientProvider locale={locale} messages={messages}>
          <SkipLink label={t('skipToContent')} />
          <TopNav />
          <main id="main" className="site-frame site-main flex-1">
            <CodeToolLabelsProvider
              labels={{
                copy: tCode('copy'),
                copied: tCode('copied'),
                download: tCode('download'),
              }}
            >
              {children}
            </CodeToolLabelsProvider>
          </main>
          <SiteFooter />
          {/* `useSearchParams` needs a boundary, or it would make every page wait for it. */}
          <Suspense fallback={null}>
            <PageViewBeacon />
            <Flash />
          </Suspense>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
