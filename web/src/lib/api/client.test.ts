import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`)
})
const cookieJar: Array<{ name: string; value: string }> = []
const requestHeaders = new Map<string, string>()

let locale = 'ko'

vi.mock('next/navigation', () => ({ redirect }))
vi.mock('next-intl/server', () => ({ getLocale: async () => locale }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => cookieJar,
    get: (name: string) => cookieJar.find((cookie) => cookie.name === name),
  }),
  headers: async () => ({ get: (name: string) => requestHeaders.get(name) ?? null }),
}))

import { CURRENT_PATH_HEADER } from '../request-context'
import type { ApiError as ApiErrorClass } from './errors'

const { CSRF_HEADER, apiGet, apiGetOrNull, apiPost } = await import('./client')
const { ApiError, ApiUnreachableError } = await import('./errors')

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req-1' },
    ...init,
  })
}

const progressStatus = { lessons: [], open_session: null }
const newSession = {
  id: 1,
  lesson_id: 'l1',
  started_at: '2026-11-11T09:00:00Z',
  ended_at: null,
  note: null,
  source: 'timer',
  seconds: 0,
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  locale = 'ko'
  cookieJar.length = 0
  requestHeaders.clear()
  redirect.mockClear()
  process.env.RC_API_BASE_URL = 'http://api.test'
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.RC_API_BASE_URL
})

describe('apiGet', () => {
  it('calls the configured base URL and returns the parsed body', async () => {
    fetchMock.mockResolvedValue(jsonResponse(progressStatus))
    await expect(apiGet('/api/v1/progress/status')).resolves.toEqual(progressStatus)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://api.test/api/v1/progress/status?lang=ko')
  })

  it('forwards the request cookies so the API sees the session', async () => {
    cookieJar.push({ name: 'sid', value: 'abc' }, { name: 'csrf_token', value: 'tok' })
    fetchMock.mockResolvedValue(jsonResponse(progressStatus))
    await apiGet('/api/v1/progress/status')
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect((init.headers as Headers).get('Cookie')).toBe('sid=abc; csrf_token=tok')
  })

  it("asks the API for the reader's language in the URL and the header (FR-9)", async () => {
    locale = 'en'
    fetchMock.mockResolvedValue(jsonResponse(progressStatus))
    await apiGet('/api/v1/progress/status')

    // In the URL as well as the header: Next caches content responses by URL, so a
    // header-only language would let one reader's language leak into another's cache.
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://api.test/api/v1/progress/status?lang=en')
    const sent = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(new Headers(sent.headers).get('Accept-Language')).toBe('en')
  })

  it('appends query parameters and drops empty ones', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]))
    await apiGet('/api/v1/resources', { query: { module_id: 'm1', lesson_id: undefined } })
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://api.test/api/v1/resources?module_id=m1&lang=ko',
    )
  })

  it('does not cache progress data and revalidates content', async () => {
    fetchMock.mockResolvedValue(jsonResponse(progressStatus))
    await apiGet('/api/v1/progress/status')
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).cache).toBe('no-store')

    fetchMock.mockResolvedValue(jsonResponse([]))
    await apiGet('/api/v1/resources', { cache: 'content', tags: ['content'] })
    const init = fetchMock.mock.calls[1]?.[1] as RequestInit & { next?: { revalidate?: number } }
    expect(init.next?.revalidate).toBeGreaterThan(0)
    expect(init.cache).toBeUndefined()
  })

  it('throws an ApiError carrying the RFC 9457 problem body', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ title: 'Not Found', detail: '레슨이 없습니다', status: 404 }), {
        status: 404,
        headers: { 'content-type': 'application/problem+json', 'x-request-id': 'req-9' },
      }),
    )
    const error = await apiGet('/api/v1/progress/status').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiErrorClass).status).toBe(404)
    expect((error as ApiErrorClass).detail).toBe('레슨이 없습니다')
    expect((error as ApiErrorClass).requestId).toBe('req-9')
  })

  it('redirects to /login with the current path on 401', async () => {
    requestHeaders.set(CURRENT_PATH_HEADER, '/modules/m1/lesson-1')
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))
    await expect(apiGet('/api/v1/progress/status')).rejects.toThrow('NEXT_REDIRECT')
    expect(redirect).toHaveBeenCalledWith('/login?next=%2Fmodules%2Fm1%2Flesson-1')
  })

  it('can opt out of the 401 redirect', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))
    await expect(
      apiGet('/api/v1/progress/status', { redirectOnUnauthorized: false }),
    ).rejects.toBeInstanceOf(ApiError)
    expect(redirect).not.toHaveBeenCalled()
  })

  it('wraps a connection failure as ApiUnreachableError', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))
    await expect(apiGet('/api/v1/progress/status')).rejects.toBeInstanceOf(ApiUnreachableError)
  })
})

describe('apiGetOrNull', () => {
  it('returns null for an endpoint that is not implemented yet', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }))
    await expect(apiGetOrNull('/api/v1/progress/next')).resolves.toBeNull()

    fetchMock.mockResolvedValue(new Response(null, { status: 501 }))
    await expect(apiGetOrNull('/api/v1/progress/next')).resolves.toBeNull()
  })

  it('returns null when the API cannot be reached', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))
    await expect(apiGetOrNull('/api/v1/progress/status')).resolves.toBeNull()
  })

  it('still throws for a server error', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }))
    await expect(apiGetOrNull('/api/v1/progress/status')).rejects.toBeInstanceOf(ApiError)
  })
})

describe('apiPost', () => {
  it('double-submits the CSRF cookie and sends JSON', async () => {
    cookieJar.push({ name: 'csrf_token', value: 'tok-123' })
    fetchMock.mockResolvedValue(jsonResponse(newSession, { status: 201 }))
    await apiPost('/api/v1/progress/start', { lesson_id: 'l1' })
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    const headers = init.headers as Headers
    expect(init.method).toBe('POST')
    expect(headers.get(CSRF_HEADER)).toBe('tok-123')
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(init.body).toBe('{"lesson_id":"l1"}')
  })

  it('omits the CSRF header when there is no cookie yet', async () => {
    fetchMock.mockResolvedValue(jsonResponse(newSession, { status: 201 }))
    await apiPost('/api/v1/progress/start', {})
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).toBeDefined()
    expect(
      ((fetchMock.mock.calls[0]?.[1] as RequestInit).headers as Headers).get(CSRF_HEADER),
    ).toBeNull()
  })

  it('returns undefined for a 204', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(apiPost('/api/v1/auth/logout')).resolves.toBeUndefined()
  })
})

describe('successful response validation', () => {
  it.each(['broken json', '{"rotation":{"title":123}}', ''])(
    'surfaces an invalid success as 502 even through the optional reader (%j)',
    async (body) => {
      fetchMock.mockResolvedValue(new Response(body, { headers: { 'x-request-id': 'test-id' } }))
      await expect(apiGetOrNull('/api/v1/content/lesson-names')).rejects.toMatchObject({
        status: 502,
        requestId: 'test-id',
        message: 'The API returned an invalid response',
      })
    },
  )

  it('preserves successful empty 202 actions', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 202 }))
    await expect(apiPost('/api/v1/auth/password/forgot')).resolves.toBeUndefined()
  })
})
