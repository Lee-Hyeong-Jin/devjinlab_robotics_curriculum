import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getLessonNames } from './queries'

const { apiGet } = vi.hoisted(() => ({ apiGet: vi.fn() }))

vi.mock('server-only', () => ({}))
vi.mock('./client', () => ({ apiGet }))

beforeEach(() => {
  apiGet.mockReset()
})

describe('lesson labels', () => {
  it('uses one catalogue request and returns just the requested, known IDs', async () => {
    apiGet.mockResolvedValue({
      rotation: { title: '회전', module_id: 'math' },
      unrelated: { title: 'Other', module_id: 'other' },
    })
    await expect(getLessonNames(['rotation', 'missing', 'rotation'])).resolves.toEqual({
      rotation: { title: '회전', moduleId: 'math' },
    })
    expect(apiGet).toHaveBeenCalledTimes(1)
    expect(apiGet).toHaveBeenCalledWith(
      '/api/v1/content/lesson-names',
      expect.objectContaining({ cache: 'content', redirectOnUnauthorized: false }),
    )
  })

  it('skips empty lookups and lets the caller fall back if the catalogue is unavailable', async () => {
    await expect(getLessonNames([])).resolves.toEqual({})
    expect(apiGet).not.toHaveBeenCalled()
    apiGet.mockRejectedValue(new Error('unavailable'))
    await expect(getLessonNames(['rotation'])).resolves.toEqual({})
  })
})
