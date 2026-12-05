import { cookies } from 'next/headers'

import { apiBaseUrl, apiTimeoutMs } from '@/lib/api/config'
import { DISCUSSION_IMAGE_ID } from '@/lib/discussion'

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!DISCUSSION_IMAGE_ID.test(id)) return new Response(null, { status: 404 })
  const cookie = (await cookies()).toString()
  let upstream: Response
  try {
    upstream = await fetch(`${apiBaseUrl()}/api/v1/discussion/images/${id}`, {
      headers: cookie ? { Cookie: cookie } : {},
      cache: 'no-store',
      signal: AbortSignal.timeout(apiTimeoutMs()),
    })
  } catch {
    return new Response(null, { status: 502 })
  }
  const contentType = upstream.headers.get('content-type') ?? ''
  if (!upstream.ok || !IMAGE_TYPES.has(contentType)) return new Response(null, { status: 404 })
  return new Response(upstream.body, {
    headers: {
      'Content-Type': contentType,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  })
}
