import type { ReactNode } from 'react'

import { cx } from '@/lib/cx'

import { Card } from './Card'

/** Figma `10-37`. One number with its label; `hint` carries the secondary line. */
export interface StatTileProps {
  label: string
  value: ReactNode
  hint?: ReactNode
  /** Rendered when the backend does not expose the value yet (frontend.md §2). */
  pending?: boolean
  pendingLabel?: string
  compact?: boolean
}

export function StatTile({
  label,
  value,
  hint,
  pending = false,
  pendingLabel,
  compact = false,
}: StatTileProps) {
  const Container = compact ? 'div' : Card
  return (
    <Container className={cx('flex flex-col gap-1', compact && 'bg-ui-card min-w-0 px-4 py-3')}>
      <span
        className={cx(
          'text-ui-muted-foreground text-ui-caption font-medium',
          !compact && 'tracking-wide uppercase',
        )}
      >
        {label}
      </span>
      {pending ? (
        <>
          <span
            className="bg-ui-secondary mt-1 h-7 w-20 rounded motion-safe:animate-pulse"
            aria-hidden="true"
            data-testid="stat-skeleton"
          />
          <span className="text-ui-muted-foreground mt-1 text-xs">{pendingLabel}</span>
        </>
      ) : (
        <>
          <span
            className={cx(
              'text-ui-foreground font-semibold tracking-tight tabular-nums',
              compact ? 'text-xl leading-tight wrap-anywhere' : 'text-2xl',
            )}
          >
            {value}
          </span>
          {hint ? <span className="text-ui-muted-foreground text-xs">{hint}</span> : null}
        </>
      )}
    </Container>
  )
}
