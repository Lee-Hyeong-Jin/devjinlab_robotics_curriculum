import type { ComponentProps } from 'react'

import { cn } from '@/lib/cx'

type NativeSelectProps = ComponentProps<'select'> & { density?: 'default' | 'compact' }

export function NativeSelect({ className, density = 'default', ...props }: NativeSelectProps) {
  return (
    <select
      data-slot="native-select"
      className={cn(
        'min-h-ui-control rounded-ui-control border-ui-input bg-ui-card text-ui-foreground aria-invalid:border-ui-destructive min-w-0 border disabled:cursor-not-allowed disabled:opacity-50',
        density === 'compact'
          ? 'text-ui-label xl:text-ui-caption xl:min-h-ui-toolbar px-2 py-1'
          : 'text-ui-body sm:text-ui-label px-3 py-2',
        className,
      )}
      {...props}
    />
  )
}
