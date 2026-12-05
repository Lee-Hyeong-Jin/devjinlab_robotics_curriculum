import 'server-only'

import { ApiError, ApiUnreachableError, isNotFound } from './api/errors'

/** Read an independent admin section without masking redirects or authorization errors. */
export async function readAdminSection<T>(request: Promise<T>, optional = false) {
  try {
    return { status: 'ready', data: await request } as const
  } catch (error) {
    if (optional && isNotFound(error)) return { status: 'disabled', data: null } as const
    if (
      error instanceof ApiUnreachableError ||
      (error instanceof ApiError && error.status >= 500)
    ) {
      return { status: 'failed', data: null } as const
    }
    throw error
  }
}
