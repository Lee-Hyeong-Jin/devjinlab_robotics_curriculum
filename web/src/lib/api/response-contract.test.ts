import { describe, expect, it } from 'vitest'

import { matchesResponse } from './response-contract'
import contract from './responses.generated.json'

describe('OpenAPI response contracts', () => {
  it('resolves every declared JSON or empty response, including parameterized routes', () => {
    for (const [key, schema] of Object.entries(contract.responses)) {
      const [method = '', path = '', status] = key.split(' ')
      expect(() =>
        matchesResponse(method, path.replaceAll(/\{[^}]+\}/g, '123'), Number(status), {}),
      ).not.toThrow()
      if (schema === null) {
        expect(matchesResponse(method, path, Number(status), undefined)).toBe(true)
      }
    }
  })

  it('validates nested records and rejects malformed or missing success payloads', () => {
    const path = '/api/v1/content/lesson-names'
    expect(matchesResponse('GET', path, 200, { a: { title: '회전', module_id: 'm1' } })).toBe(true)
    expect(matchesResponse('GET', path, 200, { a: { title: '회전' } })).toBe(false)
    expect(matchesResponse('GET', path, 200, { a: { title: '회전', module_id: 7 } })).toBe(false)
    expect(matchesResponse('GET', path, 200, undefined)).toBe(false)
    expect(
      matchesResponse('GET', path, 200, { a: { title: '회전', module_id: 'm1', future: true } }),
    ).toBe(true)
  })

  it('accepts documented empty writes and resolves dynamic paths by method and status', () => {
    expect(matchesResponse('POST', '/api/v1/auth/password/forgot', 202, undefined)).toBe(true)
    expect(matchesResponse('DELETE', '/api/v1/me/sessions/123', 204, undefined)).toBe(true)
    expect(matchesResponse('DELETE', '/api/v1/me/sessions/123', 204, {})).toBe(false)
    expect(matchesResponse('DELETE', '/api/v1/me/sessions/123', 200, undefined)).toBe(false)
    expect(matchesResponse('GET', '/api/v1/me/sessions/123', 204, undefined)).toBe(false)
  })
})
