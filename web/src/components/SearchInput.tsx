import { useId } from 'react'

export interface SearchInputProps {
  label: string
  placeholder?: string
  defaultValue: string
}

/** Labelled search box (never a placeholder-only label — WCAG 2.1 AA). */
export function SearchInput({ label, placeholder, defaultValue }: SearchInputProps) {
  const id = useId()
  return (
    <div className="flex w-full flex-col gap-1 sm:w-auto">
      <label htmlFor={id} className="text-muted text-xs font-medium">
        {label}
      </label>
      <input
        id={id}
        type="search"
        name="q"
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="bg-surface border-border-default text-primary placeholder:text-muted min-h-11 w-full rounded-lg border px-3 py-2 text-base sm:w-64 sm:text-sm"
      />
    </div>
  )
}
