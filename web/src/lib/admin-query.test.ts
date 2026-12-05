import { expect, it } from 'vitest'

import { dayToInstant, positiveInt, validCursor } from './admin-query'

it('rejects impossible dates for both ends of the audit range', () => {
  expect(dayToInstant('2026-02-30', false, 'Asia/Seoul')).toBeUndefined()
  expect(dayToInstant('2026-02-30', true, 'Asia/Seoul')).toBeUndefined()
})

it('keeps a valid inclusive audit end date in the service time zone', () => {
  expect(dayToInstant('2028-02-29', false, 'Asia/Seoul')).toBe('2028-02-28T15:00:00.000Z')
  expect(dayToInstant('2028-02-29', true, 'Asia/Seoul')).toBe('2028-02-29T15:00:00.000Z')
})

it('checks database cursor bounds without rounding IDs', () => {
  expect(validCursor(undefined)).toBe(true)
  expect(validCursor('00012')).toBe(true)
  expect(validCursor('9223372036854775807')).toBe(true)
  expect(validCursor('9223372036854775808')).toBe(false)
  expect(validCursor('²')).toBe(false)
})

it('accepts account IDs up to the database integer limit', () => {
  expect(positiveInt('2147483647')).toBe(2147483647)
  expect(positiveInt('2147483648')).toBeUndefined()
  expect(positiveInt('0')).toBeUndefined()
})
