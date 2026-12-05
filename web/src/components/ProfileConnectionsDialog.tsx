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

      className="bg-surface text-primary fixed inset-0 m-auto max-h-[85dvh] w-full max-w-none overflow-hidden rounded-t-2xl shadow-xl backdrop:bg-black/50 max-sm:mb-0 sm:w-[32rem] sm:max-w-[calc(100%-2rem)] sm:rounded-2xl"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header className="border-border-default flex items-center justify-between gap-3 border-b px-4 py-2">
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={dismiss}
            aria-label={closeLabel}
            className="hover:bg-subtle grid size-11 place-items-center rounded-lg text-2xl"
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>
        <nav className="border-border-default flex gap-4 border-b px-4">
          {tabs.map(({ label, href, current }) => (
            <Link
              key={label}
              href={href}
              replace
              scroll={false}
              aria-current={current ? 'page' : undefined}
              className="text-muted hover:text-primary aria-[current=page]:border-accent aria-[current=page]:text-primary inline-flex min-h-11 items-center border-b-2 border-transparent text-sm font-semibold"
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
