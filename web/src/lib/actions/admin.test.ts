import { expect, it, vi } from 'vitest'

import { revokeUserTokens, updateUser } from './admin'
import { apiDelete, apiPatch } from '../api/client'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string, values?: { count: number }) =>
    values ? `${key}:${values.count}` : key,
}))
vi.mock('../api/client', () => ({ apiDelete: vi.fn(), apiPatch: vi.fn() }))

it('reports an explicit zero revocations but never invents a missing count', async () => {
  const form = new FormData()
  form.set('userId', '5')
  vi.mocked(apiDelete).mockResolvedValueOnce({ revoked: 0 }).mockResolvedValueOnce(undefined)

  await expect(revokeUserTokens({}, form)).resolves.toEqual({ message: 'tokensRevoked:0' })
  await expect(revokeUserTokens({}, form)).resolves.toEqual({ error: 'revokeTokensUnconfirmed' })
})

it('rejects an invalid account or field without applying a partial update', async () => {
  const form = new FormData()
  form.set('userId', 'not-an-id')
  form.set('role', 'author')
  await expect(updateUser({}, form)).resolves.toEqual({ error: 'invalidUserId' })

  form.set('userId', '5')
  form.set('status', 'unexpected')
  await expect(updateUser({}, form)).resolves.toEqual({ error: 'invalidUserChange' })
  expect(apiPatch).not.toHaveBeenCalled()
})
