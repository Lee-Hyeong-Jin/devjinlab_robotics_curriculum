import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/cx'

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-ui-control border text-ui-label leading-snug font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'bg-ui-primary text-ui-primary-foreground border-transparent hover:brightness-90 active:translate-y-px',
        secondary: 'bg-ui-secondary text-ui-secondary-foreground border-ui-border hover:bg-ui-card',
        outline:
          'bg-ui-card text-ui-foreground border-ui-border hover:bg-ui-secondary active:bg-ui-accent',
        ghost: 'text-ui-foreground border-transparent hover:bg-ui-muted',
        destructive:
          'bg-ui-destructive text-ui-destructive-foreground border-transparent hover:brightness-90 active:translate-y-px',
        link: 'text-ui-accent-foreground border-transparent underline-offset-4 hover:underline',
        mono: 'bg-ui-secondary text-ui-foreground border-ui-border font-mono hover:bg-ui-card',
      },
      size: {
        sm: 'min-h-ui-compact px-3 py-1.5',
        default: 'min-h-ui-control px-4 py-2',
        lg: 'min-h-ui-large px-5 py-2',
        icon: 'size-ui-control shrink-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      data-slot="button"
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}
