/** Query-string helpers for the admin lists, whose filters live in the URL. */

import { serviceTimeZone, zonedDayStart } from './timezone'

/** The first value of a search parameter, trimmed; `undefined` when absent or empty. */
export function param(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value
  const trimmed = first?.trim()
  return trimmed ? trimmed : undefined
}

/** `value` if it is one of `allowed`, otherwise `undefined` (an unknown filter is no filter). */
export function oneOf<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
): T | undefined {
  return allowed.includes(value as T) ? (value as T) : undefined
}

/** A positive integer id from the URL, or `undefined`. */
export function positiveInt(value: string | undefined): number | undefined {
  if (!value || !/^[0-9]+$/.test(value)) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 2147483647 ? parsed : undefined
}

/** Match the API's non-negative, signed 64-bit database cursor. */
export function validCursor(value: string | undefined): boolean {
  if (value === undefined) return true
  const digits = value.replace(/^0+/, '') || '0'
  return /^[0-9]+$/.test(value) && digits.length <= 19 && BigInt(digits) <= 9223372036854775807n
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * A `YYYY-MM-DD` day from a date input as the instant the API filters on: midnight at the start
 * of that day in the service's time zone (KST by default), not in UTC. Somebody who picks
 * "22 Nov" means the 22nd where they are.
 *
 * `endOfDay` returns the start of the *next* day, because the API's `until` is exclusive and a
 * reader who picks "to 22 Nov" expects that day to be included.
 */
export function dayToInstant(
  value: string | undefined,
  endOfDay = false,
  timeZone: string = serviceTimeZone(),
): string | undefined {
  if (!value || !DAY.test(value)) return undefined
  const date = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return undefined
  }
  if (endOfDay) date.setUTCDate(date.getUTCDate() + 1)
  return zonedDayStart(date.toISOString().slice(0, 10), timeZone)?.toISOString()
}

/** `path?a=1&b=2` from the defined entries of `query`, in the order given. */
export function withQuery(path: string, query: Record<string, string | undefined>): string {
  const search = new URLSearchParams()
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') search.set(name, value)
  }
  const text = search.toString()
  return text ? `${path}?${text}` : path
}

/** Only these query parameters can be carried from an account list to its detail page. */
const USER_LIST_PARAMS = ['q', 'role', 'status', 'verified', 'cursor'] as const

export function usersListQuery(query: Record<string, string | undefined>): string {
  return withQuery(
    '',
    Object.fromEntries(USER_LIST_PARAMS.map((name) => [name, query[name]])),
  ).slice(1)
}

export function usersListPath(query: string | undefined): string {
  const params = new URLSearchParams(query)
  return withQuery(
    '/admin/users',
    Object.fromEntries(USER_LIST_PARAMS.map((name) => [name, params.get(name) ?? undefined])),
  )
}
