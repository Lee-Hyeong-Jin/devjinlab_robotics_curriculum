import type { ReactNode } from 'react'

import { Badge } from '@/components/ui/badge'

/** Figma `10-8`…`10-16`. */
export type ChipTone = 'neutral' | 'accent' | 'warning' | 'success' | 'locked'

export interface ChipProps {
  tone?: ChipTone
  children: ReactNode
  className?: string
}

export function Chip({ tone = 'neutral', children, className }: ChipProps) {
  return (
    <Badge variant={tone} className={className}>
      {children}
    </Badge>
  )
}
