import { ButtonLink } from '@/components/Button'
import { cx } from '@/lib/cx'

export function AdminPagination({
  href,
  label,
  navigationLabel,
  embedded = false,
}: {
  href: string
  label: string
  navigationLabel: string
  embedded?: boolean
}) {
  return (
    <nav
      aria-label={navigationLabel}
      className={cx(
        'flex justify-end',
        embedded ? 'border-ui-border border-t px-3 py-2 sm:px-4' : 'mt-3',
      )}
    >
      <ButtonLink href={href} kind="secondary">
        {label}
      </ButtonLink>
    </nav>
  )
}
