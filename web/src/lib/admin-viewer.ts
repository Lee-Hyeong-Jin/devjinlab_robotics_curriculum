import 'server-only'

import { cache } from 'react'

import { apiGet, hasSessionCookie } from './api/client'
import { hasRole, requireUser } from './auth'

/** Layouts and pages can render in parallel. Share one strict session read across them. */
export const getAdminViewer = cache(async () => {
  const user = (await hasSessionCookie()) ? await apiGet('/api/v1/me') : await requireUser('/admin')
  return hasRole(user, 'admin') ? user : null
})
