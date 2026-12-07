import type { ReactNode } from 'react'

import { Card } from './Card'
import { PageHeader } from './PageHeader'

export function AuthPanel({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: ReactNode
}) {
  return (
    <div className="auth-shell">
      <PageHeader title={title} subtitle={subtitle} />
      <Card className="p-5 sm:p-7">{children}</Card>
    </div>
  )
}
