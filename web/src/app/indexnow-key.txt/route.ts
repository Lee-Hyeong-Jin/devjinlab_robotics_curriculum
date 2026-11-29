import { indexNowKey } from '@/lib/seo'

export const dynamic = 'force-dynamic'

/**
 * The IndexNow key file (ADR 0021): proof to the search engines that the party announcing
 * changed addresses controls this site. It answers 404 until `RC_INDEXNOW_KEY` is set.
 */
export function GET(): Response {
  const key = indexNowKey()
  if (key === null) return new Response('Not found\n', { status: 404 })
  return new Response(key, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}
