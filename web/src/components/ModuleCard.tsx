import Link from 'next/link'

import type { LockState } from '@/lib/progress'
import { formatPercent } from '@/lib/format'

import { ProgressBar } from './ProgressBar'
import { StatusDot } from './StatusDot'

/** Figma `10-42`. One module on the roadmap. */
export interface ModuleCardProps {
  id: string
  title: string
  state: LockState
  /** 0–1. */
  progress: number | null | undefined
  lessonsTotal: number
  lessonsDone: number
  stateLabel: string
  lessonsLabel: string
  progressLabel: string
}

export function ModuleCard({
  id,
  title,
  state,
  progress,
  lessonsTotal,
  lessonsDone,
  stateLabel,
  lessonsLabel,
  progressLabel,
}: ModuleCardProps) {
  const body = (
    <>
      <h3 className="text-ui-foreground font-semibold group-hover:underline">{title}</h3>
      <p className="text-ui-muted-foreground font-mono text-xs">{id}</p>
      <div className="mt-2.5 flex items-center justify-between gap-3">
        <StatusDot state={state} label={stateLabel} />
        <span className="text-ui-muted-foreground text-xs">{lessonsLabel}</span>
      </div>
      <ProgressBar
        className="mt-2.5"
        value={progress}
        label={`${title} — ${progressLabel} ${formatPercent(progress)}`}
        showValue
      />
      <span className="sr-only">{`${lessonsDone}/${lessonsTotal}`}</span>
    </>
  )

  // Always a link: no module is gated on finishing another (ADR 0015).
  return (
    <Link
      href={`/modules/${id}`}
      className="group border-ui-border hover:bg-ui-secondary block border-t px-2 py-3 sm:px-3"
    >
      {body}
    </Link>
  )
}
