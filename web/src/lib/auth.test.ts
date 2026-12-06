import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from './api/errors'
import { getMe, requireUser } from './auth'

const mocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiGetOrNull: vi.fn(),
  hasSession: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`)
  }),
}))

vi.mock('server-only', () => ({}))
vi.mock('./api/client', () => ({ apiGet: mocks.apiGet, apiGetOrNull: mocks.apiGetOrNull }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => (mocks.hasSession() ? { value: 'test-session' } : undefined),
    has: mocks.hasSession,
  }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.hasSession.mockReturnValue(true)
})

describe('session lookup failure', () => {
  it('keeps navigation available while sending protected pages to their error boundary', async () => {
    const unavailable = new ApiError(503, 'unavailable')
    mocks.apiGetOrNull.mockRejectedValueOnce(unavailable)
    mocks.apiGet.mockRejectedValueOnce(unavailable)
    await expect(getMe()).resolves.toBeNull()
    await expect(requireUser('/profile')).rejects.toBe(unavailable)
    expect(mocks.redirect).not.toHaveBeenCalled()
  })

  it('redirects through session cleanup only after the API returns 401', async () => {
    mocks.apiGet.mockRejectedValueOnce(new ApiError(401, 'expired'))
    await expect(requireUser('/profile')).rejects.toThrow(
      'redirect:/session/expired?next=%2Fprofile',
    )
  })

  it('sends readers without a session directly to login', async () => {
    mocks.hasSession.mockReturnValue(false)
    await expect(requireUser('/profile')).rejects.toThrow('redirect:/login?next=%2Fprofile')
    expect(mocks.apiGet).not.toHaveBeenCalled()
  })
})
