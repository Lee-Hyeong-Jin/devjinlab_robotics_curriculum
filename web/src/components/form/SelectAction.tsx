'use client'

import { NativeSelect } from '@/components/ui/native-select'

import { startTransition, useActionState, useId, useState } from 'react'

import { EMPTY_ACTION_STATE, type ActionState } from '@/lib/actions/result'

import { SubmitButton } from './SubmitButton'

export interface SelectField {
  name: string
  label: string
  value: string
  options: Array<{ value: string; label: string }>
}

export interface SelectActionProps {
  action: (previous: ActionState, form: FormData) => Promise<ActionState>
  hidden: Record<string, string>
  selects: SelectField[]
  label: string
  pendingLabel: string
}

/** A row form with one or more selects and an apply button (admin tables). */
export function SelectAction({ action, hidden, selects, label, pendingLabel }: SelectActionProps) {
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [state, formAction, pending] = useActionState(
    async (previous: ActionState, form: FormData) => {
      for (const select of selects) {
        if (form.get(select.name) === select.value) form.delete(select.name)
      }
      const result = await action(previous, form)
      if (!result.error) setDraft({})
      return result
    },
    EMPTY_ACTION_STATE,
  )
  const prefix = useId()

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (pending) return
        const form = new FormData(event.currentTarget)
        startTransition(() => formAction(form))
      }}
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {selects.map((select) => (
        <div key={select.name} className="flex flex-col gap-1">
          <label
            htmlFor={`${prefix}-${select.name}`}
            className="text-ui-muted-foreground text-xs font-medium"
          >
            {select.label}
          </label>
          <NativeSelect
            id={`${prefix}-${select.name}`}
            name={select.name}
            value={draft[select.name] ?? select.value}
            onChange={(event) => {
              const value = event.target.value
              setDraft((fields) => ({ ...fields, [select.name]: value }))
            }}
            disabled={pending}
          >
            {select.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      ))}
      <SubmitButton kind="secondary" pendingLabel={pendingLabel} pending={pending}>
        {label}
      </SubmitButton>
      {state.error ? (
        <p role="alert" className="text-ui-destructive basis-full text-xs">
          {state.error}
        </p>
      ) : null}
      {state.message ? (
        <p role="status" className="text-ui-success-foreground basis-full text-xs">
          {state.message}
        </p>
      ) : null}
    </form>
  )
}
