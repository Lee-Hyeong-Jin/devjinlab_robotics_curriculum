import Link from 'next/link'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

import { Button as PrimitiveButton, buttonVariants } from '@/components/ui/button'
import { cx } from '@/lib/cx'

/** Figma `10-20` primary · `10-22` secondary · `10-24` mono (CLI command). */
export type ButtonKind = 'primary' | 'secondary' | 'mono'

const KIND_VARIANT = {
  primary: 'default',
  secondary: 'outline',
  mono: 'mono',
} as const

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  kind?: ButtonKind
  children: ReactNode
}

export function Button({
  kind = 'primary',
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <PrimitiveButton type={type} variant={KIND_VARIANT[kind]} className={className} {...rest}>
      {children}
    </PrimitiveButton>
  )
}

export interface ButtonLinkProps {
  href: string
  kind?: ButtonKind
  children: ReactNode
  className?: string
  /** External links open in a new tab with the usual rel guard. */
  external?: boolean
  scroll?: boolean
  'aria-label'?: string
}

export function ButtonLink({
  href,
  kind = 'primary',
  children,
  className,
  external = false,
  scroll,
  ...rest
}: ButtonLinkProps) {
  const classes = cx(buttonVariants({ variant: KIND_VARIANT[kind] }), className)
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={classes} {...rest}>
        {children}
      </a>
    )
  }
  return (
    <Link href={href} scroll={scroll} className={classes} {...rest}>
      {children}
    </Link>
  )
}
