import { NativeSelect } from '@/components/ui/native-select'
import { useId, type InputHTMLAttributes } from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cx } from '@/lib/cx'

/**
 * Controls for a filter form that submits with GET.
 *
 * The filters live in the URL, so a filtered list can be bookmarked, shared with a colleague
 * and paged with plain links — and the form works before any script has loaded.
 */
export function FilterInput({
  label,
  className,
  ...rest
}: { label: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'id'>) {
  const id = useId()
  return (
    <div className={cx('flex min-w-0 flex-col gap-1', className)}>
      <Label htmlFor={id} variant="muted">
        {label}
      </Label>
      <Input id={id} {...rest} />
    </div>
  )
}

export interface FilterSelectProps {
  label: string
  name: string
  value: string
  options: ReadonlyArray<{ value: string; label: string }>
  className?: string
}

export function FilterSelect({ label, name, value, options, className }: FilterSelectProps) {
  const id = useId()
  return (
    <div className={cx('flex min-w-0 flex-col gap-1', className)}>
      <Label htmlFor={id} variant="muted">
        {label}
      </Label>
      <NativeSelect id={id} name={name} defaultValue={value} className="w-full">
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}
