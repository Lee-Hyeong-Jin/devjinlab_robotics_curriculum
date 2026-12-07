import { getTranslations } from 'next-intl/server'
import type { ReactNode } from 'react'

import { AdminBreadcrumb, AdminNav } from '@/components/AdminNav'
import { Forbidden } from '@/components/Forbidden'
import { getAdminViewer } from '@/lib/admin-viewer'

/**
 * Admin shell.
 *
 * The nav and the 403 screen are a courtesy: every admin route calls an admin
 * API that checks the role itself, so hiding the UI is never the protection
 * (AC-WEB.4). A learner who guesses the URL sees this screen, and the API
 * refuses the request behind it either way.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const [t, tMonitoring, tNav] = await Promise.all([
    getTranslations('admin'),
    getTranslations('monitoring'),
    getTranslations('nav'),
  ])
  if (!(await getAdminViewer())) return <Forbidden />

  const items = [
    { href: '/admin', label: t('overview'), exact: true },
    { href: '/admin/users', label: t('users') },
    { href: '/admin/audit', label: t('audit') },
    { href: '/admin/monitoring', label: tMonitoring('nav') },
  ]

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[11.5rem_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[12rem_minmax(0,1fr)] xl:gap-8">
      <AdminNav label={t('nav')} closeLabel={tNav('closeMenu')} items={items} />
      <div className="min-w-0">
        <AdminBreadcrumb
          label={t('breadcrumb')}
          home={t('homeCrumb')}
          detail={t('userTitle')}
          items={items}
        />
        {children}
      </div>
    </div>
  )
}
