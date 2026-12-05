import type { ReactNode } from 'react'

import { cx } from '@/lib/cx'

export interface PageHeaderProps {
  title: string
  /** May be a rendered Markdown tree: lesson summaries carry inline KaTeX. */
  subtitle?: ReactNode
  /** Breadcrumb or back link, rendered above the title. */
  eyebrow?: ReactNode
  /** Actions aligned to the right of the title row. */
  actions?: ReactNode
  compact?: boolean
}

export function PageHeader({
  title,
  subtitle,
  eyebrow,
  actions,
  compact = false,
}: PageHeaderProps) {
  return (
    <div className={cx('flex flex-col', compact ? 'mb-4 gap-1' : 'mb-6 gap-2')}>
      {eyebrow ? <div className="text-muted text-sm">{eyebrow}</div> : null}
      <div
        className={cx(
          'flex flex-wrap justify-between',
          compact ? 'items-center gap-2' : 'items-start gap-4',
        )}
      >
        <h1 className="text-primary min-w-0 text-xl font-bold tracking-tight wrap-anywhere sm:text-2xl">
          {title}
        </h1>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {subtitle ? <p className="text-muted max-w-2xl text-sm">{subtitle}</p> : null}
    </div>
  )
}
