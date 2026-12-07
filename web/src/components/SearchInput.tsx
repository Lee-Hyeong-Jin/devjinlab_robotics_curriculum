import { useId } from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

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
      <Label htmlFor={id} variant="muted">
        {label}
      </Label>
      <Input
        id={id}
        type="search"
        name="q"
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="sm:w-64"
      />
    </div>
  )
}
