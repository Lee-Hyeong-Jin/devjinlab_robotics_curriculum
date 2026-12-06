import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server'

import {
  LOCALE_COOKIE,
  LOCALE_PARAM,
  isLocale,
  resolveLocale,
  withoutDefaultLocalePin,
} from '@/i18n/locales'
import { forbiddenDocument } from '@/lib/forbidden-document'
import { CURRENT_PATH_HEADER } from '@/lib/request-context'
import {
  adminForbidden,
  contentTarget,
  contentVerdict,
  isDocumentRequest,
} from '@/lib/content-status'
import { pageViewRequest } from '@/lib/pageview'
import { contentSecurityPolicy, HSTS, STATIC_SECURITY_HEADERS } from '@/lib/security-headers'

/** Request header carrying the per-request CSP nonce to the root layout. */
export const NONCE_HEADER = 'x-nonce'

/**
 * Publishes the current path as a request header so a 401 from the API can send
 * the reader to `/login?next=<current path>` (frontend.md §1 "인증 처리"), and
 * sets the response security headers (`lib/security-headers.ts`).
 *
 * Route protection itself stays on the API: the frontend never decides access
 * (AC-WEB.4).
 */
export async function middleware(request: NextRequest, event: NextFetchEvent) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const headers = new Headers(request.headers)
  const { pathname, search } = request.nextUrl
  headers.set(CURRENT_PATH_HEADER, `${pathname}${search}`)
  headers.set(NONCE_HEADER, nonce)

  // HSTS only over HTTPS: a browser ignores it on plain HTTP, and local runs and the E2E
  // suite serve the app over HTTP on purpose.
  const https =
    request.headers.get('x-forwarded-proto') === 'https' || request.nextUrl.protocol === 'https:'
  const csp = contentSecurityPolicy({
    nonce,
    dev: process.env.NODE_ENV !== 'production',
    https,
  })
  headers.set('content-security-policy', csp)

  const response = await respond(request, headers)
  rememberPinnedLanguage(request, response)
  reportPageView(request, response, event)
  response.headers.set('Content-Security-Policy', csp)
  for (const { key, value } of STATIC_SECURITY_HEADERS) response.headers.set(key, value)
  if (https) response.headers.set('Strict-Transport-Security', HSTS)
  return response
}

/**
 * A reader who arrives at an address that pins a language (`/roadmap?lang=ko`, the form a search
 * result for the Korean page links to) has in effect chosen that language. Without this the
 * next link they follow has no `?lang=` and, with no stored choice, opens in English.
 *
 * Only when nothing is stored yet: an address never overrides a choice the reader made with the
 * switcher. The cookie is the switcher's own and carries nothing but the language code.
 */
function rememberPinnedLanguage(request: NextRequest, response: NextResponse): void {
  const pinned = request.nextUrl.searchParams.get(LOCALE_PARAM)
  if (!isLocale(pinned) || request.cookies.has(LOCALE_COOKIE)) return
  if (response.status >= 300 || !isDocumentRequest(request.method, request.headers)) return
  response.cookies.set(LOCALE_COOKIE, pinned, { path: '/', maxAge: 31_536_000, sameSite: 'lax' })
}

/**
 * Tell the API that a page was viewed (`lib/pageview.ts`, ADR 0017).
 *
 * Fire and forget: the response does not wait for it, and a failure is silent, because a visit
 * that is not counted is better than a page that is not served. Redirects and not-found answers
 * are not views.
 */
function reportPageView(request: NextRequest, response: NextResponse, event: NextFetchEvent): void {
  // Full page loads only. Navigations inside the app are often served from the router's cache
  // without a request, so the browser reports those itself (`<PageViewBeacon>`).
  if (
    response.status >= 300 ||
    request.method !== 'GET' ||
    !isDocumentRequest(request.method, request.headers)
  ) {
    return
  }
  const report = pageViewRequest(
    request.nextUrl.pathname,
    request.nextUrl.search,
    request.headers,
    request.cookies,
  )
  if (!report) return
  event.waitUntil(fetch(report.url, report.init).catch(() => undefined))
}

/** Missing content answers 404 and the `/lessons/{id}` shortcut 308 (`lib/content-status.ts`). */
async function respond(request: NextRequest, headers: Headers): Promise<NextResponse> {
  // The retired address of the English page (`?lang=en`) moves permanently to the address that
  // is canonical now. Page loads only: a form post or a data request is left alone.
  if (isDocumentRequest(request.method, request.headers)) {
    const target = withoutDefaultLocalePin(request.nextUrl.pathname, request.nextUrl.search)
    if (target !== null) return NextResponse.redirect(new URL(target, request.nextUrl), 308)
  }
  const target = contentTarget(request.nextUrl.pathname)
  if (target && isDocumentRequest(request.method, request.headers)) {
    const verdict = await contentVerdict(target, request.headers.get('cookie'))
    if (verdict.status === 'moved') {
      const url = request.nextUrl.clone()
      url.pathname = verdict.location
      return NextResponse.redirect(url, 308)
    }
    if (verdict.status === 'missing') {
      // A path no route matches renders the app's not-found page with a 404 status line.
      const url = request.nextUrl.clone()
      url.pathname = '/_missing'
      return NextResponse.rewrite(url, { request: { headers }, status: 404 })
    }
  }
  if (
    isDocumentRequest(request.method, request.headers) &&
    (await adminForbidden(request.nextUrl.pathname, request.headers.get('cookie')))
  ) {
    const locale = resolveLocale(
      request.cookies.get(LOCALE_COOKIE)?.value,
      request.nextUrl.searchParams.get(LOCALE_PARAM),
    )
    // Return the HTTP status directly. A page rewrite can discard it once streaming starts.
    return new NextResponse(request.method === 'HEAD' ? null : forbiddenDocument(locale), {
      status: 403,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
  return NextResponse.next({ request: { headers } })
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
