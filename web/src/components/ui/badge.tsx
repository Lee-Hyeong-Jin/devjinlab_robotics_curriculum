import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/cx'

const badgeVariants = cva(
  'text-ui-caption inline-flex items-center rounded-full border px-2.5 py-0.5 font-medium whitespace-nowrap',
  {
    variants: {
      variant: {
        neutral: 'bg-ui-muted text-ui-muted-foreground border-ui-border',
        accent: 'bg-ui-accent text-ui-accent-foreground border-border-accent',
        warning: 'bg-ui-warning text-ui-warning-foreground border-ui-warning',
        success: 'bg-ui-success text-ui-success-foreground border-ui-success',
        locked: 'bg-ui-muted text-ui-muted-foreground border-state-locked',
        destructive: 'bg-ui-destructive text-ui-destructive-foreground border-transparent',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
)

type BadgeProps = ComponentProps<'span'> & VariantProps<typeof badgeVariants>

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
}
