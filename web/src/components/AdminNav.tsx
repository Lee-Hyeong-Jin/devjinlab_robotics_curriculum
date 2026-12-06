'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useId, useRef, useState, type KeyboardEvent } from 'react'

import { usersListPath } from '@/lib/admin-query'
import { cx } from '@/lib/cx'

export interface AdminNavItem {
  href: string
  label: string
  /** Match the path exactly; otherwise nested routes keep the item current. */
  exact?: boolean
}

function isCurrent(pathname: string, item: AdminNavItem): boolean {
  return pathname === item.href || (!item.exact && pathname.startsWith(`${item.href}/`))
}

/** Section navigation of the admin console, with the current section marked. */
export function AdminNav({ label, items }: { label: string; items: AdminNavItem[] }) {
  const pathname = usePathname()
  const [expandedAt, setExpandedAt] = useState<string | null>(null)
  const expanded = expandedAt === pathname
  const active = items.find((item) => isCurrent(pathname, item))
  const menuId = useId()
  const toggle = useRef<HTMLButtonElement>(null)

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !expanded || !toggle.current?.getClientRects().length) return
    setExpandedAt(null)
    toggle.current.focus()
  }

  return (
    <nav
      aria-label={label}
      className="bg-surface border-border-default min-w-0 rounded-[var(--radius-card)] border p-2 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto"
    >
      <button
        ref={toggle}
        type="button"
        aria-expanded={expanded}
        aria-controls={menuId}
        className="text-primary hover:bg-subtle flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-3 text-left text-sm font-medium lg:hidden"
        onClick={() => setExpandedAt(expanded ? null : pathname)}
        onKeyDown={closeOnEscape}
      >
        <span>{label}</span>
        <span className="text-muted" aria-hidden="true">
          {active?.label} {expanded ? '▴' : '▾'}
        </span>
      </button>
      <p
        aria-hidden="true"
        className="text-muted hidden px-3 pt-2 pb-2 text-xs font-semibold lg:block"
      >
        {label}
      </p>
      <ul
        id={menuId}
        className={cx(
          'min-w-0 gap-1 lg:flex lg:flex-col',
          expanded ? 'grid grid-cols-2' : 'hidden',
        )}
      >
        {items.map((item) => {
          const current = isCurrent(pathname, item)
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={current ? 'page' : undefined}
                onClick={() => setExpandedAt(null)}
                onKeyDown={closeOnEscape}
                className={cx(
                  'flex min-h-11 items-center rounded-md px-3 py-2 text-sm font-medium lg:min-h-9',
                  current
                    ? 'bg-accent-light text-accent'
                    : 'text-muted hover:bg-subtle hover:text-primary',
                )}
              >
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

export function AdminBreadcrumb({
  label,
  home,
  detail,
  items,
}: {
  label: string
  home: string
  detail: string
  items: AdminNavItem[]
}) {
  const pathname = usePathname()
  const params = useSearchParams()
  const section = items.find((item) => isCurrent(pathname, item))
  if (!section || section.href === '/admin') return null
  const current = pathname === section.href

  return (
    <nav aria-label={label} className="text-muted mb-3 text-sm">
      <ol className="flex flex-wrap items-center gap-2">
        <li>
          <Link href="/admin" className="hover:text-primary underline underline-offset-2">
            {home}
          </Link>
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden="true">/</span>
          {current ? (
            <span aria-current="page">{section.label}</span>
          ) : (
            <Link
              href={
                section.href === '/admin/users'
                  ? usersListPath(params.get('list') ?? undefined)
                  : section.href
              }
              className="hover:text-primary underline underline-offset-2"
            >
              {section.label}
            </Link>
          )}
        </li>
        {current ? null : (
          <li className="flex items-center gap-2">
            <span aria-hidden="true">/</span>
            <span aria-current="page">{detail}</span>
          </li>
        )}
      </ol>
    </nav>
  )
}
