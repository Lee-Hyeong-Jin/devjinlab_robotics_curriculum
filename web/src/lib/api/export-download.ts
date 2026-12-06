import 'server-only'

import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

import { loginUrl, sessionExpiredUrl } from '../next-path'
import { redirectToPath } from '../redirect-response'
import { apiBaseUrl, apiTimeoutMs } from './config'
import { browserIdentity } from './forward'

const EXPORTS = {
  profile: {
    path: '/api/v1/me/export',
    returnPath: '/profile',
    mime: 'application/json',
    filename: 'robotics-curriculum-export',
    extension: 'json',
  },
  audit: {
    path: '/api/v1/admin/audit/export',
    returnPath: '/admin/audit',
    mime: 'text/csv',
    filename: 'audit-log',
    extension: 'csv',
  },
} as const

/** Stream the API response without caching it or buffering the download in the web tier. */
export async function exportDownload(
  kind: keyof typeof EXPORTS,
  query?: URLSearchParams,
): Promise<Response> {
  const config = EXPORTS[kind]
  const all = (await cookies()).getAll()
  const headers = new Headers({ Accept: config.mime, ...(await browserIdentity()) })
  if (all.length > 0) {
    headers.set('Cookie', all.map((cookie) => `${cookie.name}=${cookie.value}`).join('; '))
  }

  const suffix = query?.size ? `?${query.toString()}` : ''
  let upstream: Response
  try {
    upstream = await fetch(`${apiBaseUrl()}${config.path}${suffix}`, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(apiTimeoutMs()),
    })
  } catch {
    return NextResponse.json(
      { title: 'Bad Gateway', status: 502, detail: 'The API could not be reached.' },
      { status: 502, headers: { 'content-type': 'application/problem+json' } },
    )
  }

  if (upstream.status === 401) {
    const stale = all.some((cookie) => cookie.name === 'sid')
    return redirectToPath(
      stale ? sessionExpiredUrl(config.returnPath) : loginUrl(config.returnPath),
    )
  }
  if (!upstream.ok) {
    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: {
        'content-type': upstream.headers.get('content-type') ?? 'application/problem+json',
      },
    })
  }

  const stamp = new Date().toISOString().slice(0, 10)
  const downloadHeaders = new Headers({
    'content-type': `${config.mime}; charset=utf-8`,
    'content-disposition': `attachment; filename="${config.filename}-${stamp}.${config.extension}"`,
    'cache-control': 'no-store',
  })
  if (kind === 'audit') {
    downloadHeaders.set('x-truncated', upstream.headers.get('x-truncated') ?? 'false')
  }
  return new NextResponse(upstream.body, { status: 200, headers: downloadHeaders })
}
