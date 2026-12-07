'use client'

import { useActionState, useCallback, useId, useRef } from 'react'

import { EMPTY_ACTION_STATE, type ActionState } from '@/lib/actions/result'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'

import { flash } from '../Flash'
import { SubmitButton } from './SubmitButton'

export interface RowActionProps {
  action: (previous: ActionState, form: FormData) => Promise<ActionState>
  hidden: Record<string, string>
  label: string
  pendingLabel: string
  /** Confirmation text; the action does not run unless the reader confirms. */
  confirm?: string
  dialogCancel?: string
  destructive?: boolean
}

/**
 * A one-button form for a table row (revoke a session, unlink an identity…).
 * The error is rendered next to the row rather than at the top of the page.
 */
export function RowAction({
  action,
  hidden,
  label,
  pendingLabel,
  confirm,
  dialogCancel,
  destructive = false,
}: RowActionProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const approved = useRef(false)
  const titleId = useId()
  const descriptionId = useId()
  // Said in the page-level region as well, and from the action's own result rather than from
  // an effect: a successful action often removes this very form in the same render (the row is
  // gone, "stop" became "start"), so nothing mounted here ever sees the new state.
  const announced = useCallback(
    async (previous: ActionState, form: FormData) => {
      const result = await action(previous, form)
      if (result.message && !result.error) flash(result.message)
      return result
    },
    [action],
  )
  const [state, formAction] = useActionState(announced, EMPTY_ACTION_STATE)
  return (
    <form
      ref={form}
      action={formAction}
      onSubmit={(event) => {
        if (approved.current) {
          approved.current = false
          return
        }
        if (confirm && dialogCancel) {
          event.preventDefault()
          if (!dialog.current?.open) dialog.current?.showModal()
        } else if (confirm && !window.confirm(confirm)) {
          event.preventDefault()
        }
      }}
      className="flex flex-col items-start gap-1"
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SubmitButton kind="secondary" pendingLabel={pendingLabel}>
        {label}
      </SubmitButton>
      {confirm && dialogCancel ? (
        <Dialog ref={dialog} aria-labelledby={titleId} aria-describedby={descriptionId}>
          <h2 id={titleId} className="text-base font-semibold">
            {label}
          </h2>
          <p id={descriptionId} className="text-ui-muted-foreground mt-2 text-sm leading-relaxed">
            {confirm}
          </p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => dialog.current?.close()}>
              {dialogCancel}
            </Button>
            <Button
              variant={destructive ? 'destructive' : 'default'}
              onClick={() => {
                dialog.current?.close()
                approved.current = true
                form.current?.requestSubmit()
                approved.current = false
              }}
            >
              {label}
            </Button>
          </div>
        </Dialog>
      ) : null}
      {state.error ? (
        <p role="alert" className="text-ui-destructive text-xs">
          {state.error}
        </p>
      ) : null}
      {/* Success is said once, in the page-level region (`<Flash>`): this form may not
          survive the action that it ran. */}
    </form>
  )
}
