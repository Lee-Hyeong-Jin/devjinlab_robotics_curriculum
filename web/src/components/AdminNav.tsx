'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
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

function AdminNavLinks({
  items,
  pathname,
  onNavigate,
}: {
  items: AdminNavItem[]
  pathname: string
  onNavigate?: () => void
}) {
  return (
    <ul className="flex min-w-0 flex-col gap-1">
      {items.map((item) => {
        const current = isCurrent(pathname, item)
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={current ? 'page' : undefined}
              onClick={onNavigate}
              className={cx(
                'min-h-ui-control rounded-ui-control text-ui-label lg:min-h-ui-compact flex items-center border-s-2 px-3 py-2 font-medium',
                current
                  ? 'border-ui-ring bg-ui-accent text-ui-accent-foreground'
                  : 'text-ui-muted-foreground hover:bg-ui-secondary hover:text-ui-foreground border-transparent',
              )}
            >
              {item.label}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

/** Section navigation of the admin console, with the current section marked. */
export function AdminNav({
  label,
  closeLabel,
  items,
}: {
  label: string
  closeLabel: string
  items: AdminNavItem[]
}) {
  const pathname = usePathname()
  const [expanded, setExpanded] = useState(false)
  const active = items.find((item) => isCurrent(pathname, item))
  const menuId = useId()
  const titleId = useId()
  const sheet = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 64rem)')
    const closeOnDesktop = () => {
      if (desktop.matches && sheet.current?.open) sheet.current.close()
    }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  return (
    <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
      <nav
        aria-label={label}
        className="bg-ui-card border-ui-border rounded-ui-panel hidden max-h-[calc(100dvh-6rem)] overflow-y-auto border p-2 lg:block"
      >
        <p className="text-ui-muted-foreground text-ui-caption px-3 py-2 font-semibold">{label}</p>
        <AdminNavLinks items={items} pathname={pathname} />
      </nav>

      <Button
        variant="outline"
        className="w-full justify-between text-left lg:hidden"
        aria-haspopup="dialog"
        aria-expanded={expanded}
        aria-controls={menuId}
        onClick={() => {
          sheet.current?.showModal()
          setExpanded(true)
        }}
      >
        <span>{label}</span>
        <span className="text-ui-muted-foreground text-ui-caption" aria-hidden="true">
          {active?.label} ▸
        </span>
      </Button>
      <Dialog
        ref={sheet}
        id={menuId}
        placement="sheet"
        aria-labelledby={titleId}
        onClose={() => setExpanded(false)}
      >
        <div className="border-ui-border mb-3 flex items-center justify-between gap-3 border-b pb-3">
          <h2 id={titleId} className="text-ui-label font-semibold">
            {label}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label={closeLabel}
            onClick={() => sheet.current?.close()}
          >
            <span aria-hidden="true" className="text-xl leading-none">
              ×
            </span>
          </Button>
        </div>
        <nav aria-label={label}>
          <AdminNavLinks
            items={items}
            pathname={pathname}
            onNavigate={() => sheet.current?.close()}
          />
        </nav>
      </Dialog>
    </aside>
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
    <nav aria-label={label} className="text-ui-muted-foreground text-ui-caption mb-2.5">
      <ol className="flex flex-wrap items-center gap-2">
        <li>
          <Link href="/admin" className="hover:text-ui-foreground underline underline-offset-2">
            {home}
          </Link>
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden="true">/</span>
          {current ? (
            <span aria-current="page" className="text-ui-foreground font-medium">
              {section.label}
            </span>
          ) : (
            <Link
              href={
                section.href === '/admin/users'
                  ? usersListPath(params.get('list') ?? undefined)
                  : section.href
              }
              className="hover:text-ui-foreground underline underline-offset-2"
            >
              {section.label}
            </Link>
          )}
        </li>
        {current ? null : (
          <li className="flex items-center gap-2">
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-ui-foreground font-medium">
              {detail}
            </span>
          </li>
        )}
      </ol>
    </nav>
  )
}
