'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, type ReactNode } from 'react'

export function ProfileConnectionsDialog({
  title,
  closeLabel,
  closeHref,
  triggerId,
  tabs,
  children,
}: {
  title: string
  closeLabel: string
  closeHref: string
  triggerId: string
  tabs: ReadonlyArray<{ label: string; href: string; current: boolean }>
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const initialTriggerId = useRef(triggerId)
  const router = useRouter()

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    element.showModal()
    const openerId = initialTriggerId.current
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      element.close()
      document.body.style.overflow = previousOverflow
      requestAnimationFrame(() => document.getElementById(openerId)?.focus({ preventScroll: true }))
    }
  }, [])

  function dismiss() {
    router.replace(closeHref, { scroll: false })
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}

      className="bg-ui-card text-ui-foreground rounded-t-ui-panel border-ui-border shadow-ui-raised sm:rounded-ui-panel fixed inset-0 m-auto max-h-[85dvh] w-full max-w-none overflow-hidden border backdrop:bg-black/50 max-sm:mb-0 sm:w-[32rem] sm:max-w-[calc(100%-2rem)]"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header className="border-ui-border flex items-center justify-between gap-3 border-b px-4 py-2">
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={dismiss}
            aria-label={closeLabel}
            className="hover:bg-ui-secondary size-ui-control rounded-ui-control grid place-items-center text-xl leading-none"
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>
        <nav className="border-ui-border flex gap-4 border-b px-4">
          {tabs.map(({ label, href, current }) => (
            <Link
              key={label}
              href={href}
              replace
              scroll={false}
              aria-current={current ? 'page' : undefined}
              className="text-ui-muted-foreground hover:text-ui-foreground aria-[current=page]:border-accent aria-[current=page]:text-ui-foreground inline-flex min-h-11 items-center border-b-2 border-transparent text-sm font-semibold"
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </dialog>
  )
}
