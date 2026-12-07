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
    <Card className="flex flex-col items-start gap-2 px-4 py-6 sm:px-6 sm:py-8">
      {pageHeading ? (
        <h1 className="text-ui-foreground text-xl font-semibold">{title}</h1>
      ) : (
        <p className="text-ui-foreground font-medium">{title}</p>
      )}
      {body ? (
        <p className="text-ui-muted-foreground text-ui-label max-w-md leading-relaxed">{body}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </Card>
  )
}
