import { exportDownload } from '@/lib/api/export-download'

/** The filters the audit API accepts; anything else is dropped. */
const FILTERS = ['action', 'actor_user_id', 'target_type', 'target_id', 'since', 'until'] as const

export function GET(request: Request): Promise<Response> {
  const incoming = new URL(request.url).searchParams
  const query = new URLSearchParams()
  for (const name of FILTERS) {
    const value = incoming.get(name)
    if (value) query.set(name, value)
  }
  return exportDownload('audit', query)
}
