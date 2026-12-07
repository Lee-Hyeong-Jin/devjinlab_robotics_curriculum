import type { ComponentProps } from 'react'

import { cn } from '@/lib/cx'

type LabelProps = ComponentProps<'label'> & { variant?: 'default' | 'muted' }

export function Label({ className, variant = 'default', htmlFor, children, ...props }: LabelProps) {
  return (
    <label
      data-slot="label"
      htmlFor={htmlFor}
      className={cn(
        'font-medium',
        variant === 'muted'
          ? 'text-ui-caption text-ui-muted-foreground'
          : 'text-ui-label text-ui-foreground',
        className,
      )}
      {...props}
    >
      {children}
    </label>
  )
}
