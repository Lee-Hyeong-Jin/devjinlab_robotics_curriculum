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
    <header
      className={cx('flex min-w-0 flex-col', compact ? 'mb-4 gap-1.5' : 'mb-6 gap-2.5 sm:mb-7')}
    >
      {eyebrow ? <div className="text-ui-muted-foreground text-sm">{eyebrow}</div> : null}
      <div
        className={cx(
          'flex flex-wrap justify-between',
          compact ? 'items-center gap-2' : 'items-start gap-4',
        )}
      >
        <h1
          className={cx(
            'page-title text-ui-foreground min-w-0 wrap-anywhere',
            compact && 'page-title-compact',
          )}
        >
          {title}
        </h1>
        {actions ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </div>
      {subtitle ? (
        <p
          className={cx(
            'text-ui-muted-foreground max-w-[var(--reading-measure)] leading-relaxed',
            compact ? 'text-sm' : 'text-sm sm:text-base',
          )}
        >
          {subtitle}
        </p>
      ) : null}
    </header>
  )
}
