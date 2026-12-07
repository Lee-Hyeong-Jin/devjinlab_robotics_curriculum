import type { ElementType, ReactNode } from 'react'

import { cx } from '@/lib/cx'

export interface CardProps {
  children: ReactNode
  className?: string
  as?: ElementType
}

/** Surface container: shared radius, 1px border, token background (frontend.md §3). */
export function Card({ children, className, as: Tag = 'div' }: CardProps) {
  return (
    <Tag
      className={cx('bg-ui-card border-ui-border rounded-ui-panel border p-4 sm:p-5', className)}
    >
      {children}
    </Tag>
  )
}
