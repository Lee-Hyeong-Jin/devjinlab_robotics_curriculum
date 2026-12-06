import type { ReactNode } from 'react'

import { Card } from './Card'

export interface EmptyStateProps {
  title: string
  pageHeading?: boolean
  body?: ReactNode
  action?: ReactNode
}

export function EmptyState({ title, pageHeading, body, action }: EmptyStateProps) {
  return (
    <Card className="flex flex-col items-center gap-2 py-10 text-center">
      {pageHeading ? (
        <h1 className="text-primary text-xl font-semibold">{title}</h1>
      ) : (
        <p className="text-primary font-medium">{title}</p>
      )}
      {body ? <p className="text-muted max-w-md text-sm">{body}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </Card>
  )
}
