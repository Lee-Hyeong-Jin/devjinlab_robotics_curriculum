import type { ComponentProps } from 'react'

import { cn } from '@/lib/cx'

const inputClass =
  'min-h-ui-control rounded-ui-control border-ui-input bg-ui-card text-ui-foreground placeholder:text-ui-muted-foreground text-ui-body sm:text-ui-label aria-invalid:border-ui-destructive w-full border px-3 py-2 disabled:cursor-not-allowed disabled:opacity-50'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input data-slot="input" className={cn(inputClass, className)} {...props} />
}
