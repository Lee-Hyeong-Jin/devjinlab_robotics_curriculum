import type { ComponentProps } from 'react'

import { cn } from '@/lib/cx'

type DialogProps = ComponentProps<'dialog'> & { placement?: 'center' | 'sheet' }

export function Dialog({ placement = 'center', className, ...props }: DialogProps) {
  return (
    <dialog
      data-slot={placement === 'sheet' ? 'sheet' : 'dialog'}
      className={cn(
        'border-ui-border bg-ui-popover text-ui-popover-foreground shadow-ui-raised fixed max-h-dvh overflow-y-auto overscroll-contain border backdrop:bg-black/45',
        placement === 'sheet'
          ? 'inset-y-0 start-0 m-0 h-dvh w-[min(22rem,calc(100vw-2rem))] max-w-none border-y-0 border-s-0 p-4'
          : 'rounded-ui-panel inset-0 m-auto w-[min(26rem,calc(100vw-2rem))] p-5',
        className,
      )}
      {...props}
    />
  )
}
