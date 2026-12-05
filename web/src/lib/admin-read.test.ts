import { describe, expect, it } from 'vitest'

import { readAdminSection } from './admin-read'
import { ApiError, ApiUnreachableError } from './api/errors'

describe('admin section results', () => {
  it('preserves empty successful results independently of a failed section', async () => {
    const [available, failed] = await Promise.all([
      readAdminSection(Promise.resolve({ items: [] })),
      readAdminSection(Promise.reject(new ApiError(503, 'Unavailable')), true),
    ])

    expect(available).toEqual({ status: 'ready', data: { items: [] } })
    expect(failed).toEqual({ status: 'failed', data: null })
  })

  it('distinguishes a disabled optional endpoint from an unreachable API', async () => {
    const notFound = new ApiError(404, 'Disabled')
    await expect(readAdminSection(Promise.reject(notFound), true)).resolves.toMatchObject({
      status: 'disabled',
    })
    await expect(readAdminSection(Promise.reject(notFound))).rejects.toBe(notFound)
    const unreachable = new ApiUnreachableError('http://example.test', new Error('timeout'))
    await expect(readAdminSection(Promise.reject(unreachable), true)).resolves.toMatchObject({
      status: 'failed',
    })
  })

  it('preserves authorization errors, redirects and bad requests', async () => {
    for (const error of [
      new ApiError(403, 'Forbidden'),
      new ApiError(422, 'Bad input'),
      new Error('redirect'),
    ]) {
      await expect(readAdminSection(Promise.reject(error), true)).rejects.toBe(error)
    }
  })
})
