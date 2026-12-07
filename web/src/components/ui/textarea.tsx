import type { ComponentProps } from 'react'

import { cn } from '@/lib/cx'

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'text-ui-foreground placeholder:text-ui-muted-foreground text-ui-body w-full disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
