import Link from 'next/link'

import type { LockState } from '@/lib/progress'
import { cx } from '@/lib/cx'

import { StatusDot } from './StatusDot'

/** Figma `10-58`. A lesson in a module overview or the lesson sidebar. */
export interface LessonRowProps {
  moduleId: string
  lessonId: string
  title: string
  state: LockState
  stateLabel: string
  /** e.g. "예상 40분". */
  meta?: string | null
  /** Mark the row the reader is currently on (lesson sidebar). */
  current?: boolean
}

export function LessonRow({
  moduleId,
  lessonId,
  title,
  state,
  stateLabel,
  meta,
  current = false,
}: LessonRowProps) {
  const inner = (
    <>
      <StatusDot state={state} label={stateLabel} labelHidden />
      <span className="min-w-0 flex-1">
        <span className="text-ui-foreground block truncate text-sm font-medium">{title}</span>
        <span className="text-ui-muted-foreground block font-mono text-xs">{lessonId}</span>
      </span>
      <span className="text-ui-muted-foreground shrink-0 text-xs">{stateLabel}</span>
      {meta ? (
        <span className="text-ui-muted-foreground hidden shrink-0 text-xs sm:inline">{meta}</span>
      ) : null}
    </>
  )
  // Every lesson is reachable: nothing is gated on finishing something else (ADR 0015).
  const base = 'flex items-center gap-3 rounded-lg px-3 py-2.5 text-left'
  return (
    <li>
      <Link
        href={`/modules/${moduleId}/${lessonId}`}
        aria-current={current ? 'page' : undefined}
        className={cx(
          base,
          'hover:bg-ui-secondary w-full transition-colors',
          current && 'bg-ui-accent',
        )}
      >
        {inner}
      </Link>
    </li>
  )
}
