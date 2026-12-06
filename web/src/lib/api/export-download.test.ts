import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GET as exportAudit } from '@/app/admin/audit/export/route'
import { GET as exportProfile } from '@/app/api/me/export/route'

const getCookies = vi.hoisted(() => vi.fn())

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: getCookies }) }))
vi.mock('./forward', () => ({ browserIdentity: async () => ({ 'User-Agent': 'test browser' }) }))

const fetchExport = vi.fn()

beforeEach(() => {
  fetchExport.mockReset()
  getCookies.mockReturnValue([])
  vi.stubGlobal('fetch', fetchExport)
  vi.stubEnv('RC_API_BASE_URL', 'http://127.0.0.1:8999')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('browser export routes', () => {
  it('streams the profile JSON with a private, non-cacheable download response', async () => {
    getCookies.mockReturnValue([{ name: 'sid', value: 'test-session' }])
    fetchExport.mockResolvedValueOnce(new Response('{"schema_version":2,"lesson_progress":[]}'))
    const result = await exportProfile()
    expect(result.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(result.headers.get('cache-control')).toBe('no-store')
    expect(result.headers.get('content-disposition')).toMatch(
      /^attachment; filename="robotics-curriculum-export-\d{4}-\d{2}-\d{2}\.json"$/,
    )
    expect(await result.json()).toEqual({ schema_version: 2, lesson_progress: [] })
    const [upstream, options] = fetchExport.mock.calls[0] ?? []
    expect(upstream).toBe('http://127.0.0.1:8999/api/v1/me/export')
    expect(options.cache).toBe('no-store')
    expect(options.headers.get('Cookie')).toBe('sid=test-session')
    expect(options.headers.get('User-Agent')).toBe('test browser')
  })

  it('allows only known audit filters and forwards the truncation indicator', async () => {
    fetchExport.mockResolvedValueOnce(
      new Response('at,action\n', { headers: { 'X-Truncated': 'true' } }),
    )
    const result = await exportAudit(
      new Request('http://web.test/admin/audit/export?action=admin.view&unexpected=1'),
    )
    expect(fetchExport.mock.calls[0]?.[0]).toBe(
      'http://127.0.0.1:8999/api/v1/admin/audit/export?action=admin.view',
    )
    expect(result.headers.get('x-truncated')).toBe('true')
    expect(result.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(await result.text()).toBe('at,action\n')
  })

  it('distinguishes an anonymous download from an expired session', async () => {
    fetchExport.mockResolvedValueOnce(new Response(null, { status: 401 }))
    expect((await exportProfile()).headers.get('location')).toBe('/login?next=%2Fprofile')
    getCookies.mockReturnValue([{ name: 'sid', value: 'expired' }])
    fetchExport.mockResolvedValueOnce(new Response(null, { status: 401 }))
    const audit = await exportAudit(new Request('http://web.test/admin/audit/export'))
    expect(audit.headers.get('location')).toBe('/session/expired?next=%2Fadmin%2Faudit')
  })

  it('does not convert an API permission error or connection failure into a download', async () => {
    fetchExport.mockResolvedValueOnce(new Response('{"status":403}', { status: 403 }))
    const forbidden = await exportProfile()
    expect(forbidden.status).toBe(403)
    expect(forbidden.headers.has('content-disposition')).toBe(false)
    expect(await forbidden.json()).toEqual({ status: 403 })
    fetchExport.mockRejectedValueOnce(new Error('connection failed'))
    const unavailable = await exportProfile()
    expect(unavailable.status).toBe(502)
    expect(await unavailable.json()).toMatchObject({ status: 502 })
  })
})
